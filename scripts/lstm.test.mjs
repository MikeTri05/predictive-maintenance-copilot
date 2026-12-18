import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import * as tf from "@tensorflow/tfjs";
import { toWindow } from "../src/live/features.js";
import { predictRisks } from "../src/live/lstm.js";
import { loadModelFromDisk } from "./helpers/loadModel.mjs";

const rows = JSON.parse(
  await readFile(new URL("../public/data/machines.json", import.meta.url), "utf8")
);
const byMachine = (id) => rows.filter((r) => r.machine_id === id).slice(0, 40);
const ids = [...new Set(rows.map((r) => r.machine_id))];
const model = await loadModelFromDisk();

test("predictRisks batch mengembalikan persen bulat 0-100", async () => {
  const w = [toWindow(byMachine(ids[0])), toWindow(byMachine(ids[1]))];
  const out = await predictRisks(model, w);
  assert.equal(out.length, 2);
  for (const v of out) assert.ok(Number.isInteger(v) && v >= 0 && v <= 100);
});

test("predictRisks model null -> [0]", async () => {
  const origWarn = console.warn;
  console.warn = () => {};
  try {
    assert.deepEqual(await predictRisks(null, [toWindow([])]), [0]);
  } finally {
    console.warn = origWarn;
  }
});

test("predictRisks tanpa jendela -> []", async () => {
  assert.deepEqual(await predictRisks(model, []), []);
});

test("predictRisks tidak membocorkan tensor", async () => {
  const w = [toWindow(byMachine(ids[0]))];
  await predictRisks(model, w);
  const before = tf.memory().numTensors;
  for (let i = 0; i < 5; i++) await predictRisks(model, w);
  assert.equal(tf.memory().numTensors, before);
});

test("predict gagal -> reject dan tensor input tidak bocor", async () => {
  const bad = {
    predict: () => {
      throw new Error("predict gagal");
    },
  };
  const w = [toWindow(byMachine(ids[0]))];
  const before = tf.memory().numTensors;
  await assert.rejects(() => predictRisks(bad, w), /predict gagal/);
  assert.equal(tf.memory().numTensors, before);
});
