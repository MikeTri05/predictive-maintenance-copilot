import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { FEATURE_MEAN, FEATURE_STD, toWindow } from "../src/live/features.js";
import { predictRisks } from "../src/live/lstm.js";
import {
  createFleet,
  advanceFleet,
  windowsFor,
  applyRisks,
  recoverScenario,
  machineViews,
  fleetStats,
  chartFor,
  activeAlerts,
  SCENARIO_UIDS,
} from "../src/live/fleet.js";
import { loadModelFromDisk } from "./helpers/loadModel.mjs";

const rows = JSON.parse(
  await readFile(new URL("../public/data/machines.json", import.meta.url), "utf8")
);
const uids = [...new Set(rows.map((r) => r.machine_id))];
const zeroRisks = Object.fromEntries(uids.map((u) => [u, 0]));
// Risiko awal 20 (Normal) untuk semua mesin.
const noScenarioRisks = Object.fromEntries(uids.map((u) => [u, 20]));
const HOUR = 3600 * 1000;
const parseSim = (s) => Date.parse(`${s}Z`);

// Baris sintetis: nilai rata-rata, tekanan digeser sd simpangan baku.
const synthRow = (uid, hour, pressureSd = 0) => ({
  datetime: new Date(Date.UTC(2016, 0, 1, hour)).toISOString().slice(0, 19),
  machine_id: uid,
  pressure: FEATURE_MEAN[0] + pressureSd * FEATURE_STD[0],
  rotate: FEATURE_MEAN[1],
  vibration: FEATURE_MEAN[2],
  volt: FEATURE_MEAN[3],
  model: "model1",
  age: 5,
  failure: "none",
  error_id: "no_error",
  component: "no_maintenance",
});

// Satu mesin sintetis "1" dengan baris normal (risiko awal 20, bukan skenario).
const synthFleet = (pressureSds = Array(10).fill(0)) =>
  createFleet(
    pressureSds.map((sd, i) => synthRow("1", i, sd)),
    { 1: 20 },
    0
  );

const step = (fleet, risk, t) => applyRisks(advanceFleet(fleet), { 1: risk }, t);
const status = (fleet, uid = "1") => fleet.machines[uid].status;

test("createFleet: 100 mesin, view mempertahankan field + scenario", () => {
  const fleet = createFleet(rows, zeroRisks, 0);
  assert.equal(Object.keys(fleet.machines).length, 100);
  const views = machineViews(fleet);
  assert.equal(views.length, 100);
  assert.deepEqual(Object.keys(views[0]).sort(), [
    "airTemp",
    "id",
    "processTemp",
    "risk",
    "rpm",
    "scenario",
    "status",
    "torque",
    "type",
    "uid",
    "wear",
  ]);
  assert.deepEqual(
    views.map((v) => v.id),
    views.map((_, i) => i + 1)
  );
  for (const v of views) {
    assert.ok(v.airTemp >= 298 && v.airTemp <= 303);
    assert.equal(typeof v.scenario, "boolean");
  }
  // airTemp deterministik per UID
  const again = machineViews(createFleet(rows, zeroRisks, 0));
  assert.deepEqual(
    again.map((v) => v.airTemp),
    views.map((v) => v.airTemp)
  );
  assert.equal(views.filter((v) => v.scenario).length, 3);
});

test("createFleet: risiko awal 55 langsung Critical dengan alert LSTM", () => {
  const fleet = createFleet(rows, { ...zeroRisks, 5: 55 }, 0);
  assert.equal(status(fleet, "5"), "Critical");
  const alert = fleet.alerts.find((a) => a.uid === "5");
  assert.equal(alert.level, "Critical");
  assert.equal(alert.source, "LSTM prediction");
  assert.match(alert.detail, /55%/);
});

test("advanceFleet: jam +1 dan baris replay asli", () => {
  const fleet = createFleet(rows, noScenarioRisks, 0);
  const next = advanceFleet(fleet);
  assert.equal(next.tick, fleet.tick + 1);
  assert.equal(parseSim(next.simTime) - parseSim(fleet.simTime), HOUR);
  for (const uid of uids.filter((u) => !SCENARIO_UIDS.includes(u))) {
    const before = fleet.machines[uid].rows;
    const after = next.machines[uid].rows;
    assert.equal(after.length, before.length + 1);
    const last = after.at(-1);
    const original = rows
      .filter((r) => r.machine_id === uid)
      .sort((a, b) => a.datetime.localeCompare(b.datetime))[0];
    assert.equal(last.pressure, original.pressure);
    assert.equal(last.rotate, original.rotate);
    assert.equal(last.vibration, original.vibration);
    assert.equal(last.volt, original.volt);
    assert.equal(last.datetime, next.simTime);
  }
  // Fleet lama tidak berubah (immutable)
  assert.equal(fleet.machines[uids[0]].rows.length, next.machines[uids[0]].rows.length - 1);
});

test("LSTM: Critical setelah 3 tick > 50, Normal setelah 3 tick <= 30", () => {
  let f = synthFleet();
  f = step(f, 55, 1);
  assert.equal(status(f), "Warning");
  f = step(f, 55, 2);
  assert.equal(status(f), "Warning");
  f = step(f, 55, 3);
  assert.equal(status(f), "Critical");
  f = step(f, 0, 4);
  f = step(f, 0, 5);
  assert.equal(status(f), "Critical");
  f = step(f, 0, 6);
  assert.equal(status(f), "Normal");
  assert.equal(f.machines["1"].risk, 0);
});

test("LSTM: 55 x3 lalu 40 x3 -> Critical lalu Warning", () => {
  let f = synthFleet();
  for (let i = 0; i < 3; i++) f = step(f, 55, i);
  assert.equal(status(f), "Critical");
  for (let i = 0; i < 3; i++) f = step(f, 40, 3 + i);
  assert.equal(status(f), "Warning");
});

test("Sensor: tekanan -3 SD 2 tick -> Normal, tick ke-3 -> Warning", () => {
  // Replay mulai dari indeks 0: tiga baris -3 SD dulu, baris akhir normal.
  let f = synthFleet([-3, -3, -3, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(status(f), "Normal");
  f = step(f, 0, 1);
  f = step(f, 0, 2);
  assert.equal(status(f), "Normal");
  f = step(f, 0, 3);
  assert.equal(status(f), "Warning");
  const [alert] = activeAlerts(f);
  assert.equal(alert.source, "Sensor threshold");
  assert.match(alert.detail, /^pressure \d+\.\d$/);
});

test("Alert hanya dibuat saat status naik dan hilang saat Normal", () => {
  let f = synthFleet();
  const ids = new Set();
  for (let i = 0; i < 7; i++) {
    f = step(f, 55, i);
    for (const a of f.alerts) ids.add(a.id);
  }
  // Satu alert Warning (tick 1) lalu satu alert Critical (tick 3), lalu tetap.
  assert.equal(ids.size, 2);
  assert.equal(f.alerts.length, 1);
  assert.equal(f.alerts[0].level, "Critical");
  const criticalId = f.alerts[0].id;
  // 5 tick Critical -> tetap 1 alert yang sama
  for (let i = 0; i < 5; i++) f = step(f, 55, 10 + i);
  assert.equal(f.alerts.length, 1);
  assert.equal(f.alerts[0].id, criticalId);
  // Critical -> Warning: alert tetap; -> Normal: hilang
  for (let i = 0; i < 3; i++) f = step(f, 40, 20 + i);
  assert.equal(status(f), "Warning");
  assert.equal(f.alerts[0].id, criticalId);
  for (let i = 0; i < 3; i++) f = step(f, 0, 30 + i);
  assert.equal(status(f), "Normal");
  assert.equal(f.alerts.length, 0);
});

test("applyRisks semua 0: tidak melempar, hanya alert sensor", () => {
  let f = createFleet(rows, zeroRisks, 0);
  for (let i = 0; i < 5; i++) f = applyRisks(advanceFleet(f), zeroRisks, i);
  for (const a of f.alerts) assert.equal(a.source, "Sensor threshold");
  for (const m of Object.values(f.machines)) {
    assert.ok(m.status !== "Critical");
  }
  const stats = fleetStats(f);
  assert.equal(stats.criticalCount, 0);
  assert.equal(stats.healthyScore, 100);
  assert.ok(Number.isFinite(stats.avgTempCurrent));
  assert.ok(Number.isFinite(stats.tempTrendPct));
});

test("activeAlerts: alert skenario di atas walau lebih lama", () => {
  let f = createFleet(rows, zeroRisks, 0);
  const scenarioUid = Object.values(f.machines).find((m) => m.scenario).uid;
  const otherUid = Object.values(f.machines).find(
    (m) => !m.scenario && m.status === "Normal"
  ).uid;
  f = applyRisks(advanceFleet(f), { [scenarioUid]: 40 }, 1000);
  f = applyRisks(advanceFleet(f), { [scenarioUid]: 40, [otherUid]: 40 }, 2000);
  const list = activeAlerts(f);
  assert.equal(list[0].uid, scenarioUid);
  assert.equal(list[0].scenario, true);
  const other = list.find((a) => a.uid === otherUid);
  assert.equal(other.scenario, false);
  assert.ok(other.startedAtMs > list[0].startedAtMs);
  // Sisanya terbaru di atas
  const rest = list.filter((a) => !a.scenario);
  for (let i = 1; i < rest.length; i++) {
    assert.ok(rest[i - 1].startedAtMs >= rest[i].startedAtMs);
  }
});

test("fleetStats dan chartFor", () => {
  const f = createFleet(rows, { ...zeroRisks, 5: 60 }, 0);
  const stats = fleetStats(f);
  assert.equal(stats.criticalCount, 1);
  assert.equal(stats.healthyScore, 100 - 60 / 100);
  const latest = Object.values(f.machines).map((m) => m.rows.at(-1).pressure);
  const mean = latest.reduce((a, b) => a + b, 0) / latest.length;
  assert.ok(Math.abs(stats.avgTempCurrent - mean) < 1e-9);
  const chart = chartFor(f, "5");
  assert.equal(chart.length, 50);
  assert.deepEqual(Object.keys(chart[0]).sort(), ["rpm", "temp", "time"]);
  assert.equal(chart.at(-1).temp, f.machines["5"].rows.at(-1).pressure);
  assert.deepEqual(chartFor(f, "tidak-ada"), []);
});

test("windowsFor: satu jendela 30x4 per mesin", () => {
  const f = createFleet(rows, zeroRisks, 0);
  const { uids: ws, windows } = windowsFor(f);
  assert.equal(ws.length, 100);
  assert.equal(windows.length, 100);
  assert.equal(windows[0].length, 30);
  assert.equal(windows[0][0].length, 4);
});

test("recoverScenario: Normal setelah 3 tick risiko 0, offset kembali setelah 30 tick", () => {
  let f = createFleet(rows, zeroRisks, 0);
  const uid = Object.values(f.machines)
    .filter((m) => m.scenario)
    .sort((a, b) => a.scenario.startTick - b.scenario.startTick)[0].uid;
  // Jalankan skenario sampai Critical (risiko dipalsukan 55).
  for (let i = 0; i < 12; i++) f = applyRisks(advanceFleet(f), { [uid]: 55 }, i);
  assert.equal(status(f, uid), "Critical");
  // Baris terakhir sudah direkayasa (lebih rendah dari replay asli).
  const m = f.machines[uid];
  const orig = m.original[(m.replayIdx - 1 + m.original.length) % m.original.length];
  assert.ok(f.machines[uid].rows.at(-1).pressure < orig.pressure);

  f = recoverScenario(f, uid);
  for (let i = 0; i < 3; i++) f = applyRisks(advanceFleet(f), { [uid]: 0 }, 100 + i);
  assert.equal(status(f, uid), "Normal");
  assert.equal(f.alerts.filter((a) => a.uid === uid).length, 0);

  const lastIsReplay = (fl) => {
    const mm = fl.machines[uid];
    const o = mm.original[(mm.replayIdx - 1 + mm.original.length) % mm.original.length];
    return mm.rows.at(-1).pressure === o.pressure && mm.rows.at(-1).rotate === o.rotate;
  };
  assert.ok(lastIsReplay(f));
  // Sampai 30 tick sejak recover: replay biasa
  for (let i = 3; i < 30; i++) {
    f = advanceFleet(f);
    assert.ok(lastIsReplay(f), `tick ${i + 1} setelah recover masih replay`);
  }
  // Tick ke-31: offset diterapkan lagi
  f = advanceFleet(f);
  assert.ok(!lastIsReplay(f));
});

// Model asli dan risiko awal dipakai bersama oleh dua tes di bawah.
const realSetup = (async () => {
  const model = await loadModelFromDisk();
  const byUid = Object.fromEntries(uids.map((u) => [u, []]));
  for (const r of rows) byUid[r.machine_id].push(r);
  for (const u of uids) byUid[u].sort((a, b) => a.datetime.localeCompare(b.datetime));
  const initial = await predictRisks(model, uids.map((u) => toWindow(byUid[u])));
  return { model, initialRisks: Object.fromEntries(uids.map((u, i) => [u, initial[i]])) };
})();

// Jalankan fleet; tiap tick hanya jendela mesin skenario yang diprediksi
// (batch 100 jendela ~1 detik per tick di backend CPU; mesin lain tidak
// memengaruhi mesin skenario). onTick(f, t) dipanggil setelah applyRisks.
const runScenarioMachines = async (f, ticks, onTick) => {
  const { model } = await realSetup;
  for (let t = 1; t <= ticks; t++) {
    f = advanceFleet(f);
    const { uids: ws, windows } = windowsFor(f);
    const out = await predictRisks(model, SCENARIO_UIDS.map((u) => windows[ws.indexOf(u)]));
    f = applyRisks(f, Object.fromEntries(SCENARIO_UIDS.map((u, i) => [u, out[i]])), t * 2000);
    onTick(f, t, out);
  }
  return f;
};

test("Mesin skenario: replay biasa tetap < 30% dan sensor Normal selama 60 tick", async () => {
  const { initialRisks } = await realSetup;
  let f = createFleet(rows, initialRisks, 0);
  // Matikan rekayasa: hanya replay biasa.
  const machines = { ...f.machines };
  for (const u of SCENARIO_UIDS) machines[u] = { ...machines[u], scenario: null };
  f = { ...f, machines };
  const maxRisk = Object.fromEntries(SCENARIO_UIDS.map((u) => [u, initialRisks[u]]));
  for (const u of SCENARIO_UIDS) assert.equal(f.machines[u].status, "Normal");
  await runScenarioMachines(f, 60, (fl, t, out) => {
    SCENARIO_UIDS.forEach((u, i) => {
      maxRisk[u] = Math.max(maxRisk[u], out[i]);
      assert.equal(fl.machines[u].sensorLevel, "Normal", `sensor ${u} tick ${t}`);
    });
  });
  console.log("risiko maks replay biasa", maxRisk);
  for (const u of SCENARIO_UIDS) assert.ok(maxRisk[u] < 30, `mesin ${u} risiko ${maxRisk[u]}`);
});

test("Tes waktu skenario dengan model asli", async () => {
  const { initialRisks } = await realSetup;
  const f = createFleet(rows, initialRisks, 0);
  const scenario = Object.values(f.machines)
    .filter((m) => m.scenario)
    .sort((a, b) => a.scenario.startTick - b.scenario.startTick)
    .map((m) => m.uid);
  assert.deepEqual(scenario, SCENARIO_UIDS);
  const startTick = Object.fromEntries(
    scenario.map((u) => [u, f.machines[u].scenario.startTick])
  );
  assert.deepEqual(scenario.map((u) => startTick[u]), [1, 11, 21]);
  for (const u of scenario) assert.ok(!f.alerts.some((a) => a.uid === u));

  // Urutan alert yang dibuat per mesin skenario: [{t, level, source}]
  const created = Object.fromEntries(scenario.map((u) => [u, []]));
  const seen = new Set();
  await runScenarioMachines(f, 50, (fl) => {
    for (const a of fl.alerts) {
      if (!created[a.uid] || seen.has(a.id)) continue;
      seen.add(a.id);
      created[a.uid].push({ t: fl.tick, level: a.level, source: a.source });
    }
  });
  console.log("alert skenario", JSON.stringify(created));
  for (const u of scenario) {
    const [first, ...later] = created[u];
    assert.equal(first?.source, "Sensor threshold", `alert pertama mesin ${u}`);
    assert.equal(first.level, "Warning");
    assert.ok(first.t - startTick[u] + 1 <= 10, `mesin ${u} Warning di tick ${first.t}`);
    const critical = later.find(
      (a) => a.level === "Critical" && a.source === "LSTM prediction"
    );
    assert.ok(critical, `mesin ${u} tidak pernah Critical`);
    assert.ok(critical.t - startTick[u] + 1 <= 30, `mesin ${u} Critical di tick ${critical.t}`);
    assert.ok(critical.t <= 50);
  }
});

test("recoverScenario dengan model asli: jendela kembali ke replay biasa dan mesin pulih", async () => {
  const uid = "56";
  const { initialRisks } = await realSetup;
  let f = createFleet(rows, initialRisks, 0);
  // Pembanding: fleet yang sama tanpa rekayasa sama sekali.
  let plain = {
    ...f,
    machines: { ...f.machines, [uid]: { ...f.machines[uid], scenario: null } },
  };
  // 30 tick: seluruh jendela LSTM terisi baris rekayasa.
  f = await runScenarioMachines(f, 30, () => {
    plain = advanceFleet(plain);
  });
  assert.equal(status(f, uid), "Critical");
  const last30 = (fl) => fl.machines[uid].rows.slice(-30);
  assert.notDeepEqual(last30(f), last30(plain));

  const before = structuredClone(f);
  const recovered = recoverScenario(f, uid);
  assert.deepEqual(f, before, "recoverScenario tidak boleh mengubah fleet lama");

  // Catat semua tick dulu, baru diperiksa, supaya kegagalan terlihat utuh.
  const statuses = [];
  const risks = [];
  const windowsPlain = [];
  const end = await runScenarioMachines(recovered, 30, (fl, t, out) => {
    plain = advanceFleet(plain);
    statuses.push(status(fl, uid));
    risks.push(out[SCENARIO_UIDS.indexOf(uid)]);
    windowsPlain.push(JSON.stringify(last30(fl)) === JSON.stringify(last30(plain)));
  });
  console.log("risiko setelah pulih", risks.join(","));
  console.log("tick pertama Normal setelah pulih", statuses.indexOf("Normal") + 1);
  const firstNormal = statuses.indexOf("Normal");
  assert.ok(firstNormal >= 0 && firstNormal < 4, `Normal di tick ${firstNormal + 1}`);
  assert.ok(statuses.slice(firstNormal).every((s) => s === "Normal"));
  assert.ok(windowsPlain.every(Boolean), "jendela masih berisi baris rekayasa");
  assert.ok(!end.alerts.some((a) => a.uid === uid));

  // Tick berikutnya: skenario mulai lagi.
  plain = advanceFleet(plain);
  assert.notDeepEqual(last30(advanceFleet(end)), last30(plain));
});
