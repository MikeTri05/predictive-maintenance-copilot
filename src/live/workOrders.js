// Riwayat maintenance dari dataset (read-only) dan work order dari alert.
// Modul murni: storage bisa diganti saat tes, dan aman bila localStorage diblokir.

const STORAGE_KEY = "maintenx.workOrders";
const DASH = "—";

export const TECHNICIANS = ["John D.", "Sarah M.", "Mike T.", "Anna K.", "David L."];

const machineName = (uid) => `Machine #${uid}`;

// "2016-01-01T06:00:00" (tanpa zona) dibaca sebagai waktu lokal, sama untuk dataset dan work order.
const toDate = (value) => new Date(value);

const byDateThenMachine = (a, b) => {
  const d = toDate(a.datetime) - toDate(b.datetime);
  if (d !== 0) return d;
  return Number(a.machine_id) - Number(b.machine_id);
};

export const datasetLogs = (rows) =>
  rows
    .filter((r) => r.component !== "no_maintenance")
    .sort(byDateThenMachine)
    .map((r, i) => {
      const corrective = r.failure !== "none";
      return {
        id: `DS-${String(i + 1).padStart(4, "0")}`,
        machineId: String(r.machine_id),
        machineName: machineName(r.machine_id),
        status: "Completed",
        type: corrective ? "Corrective" : "Preventive",
        technician: DASH,
        date: toDate(r.datetime),
        duration: DASH,
        description: corrective
          ? `Replaced ${r.component} after ${r.failure} failure`
          : `Replaced ${r.component}`,
        priority: DASH,
        source: "Dataset",
        scenario: false,
      };
    });

const woNumber = (id) => {
  const m = /^WO-(\d+)$/.exec(String(id));
  return m ? Number(m[1]) : 0;
};

export const createWorkOrder = (orders, alert, simTime) => {
  const duplicate = orders.some(
    (o) => o.alertId === alert.id && o.status !== "Completed",
  );
  if (duplicate) return orders;
  const next = orders.reduce((max, o) => Math.max(max, woNumber(o.id)), 0) + 1;
  const order = {
    id: `WO-${String(next).padStart(4, "0")}`,
    machineId: String(alert.uid),
    machineName: machineName(alert.uid),
    status: "Open",
    type: alert.source === "LSTM prediction" ? "Predictive" : "Inspection",
    technician: "Unassigned",
    date: toDate(simTime),
    duration: DASH,
    description: `${alert.level} alert (${alert.source}): ${alert.detail}`,
    priority: alert.level === "Critical" ? "High" : "Medium",
    source: "Live alert",
    scenario: Boolean(alert.scenario),
    alertId: alert.id,
  };
  return [...orders, order];
};

export const updateWorkOrder = (orders, id, patch) =>
  orders.map((o) => {
    if (o.id !== id) return o;
    const next = { ...o };
    if (patch.status !== undefined) next.status = patch.status;
    if (patch.technician !== undefined) next.technician = patch.technician;
    return next;
  });

// Akses globalThis.localStorage sendiri bisa melempar di sebagian browser.
const resolveStorage = (storage) => {
  if (storage !== undefined) return storage;
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
};

export const saveWorkOrders = (orders, storage) => {
  try {
    const s = resolveStorage(storage);
    if (s) s.setItem(STORAGE_KEY, JSON.stringify(orders));
  } catch {
    // storage penuh atau diblokir: abaikan
  }
};

export const loadWorkOrders = (storage) => {
  try {
    const s = resolveStorage(storage);
    const raw = s ? s.getItem(STORAGE_KEY) : null;
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (o) =>
          o &&
          typeof o === "object" &&
          typeof o.id === "string" &&
          !Number.isNaN(toDate(o.date).getTime()),
      )
      // alertId dibuang: id alert mulai dari awal tiap halaman dibuka
      .map((o) => {
        const order = { ...o, date: toDate(o.date) };
        delete order.alertId;
        return order;
      });
  } catch {
    return [];
  }
};
