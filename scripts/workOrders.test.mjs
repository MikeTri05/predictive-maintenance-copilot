import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  datasetLogs,
  loadWorkOrders,
  saveWorkOrders,
  createWorkOrder,
  updateWorkOrder,
  TECHNICIANS,
} from "../src/live/workOrders.js";

const rows = JSON.parse(
  await readFile(new URL("../public/data/machines.json", import.meta.url), "utf8"),
);

const alert = (over = {}) => ({
  id: 1,
  uid: "7",
  level: "Critical",
  source: "LSTM prediction",
  detail: "risk 55%",
  startedAtMs: 0,
  simTime: "2016-01-01T08:00:00",
  scenario: false,
  ...over,
});

const memoryStorage = () => {
  const data = new Map();
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
  };
};

test("datasetLogs: 54 catatan maintenance asli, read-only", () => {
  const logs = datasetLogs(rows);
  assert.equal(logs.length, 54);
  assert.equal(logs[0].id, "DS-0001");
  logs.forEach((l, i) => {
    assert.equal(l.id, `DS-${String(i + 1).padStart(4, "0")}`);
    assert.equal(l.status, "Completed");
    assert.equal(l.source, "Dataset");
    assert.equal(l.scenario, false);
    assert.equal(l.technician, "—");
    assert.equal(l.duration, "—");
    assert.equal(l.priority, "—");
    assert.equal(l.machineName, `Machine #${l.machineId}`);
    assert.ok(l.date instanceof Date && !Number.isNaN(l.date.getTime()));
  });
  // DS-0001 = yang paling lama
  for (let i = 1; i < logs.length; i++) assert.ok(logs[i].date >= logs[i - 1].date);
});

test("datasetLogs: Corrective bila ada failure, selain itu Preventive", () => {
  const logs = datasetLogs(rows);
  const corrective = logs.filter((l) => l.type === "Corrective");
  assert.equal(corrective.length, 13);
  for (const l of corrective) assert.match(l.description, /^Replaced comp\d after comp\d failure$/);
  for (const l of logs.filter((x) => x.type === "Preventive"))
    assert.match(l.description, /^Replaced comp\d$/);
});

test("datasetLogs: urut datetime lalu machine_id numerik", () => {
  const r = (id, datetime, extra = {}) => ({
    datetime, machine_id: String(id), failure: "none", component: "comp1", ...extra,
  });
  const logs = datasetLogs([
    r(10, "2016-01-02T00:00:00"),
    r(9, "2016-01-01T00:00:00"),
    r(2, "2016-01-01T00:00:00"),
    r(5, "2016-01-01T00:00:00", { component: "no_maintenance" }),
  ]);
  assert.deepEqual(logs.map((l) => l.machineId), ["2", "9", "10"]);
});

test("createWorkOrder: alert LSTM Critical dan sensor Warning", () => {
  let orders = createWorkOrder([], alert(), "2016-01-01T08:00:00");
  assert.equal(orders.length, 1);
  const wo = orders[0];
  assert.equal(wo.id, "WO-0001");
  assert.equal(wo.type, "Predictive");
  assert.equal(wo.priority, "High");
  assert.equal(wo.status, "Open");
  assert.equal(wo.source, "Live alert");
  assert.equal(wo.machineName, "Machine #7");
  assert.equal(wo.alertId, 1);
  assert.ok(wo.date instanceof Date);

  orders = createWorkOrder(
    orders,
    alert({ id: 2, uid: "9", level: "Warning", source: "Sensor threshold", scenario: true }),
    "2016-01-01T09:00:00",
  );
  assert.equal(orders.length, 2);
  const w2 = orders.find((o) => o.id === "WO-0002");
  assert.equal(w2.type, "Inspection");
  assert.equal(w2.priority, "Medium");
  assert.equal(w2.scenario, true);
});

test("createWorkOrder: alert sama tidak digandakan selagi belum Completed", () => {
  const a = createWorkOrder([], alert(), "2016-01-01T08:00:00");
  assert.equal(createWorkOrder(a, alert(), "2016-01-01T09:00:00").length, 1);
  const inProgress = updateWorkOrder(a, "WO-0001", { status: "In Progress" });
  assert.equal(createWorkOrder(inProgress, alert(), "2016-01-01T09:00:00").length, 1);
  const done = updateWorkOrder(a, "WO-0001", { status: "Completed" });
  assert.equal(createWorkOrder(done, alert(), "2016-01-01T09:00:00").length, 2);
});

test("createWorkOrder: ID = nomor tertinggi + 1, input tidak diubah", () => {
  const base = createWorkOrder([], alert(), "2016-01-01T08:00:00");
  const frozen = Object.freeze([...base]);
  const next = createWorkOrder(frozen, alert({ id: 5 }), "2016-01-01T09:00:00");
  assert.equal(next.length, 2);
  assert.equal(base.length, 1);
  const gap = [{ ...base[0], id: "WO-0007" }];
  const after = createWorkOrder(gap, alert({ id: 9 }), "2016-01-01T09:00:00");
  assert.ok(after.some((o) => o.id === "WO-0008"));
});

test("updateWorkOrder: ubah status dan teknisi, work order lain tetap", () => {
  let orders = createWorkOrder([], alert(), "2016-01-01T08:00:00");
  orders = createWorkOrder(orders, alert({ id: 2 }), "2016-01-01T09:00:00");
  const out = updateWorkOrder(orders, "WO-0002", {
    status: "In Progress",
    technician: TECHNICIANS[0],
  });
  assert.equal(out.find((o) => o.id === "WO-0002").status, "In Progress");
  assert.equal(out.find((o) => o.id === "WO-0002").technician, TECHNICIANS[0]);
  assert.deepEqual(out.find((o) => o.id === "WO-0001"), orders[0]);
  assert.equal(orders[1].status, "Open");
});

test("simpan lalu muat: sama (date tetap Date), alertId dibuang", () => {
  let orders = createWorkOrder([], alert(), "2016-01-01T08:00:00");
  orders = updateWorkOrder(orders, "WO-0001", { technician: TECHNICIANS[1] });
  const storage = memoryStorage();
  saveWorkOrders(orders, storage);
  const loaded = loadWorkOrders(storage);
  assert.equal(loaded.length, 1);
  assert.ok(loaded[0].date instanceof Date);
  const expected = { ...orders[0] };
  delete expected.alertId;
  assert.deepEqual(loaded[0], expected);
  assert.equal("alertId" in loaded[0], false);
});

test("setelah reload, alert baru dengan id sama boleh dapat work order", () => {
  const storage = memoryStorage();
  saveWorkOrders(createWorkOrder([], alert(), "2016-01-01T08:00:00"), storage);
  const loaded = loadWorkOrders(storage);
  const next = createWorkOrder(loaded, alert(), "2016-01-01T10:00:00");
  assert.equal(next.length, 2);
  assert.ok(next.some((o) => o.id === "WO-0002"));
});

test("storage error, JSON rusak, atau bukan array: tidak melempar", () => {
  const throwing = {
    getItem() { throw new Error("blocked"); },
    setItem() { throw new Error("quota"); },
  };
  assert.deepEqual(loadWorkOrders(throwing), []);
  assert.doesNotThrow(() => saveWorkOrders([], throwing));
  const broken = memoryStorage();
  broken.setItem("maintenx.workOrders", "{rusak");
  assert.deepEqual(loadWorkOrders(broken), []);
  assert.deepEqual(loadWorkOrders(null), []);
  assert.doesNotThrow(() => saveWorkOrders([], null));
});

test("storage default tidak melempar walau akses localStorage melempar", () => {
  const desc = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    get() { throw new Error("SecurityError"); },
  });
  try {
    assert.deepEqual(loadWorkOrders(), []);
    assert.doesNotThrow(() => saveWorkOrders([]));
  } finally {
    if (desc) Object.defineProperty(globalThis, "localStorage", desc);
    else delete globalThis.localStorage;
  }
});

test("JSON valid tapi isinya tidak valid: hanya entri valid yang dikembalikan", () => {
  const storage = memoryStorage();
  storage.setItem("maintenx.workOrders", JSON.stringify({ a: 1 }));
  assert.deepEqual(loadWorkOrders(storage), []);
  const good = createWorkOrder([], alert(), "2016-01-01T08:00:00");
  saveWorkOrders(good, storage);
  const raw = JSON.parse(storage.getItem("maintenx.workOrders"));
  storage.setItem(
    "maintenx.workOrders",
    JSON.stringify([null, 5, "x", { id: "WO-0002", date: "bukan tanggal" }, { date: raw[0].date }, ...raw]),
  );
  const loaded = loadWorkOrders(storage);
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0].id, "WO-0001");
});
