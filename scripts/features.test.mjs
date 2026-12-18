import test from "node:test";
import assert from "node:assert/strict";
import {
  FEATURE_MEAN,
  scaleFeatures,
  toWindow,
  zScores,
} from "../src/live/features.js";

const row = (n) => ({ pressure: 100 + n, rotate: 440 + n, vibration: 40 + n, volt: 170 + n });

test("scaleFeatures rata-rata menjadi nol", () => {
  assert.deepEqual(scaleFeatures(FEATURE_MEAN), [0, 0, 0, 0]);
});

test("toWindow pad di depan dengan baris pertama bila kurang dari 30", () => {
  const rows = Array.from({ length: 10 }, (_, i) => row(i));
  const w = toWindow(rows);
  assert.equal(w.length, 30);
  const first = scaleFeatures([100, 440, 40, 170]);
  for (let i = 0; i <= 20; i++) assert.deepEqual(w[i], first);
  assert.deepEqual(w[21], scaleFeatures([101, 441, 41, 171]));
});

test("toWindow hanya mengambil 30 baris terakhir", () => {
  const rows = Array.from({ length: 40 }, (_, i) => row(i));
  const w = toWindow(rows);
  assert.equal(w.length, 30);
  assert.deepEqual(w[0], scaleFeatures([110, 450, 50, 180]));
  assert.deepEqual(w[29], scaleFeatures([139, 479, 79, 209]));
});

test("toWindow kosong menghasilkan 30 baris nol", () => {
  const w = toWindow([]);
  assert.equal(w.length, 30);
  for (const r of w) assert.deepEqual(r, [0, 0, 0, 0]);
});

test("zScores menghitung z-score per fitur", () => {
  const z = zScores({ pressure: 100.8614 - 2.5 * 11.0522, rotate: 446.5707, vibration: 40.3865, volt: 170.7809 });
  assert.ok(Math.abs(z.pressure + 2.5) < 1e-9);
  assert.ok(Math.abs(z.rotate) < 1e-9);
});
