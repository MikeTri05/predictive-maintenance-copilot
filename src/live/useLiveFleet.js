// Hook simulasi live: memuat data + model, lalu satu tick tiap 2 detik
// (= 1 jam simulasi): advanceFleet -> windowsFor -> predictRisks -> applyRisks.
// Hanya work order yang disimpan ke localStorage; simulasi selalu mulai dari awal.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  activeAlerts,
  advanceFleet,
  applyRisks,
  chartFor as fleetChartFor,
  createFleet,
  fleetStats,
  machineViews,
  recoverScenario,
  windowsFor,
} from "./fleet";
import { loadLSTMModel, predictRisks } from "./lstm";
import { risksByUid } from "./summary";
import {
  createWorkOrder,
  datasetLogs,
  loadWorkOrders,
  saveWorkOrders,
  updateWorkOrder as patchWorkOrder,
} from "./workOrders";

const TICK_MS = 2000;
const DATA_URL = "/data/machines.json";

// Prediksi seluruh armada. Model null atau gagal -> {} (risiko lama dipertahankan,
// alert sensor tetap jalan). Galat dicatat sekali saja agar konsol tidak penuh.
const predictFleet = async (model, fleet, onError) => {
  if (!model) return {};
  try {
    const { uids, windows } = windowsFor(fleet);
    return risksByUid(uids, await predictRisks(model, windows));
  } catch (error) {
    onError(error);
    return {};
  }
};

export function useLiveFleet() {
  const [fleet, setFleet] = useState(null);
  const [rows, setRows] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [loadKey, setLoadKey] = useState(0);
  const [paused, setPausedState] = useState(false);
  const [workOrders, setWorkOrders] = useState(loadWorkOrders);

  const fleetRef = useRef(null);
  const ordersRef = useRef(workOrders);
  const pausedRef = useRef(false);
  const busyRef = useRef(false);
  // Naik tiap reset/unmount: hasil prediksi yang masih jalan jadi basi dan dibuang.
  const genRef = useRef(0);
  const rowsRef = useRef(null);
  const initialRisksRef = useRef({});
  const warnedRef = useRef(false);

  const commitFleet = useCallback((next) => {
    fleetRef.current = next;
    setFleet(next);
  }, []);

  const commitOrders = useCallback((next) => {
    ordersRef.current = next;
    setWorkOrders(next);
  }, []);

  useEffect(() => {
    genRef.current += 1;
    const loadGen = genRef.current;
    let timer = null;

    const onPredictError = (e) => {
      if (warnedRef.current) return;
      warnedRef.current = true;
      console.error("Prediksi LSTM gagal, risiko dipertahankan:", e);
    };

    const start = async () => {
      try {
        const res = await fetch(DATA_URL);
        if (!res.ok) throw new Error(`Machine data request failed (HTTP ${res.status})`);
        const data = await res.json();
        if (!Array.isArray(data) || data.length === 0) {
          throw new Error("Machine data is empty");
        }
        const model = await loadLSTMModel();
        if (loadGen !== genRef.current) return;

        // Risiko awal: prediksi batch dari jendela riwayat asli tiap mesin.
        const draft = createFleet(data, {});
        const initialRisks = await predictFleet(model, draft, onPredictError);
        if (loadGen !== genRef.current) return;

        rowsRef.current = data;
        initialRisksRef.current = initialRisks;
        setRows(data);
        commitFleet(createFleet(data, initialRisks));
        setError(null);
        setLoading(false);

        const tick = async () => {
          if (pausedRef.current || document.hidden || busyRef.current) return;
          const gen = genRef.current;
          busyRef.current = true;
          try {
            // Maju dulu dan langsung tampil; risiko menyusul setelah prediksi.
            // applyRisks dijalankan di atas fleet terbaru, jadi recoverScenario
            // dari work order yang selesai selama prediksi tidak hilang.
            const advanced = advanceFleet(fleetRef.current);
            commitFleet(advanced);
            const risks = await predictFleet(model, advanced, onPredictError);
            if (gen !== genRef.current) return;
            commitFleet(applyRisks(fleetRef.current, risks, Date.now()));
          } finally {
            if (gen === genRef.current) busyRef.current = false;
          }
        };
        timer = setInterval(tick, TICK_MS);
      } catch (e) {
        if (loadGen !== genRef.current) return;
        console.error("Error loading machine data:", e);
        setError(e instanceof Error ? e.message : String(e));
        setLoading(false);
      }
    };
    start();

    return () => {
      genRef.current += 1;
      busyRef.current = false;
      if (timer !== null) clearInterval(timer);
    };
  }, [loadKey, commitFleet]);

  // Simpan work order tiap berubah (mengabaikan galat storage).
  useEffect(() => {
    saveWorkOrders(workOrders);
  }, [workOrders]);

  const setPaused = useCallback((value) => {
    const next = typeof value === "function" ? value(pausedRef.current) : value;
    pausedRef.current = next;
    setPausedState(next);
  }, []);

  const retry = useCallback(() => {
    setError(null);
    setLoading(true);
    setLoadKey((k) => k + 1);
  }, []);

  const createWorkOrderFor = useCallback(
    (alertId) => {
      const f = fleetRef.current;
      const alert = f?.alerts.find((a) => a.id === alertId);
      if (!alert) return;
      commitOrders(createWorkOrder(ordersRef.current, alert, f.simTime));
    },
    [commitOrders]
  );

  const updateWorkOrder = useCallback(
    (id, patch) => {
      const prev = ordersRef.current.find((o) => o.id === id);
      if (!prev) return;
      commitOrders(patchWorkOrder(ordersRef.current, id, patch));
      const completed = patch.status === "Completed" && prev.status !== "Completed";
      if (completed && prev.scenario && fleetRef.current) {
        commitFleet(recoverScenario(fleetRef.current, prev.machineId));
      }
    },
    [commitOrders, commitFleet]
  );

  const resetDemo = useCallback(() => {
    if (!rowsRef.current) return;
    genRef.current += 1;
    busyRef.current = false;
    commitOrders([]);
    commitFleet(createFleet(rowsRef.current, initialRisksRef.current));
  }, [commitOrders, commitFleet]);

  const machines = useMemo(() => (fleet ? machineViews(fleet) : []), [fleet]);
  const stats = useMemo(() => (fleet ? fleetStats(fleet) : null), [fleet]);
  const alerts = useMemo(() => (fleet ? activeAlerts(fleet) : []), [fleet]);
  const chartFor = useCallback(
    (uid) => (fleet ? fleetChartFor(fleet, uid) : []),
    [fleet]
  );
  const history = useMemo(() => (rows ? datasetLogs(rows) : []), [rows]);
  const logs = useMemo(
    () => [...workOrders].reverse().concat(history),
    [workOrders, history]
  );

  return {
    loading,
    error,
    retry,
    machines,
    stats,
    alerts,
    simTime: fleet?.simTime ?? "",
    paused,
    setPaused,
    chartFor,
    workOrders,
    logs,
    createWorkOrderFor,
    updateWorkOrder,
    resetDemo,
  };
}

export default useLiveFleet;
