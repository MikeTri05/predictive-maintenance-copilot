// Simulasi armada live: replay baris asli tiap mesin, skenario demo 3 mesin,
// dan aturan alert/status. Modul murni: tanpa React, tanpa tfjs, tanpa window.
// Semua fungsi mengembalikan objek baru (fleet lama tidak diubah).
import { FEATURE_STD, toWindow, zScores } from "./features.js";
import { RISK_CRITICAL, RISK_WARNING } from "../risk.js";

const HOUR_MS = 3600 * 1000;
// Buffer baris per mesin: cukup untuk jendela LSTM (30) dan grafik (50).
const MAX_ROWS = 200;
const CHART_POINTS = 50;

// Ambang sensor: |z| > 2,5 selama 3 tick berturut-turut (masuk dan keluar).
const SENSOR_Z = 2.5;
const SENSOR_TICKS = 3;
// LSTM: naik ke Critical / turun satu tingkat setelah 3 tick berturut-turut.
const LSTM_TICKS = 3;

// Skenario demo: 3 mesin tetap, mulai di tick 1, 11, 21 (urut seperti di sini).
// Dipilih dengan model asli: replay biasa (tanpa rekayasa) menjaga risiko
// LSTM < 30% dan sensor tetap Normal selama 60 tick (risiko maks 0%, 1%, 0%),
// sehingga alert pertamanya pasti dari ambang sensor, lalu Critical dari LSTM.
export const SCENARIO_UIDS = ["56", "43", "50"];
const SCENARIO_FIRST_TICK = 1;
const SCENARIO_GAP = 10;
// Jeda sebelum skenario mulai lagi setelah work order selesai.
const SCENARIO_RESTART_TICKS = 30;

// Kurva skenario (dalam satuan simpangan baku, langkah 1 = tick mulai):
// tekanan langsung turun 3 SD lalu +1 SD per langkah (melewati -2,5 SD sejak
// langkah 1 -> Warning sensor di langkah 3), RPM turun 0,5 SD per langkah;
// keduanya ditahan di batas maksimum sampai skenario dipulihkan, supaya
// jendela LSTM terisi baris rendah dan risiko naik > 50.
// Getaran tidak disentuh (menaikkan getaran justru menurunkan risiko model).
const PRESSURE_SD_START = 2;
const PRESSURE_SD_PER_STEP = 1;
const PRESSURE_SD_MAX = 6;
const ROTATE_SD_PER_STEP = 0.5;
const ROTATE_SD_MAX = 5;

const LEVELS = ["Normal", "Warning", "Critical"];
const rank = (level) => LEVELS.indexOf(level);
const higher = (a, b) => (rank(a) >= rank(b) ? a : b);

const SOURCE_LSTM = "LSTM prediction";
const SOURCE_SENSOR = "Sensor threshold";

const byNumericUid = (a, b) => {
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
  return String(a).localeCompare(String(b));
};

// Jam simulasi disimpan dalam format dataset ("2016-01-01T06:00:00", tanpa zona).
const addHour = (simTime) =>
  new Date(Date.parse(`${simTime}Z`) + HOUR_MS).toISOString().slice(0, 19);

// Suhu udara kosmetik, deterministik per UID (298,0 - 302,9).
const airTempFor = (uid) => {
  let h = 0;
  for (const ch of String(uid)) h = (h * 31 + ch.charCodeAt(0)) % 9973;
  return 298 + (h % 50) / 10;
};

// Fitur dengan |z| terbesar pada baris; null bila semua di dalam ambang.
const sensorBreach = (row) => {
  let worst = null;
  for (const [feature, z] of Object.entries(zScores(row))) {
    if (Math.abs(z) > SENSOR_Z && (!worst || Math.abs(z) > worst.absZ)) {
      worst = { feature, absZ: Math.abs(z), value: Number(row[feature]) };
    }
  }
  return worst;
};

const scenarioOffset = (step) => ({
  pressure:
    Math.min(PRESSURE_SD_START + step * PRESSURE_SD_PER_STEP, PRESSURE_SD_MAX) *
    FEATURE_STD[0],
  rotate: Math.min(step * ROTATE_SD_PER_STEP, ROTATE_SD_MAX) * FEATURE_STD[1],
});

// Tingkat LSTM awal langsung dari risiko (tanpa menunggu 3 tick).
const levelFromRisk = (risk) =>
  risk > RISK_CRITICAL ? "Critical" : risk > RISK_WARNING ? "Warning" : "Normal";

// Aturan LSTM: Warning langsung saat > 30; Critical setelah 3 tick > 50;
// turun satu tingkat setelah 3 tick di bawah ambang tingkat saat ini.
const nextLstm = (m, risk) => {
  let { lstmLevel: level, lstmHigh: high, lstmLow: low } = m;
  high = risk > RISK_CRITICAL ? high + 1 : 0;
  if (level === "Normal" && risk > RISK_WARNING) {
    level = "Warning";
    low = 0;
  }
  if (level !== "Critical" && high >= LSTM_TICKS) {
    level = "Critical";
    low = 0;
  } else if (level !== "Normal") {
    const threshold = level === "Critical" ? RISK_CRITICAL : RISK_WARNING;
    low = risk <= threshold ? low + 1 : 0;
    if (low >= LSTM_TICKS) {
      level =
        level === "Critical" && risk > RISK_WARNING ? "Warning" : "Normal";
      low = 0;
    }
  }
  return { lstmLevel: level, lstmHigh: high, lstmLow: low };
};

// Aturan sensor: Warning setelah 3 tick di luar ambang, Normal setelah 3 tick di dalam.
const nextSensor = (m, breach) => {
  const out = breach ? m.sensorOut + 1 : 0;
  const inside = breach ? 0 : m.sensorIn + 1;
  let level = m.sensorLevel;
  if (out >= SENSOR_TICKS) level = "Warning";
  else if (inside >= SENSOR_TICKS) level = "Normal";
  return { sensorLevel: level, sensorOut: out, sensorIn: inside };
};

const makeAlert = (fleet, m, level, nowMs) => {
  const fromLstm = m.lstmLevel === level;
  const breach = sensorBreach(m.rows.at(-1));
  return {
    id: `alert-${fleet.seq}`,
    uid: m.uid,
    level,
    source: fromLstm ? SOURCE_LSTM : SOURCE_SENSOR,
    detail: fromLstm || !breach
      ? `risk ${m.risk}%`
      : `${breach.feature} ${breach.value.toFixed(1)}`,
    startedAtMs: nowMs,
    simTime: fleet.simTime,
    scenario: Boolean(m.scenario),
  };
};

// Perbarui daftar alert untuk satu mesin setelah statusnya berubah:
// naik -> alert baru menggantikan yang lama; Normal -> alert dihapus;
// turun tapi belum Normal -> alert tetap.
const updateAlerts = (fleet, alerts, m, prevStatus, nowMs) => {
  if (rank(m.status) > rank(prevStatus)) {
    const alert = makeAlert(fleet, m, m.status, nowMs);
    fleet.seq += 1;
    return [...alerts.filter((a) => a.uid !== m.uid), alert];
  }
  if (m.status === "Normal" && prevStatus !== "Normal") {
    return alerts.filter((a) => a.uid !== m.uid);
  }
  return alerts;
};

export const createFleet = (rows, initialRisks, nowMs = Date.now()) => {
  const grouped = {};
  for (const r of rows) (grouped[r.machine_id] ??= []).push(r);
  const uids = Object.keys(grouped).sort(byNumericUid);


  let simTime = "";
  const machines = {};
  for (const uid of uids) {
    const original = grouped[uid]
      .slice()
      .sort((a, b) => a.datetime.localeCompare(b.datetime));
    const last = original.at(-1);
    if (last.datetime > simTime) simTime = last.datetime;

    // Streak sensor awal dihitung dari baris-baris terakhir riwayat asli.
    let sensorOut = 0;
    for (let i = original.length - 1; i >= 0 && sensorBreach(original[i]); i--) {
      sensorOut += 1;
    }
    const risk = initialRisks[uid] ?? 0;
    const lstmLevel = levelFromRisk(risk);
    const sensorLevel = sensorOut >= SENSOR_TICKS ? "Warning" : "Normal";
    const idx = SCENARIO_UIDS.indexOf(uid);
    machines[uid] = {
      uid,
      model: last.model,
      airTemp: airTempFor(uid),
      original,
      replayIdx: 0,
      rows: original.slice(-MAX_ROWS),
      risk,
      lstmLevel,
      lstmHigh: risk > RISK_CRITICAL ? LSTM_TICKS : 0,
      lstmLow: 0,
      sensorLevel,
      sensorOut,
      sensorIn: sensorOut > 0 ? 0 : SENSOR_TICKS,
      status: higher(lstmLevel, sensorLevel),
      scenario:
        idx >= 0 ? { startTick: SCENARIO_FIRST_TICK + idx * SCENARIO_GAP } : null,
    };
  }

  const fleet = { tick: 0, simTime, machines, alerts: [], seq: 1 };
  let alerts = [];
  for (const uid of uids) {
    alerts = updateAlerts(fleet, alerts, machines[uid], "Normal", nowMs);
  }
  fleet.alerts = alerts;
  return fleet;
};

export const advanceFleet = (fleet) => {
  const tick = fleet.tick + 1;
  const simTime = addHour(fleet.simTime);
  const machines = {};
  for (const [uid, m] of Object.entries(fleet.machines)) {
    const source = m.original[m.replayIdx];
    const row = { ...source, datetime: simTime };
    if (m.scenario && tick >= m.scenario.startTick) {
      const off = scenarioOffset(tick - m.scenario.startTick + 1);
      row.pressure = Number(source.pressure) - off.pressure;
      row.rotate = Number(source.rotate) - off.rotate;
    }
    machines[uid] = {
      ...m,
      replayIdx: (m.replayIdx + 1) % m.original.length,
      rows: [...m.rows, row].slice(-MAX_ROWS),
    };
  }
  return { ...fleet, tick, simTime, machines };
};

export const windowsFor = (fleet) => {
  const uids = Object.keys(fleet.machines).sort(byNumericUid);
  return { uids, windows: uids.map((u) => toWindow(fleet.machines[u].rows)) };
};

export const applyRisks = (fleet, risks, nowMs) => {
  const next = { ...fleet, machines: {} };
  let alerts = fleet.alerts;
  for (const uid of Object.keys(fleet.machines).sort(byNumericUid)) {
    const prev = fleet.machines[uid];
    const risk = risks[uid] ?? prev.risk;
    const m = {
      ...prev,
      risk,
      ...nextLstm(prev, risk),
      ...nextSensor(prev, sensorBreach(prev.rows.at(-1))),
    };
    m.status = higher(m.lstmLevel, m.sensorLevel);
    next.machines[uid] = m;
    alerts = updateAlerts(next, alerts, m, prev.status, nowMs);
  }
  next.alerts = alerts;
  return next;
};

// Buffer mesin tanpa rekayasa: baris hasil replay (sebanyak tick yang sudah
// berjalan) diambil ulang dari baris aslinya, timestamp tetap.
const plainRows = (m, tick) => {
  const n = m.original.length;
  return m.rows.map((row, i) => {
    const back = m.rows.length - i; // 1 = baris terakhir
    if (back > tick) return row; // riwayat awal, tidak pernah direkayasa
    const idx = (((m.replayIdx - back) % n) + n) % n;
    return { ...m.original[idx], datetime: row.datetime };
  });
};

// Work order selesai: hapus rekayasa, termasuk dari baris yang sudah ada di
// buffer (kalau tidak, jendela LSTM tetap rusak sampai 30 tick dan mesin tetap
// Critical). Skenario mulai lagi setelah 30 tick.
export const recoverScenario = (fleet, uid) => {
  const m = fleet.machines[uid];
  if (!m?.scenario) return fleet;
  return {
    ...fleet,
    machines: {
      ...fleet.machines,
      [uid]: {
        ...m,
        rows: plainRows(m, fleet.tick),
        scenario: { startTick: fleet.tick + SCENARIO_RESTART_TICKS + 1 },
      },
    },
  };
};

export const machineViews = (fleet) =>
  Object.keys(fleet.machines)
    .sort(byNumericUid)
    .map((uid, i) => {
      const m = fleet.machines[uid];
      const last = m.rows.at(-1);
      return {
        id: i + 1,
        uid,
        type: m.model,
        processTemp: last.pressure,
        rpm: last.rotate,
        wear: last.vibration,
        torque: last.volt,
        status: m.status,
        risk: m.risk,
        airTemp: m.airTemp,
        scenario: Boolean(m.scenario),
      };
    });

// Rumus sama dengan processCSVDataWithPredictions di App.jsx.
export const fleetStats = (fleet) => {
  const list = Object.values(fleet.machines);
  let latestSum = 0;
  let prevSum = 0;
  let prevCount = 0;
  let riskSum = 0;
  let criticalCount = 0;
  for (const m of list) {
    latestSum += Number(m.rows.at(-1).pressure);
    if (m.rows.length > 1) {
      prevSum += Number(m.rows.at(-2).pressure);
      prevCount += 1;
    }
    riskSum += m.risk;
    if (m.status === "Critical") criticalCount += 1;
  }
  const avgTempCurrent = list.length > 0 ? latestSum / list.length : 0;
  const avgTempPrev = prevCount > 0 ? prevSum / prevCount : avgTempCurrent;
  const tempTrendPct =
    avgTempPrev !== 0 ? ((avgTempCurrent - avgTempPrev) / avgTempPrev) * 100 : 0;
  const avgRisk = list.length > 0 ? riskSum / list.length : 0;
  const healthyScore = Math.max(0, Math.min(100, 100 - avgRisk));
  return { avgTempCurrent, tempTrendPct, criticalCount, healthyScore };
};

export const chartFor = (fleet, uid) => {
  const m = fleet.machines[uid];
  if (!m) return [];
  return m.rows.slice(-CHART_POINTS).map((r) => ({
    time: new Date(r.datetime).toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }),
    temp: r.pressure,
    rpm: r.rotate,
  }));
};

// Alert skenario disematkan di atas; sisanya terbaru di atas.
export const activeAlerts = (fleet) =>
  [...fleet.alerts].sort(
    (a, b) =>
      Number(b.scenario) - Number(a.scenario) ||
      b.startedAtMs - a.startedAtMs ||
      Number(b.id.slice(6)) - Number(a.id.slice(6))
  );
