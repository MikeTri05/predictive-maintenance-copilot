# Live Fleet & Maintenance Logs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dashboard MaintenX menjadi hidup: data sensor mengalir tiap 2 detik, LSTM menilai ulang risiko 100 mesin, alert dari ambang sensor dan LSTM muncul, skenario demo berlabel pada 3 mesin, dan Maintenance Logs berisi riwayat dataset asli plus work order dari alert.

**Architecture:** Logika murni di `src/live/` (fitur & jendela, armada/replay/skenario/alert, work order) yang dites dengan `node --test`. Satu modul `src/live/lstm.js` memegang tfjs (muat model, prediksi batch). Hook `useLiveFleet` menjalankan tick dan memberi state ke `App.jsx`; komponen tetap menerima objek mesin dengan bentuk yang sama.

**Tech Stack:** React 19, Vite 7, Tailwind 4, `@tensorflow/tfjs` 4.22, Recharts 3, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-18-live-fleet-design.md`

## Global Constraints

- Tanpa dependency baru. Komentar kode bahasa Indonesia, teks UI bahasa Inggris.
- 1 tick = **2000 ms** = **1 jam simulasi**; jam simulasi mulai dari baris terakhir dataset `2016-01-01T06:00:00`.
- Fitur berurutan `pressure, rotate, vibration, volt`; `FEATURE_MEAN = [100.8614, 446.5707, 40.3865, 170.7809]`, `FEATURE_STD = [11.0522, 52.6989, 5.3719, 15.5113]` (dipindah apa adanya dari `App.jsx`). Jendela LSTM 30 baris, bentuk tensor `[n, 30, 4]`.
- `RISK_CRITICAL = 50`, `RISK_WARNING = 30` dari `src/risk.js`. Ambang sensor **2,5 SD**. Streak **3 tick** untuk naik ke Critical (LSTM), untuk Warning sensor, dan untuk turun tingkat.
- Status mesin persis `"Normal" | "Warning" | "Critical"`. Sumber alert persis `"Sensor threshold"` dan `"LSTM prediction"`. Label persis `"Demo scenario"`, `"Dataset"`, `"Live alert"`, `"● LIVE"`, `"Create work order"`, `"Reset demo"`.
- Objek mesin untuk komponen tetap `{ id, uid, type, processTemp, rpm, wear, torque, status, risk, airTemp }` (processTemp=pressure, rpm=rotate, wear=vibration, torque=volt), ditambah `scenario: boolean`.
- Work order: jenis `Predictive` (LSTM) / `Inspection` (sensor); prioritas Critical→`High`, Warning→`Medium`; status `Open → In Progress → Completed`. Riwayat dataset: `Corrective`/`Preventive`, status `Completed`, teknisi/durasi/prioritas `"—"`, ID `DS-0001`…; work order ID `WO-0001`….
- Hanya work order yang disimpan di `localStorage`; simulasi selalu mulai dari awal.
- Kunci Gemini tetap di server (`/api/copilot`), tidak diubah.

## Review Focus

- Mesin terpilih harus tetap mengikuti data terbaru tiap tick: `App.jsx` sekarang menyimpan **objek** `selectedMachine`, yang akan basi. Simpan `selectedUid`. Dicek di Task 4 (verifikasi browser: angka panel mesin terpilih berubah tiap tick).
- Kebocoran memori tfjs: prediksi tiap 2 detik selama berjam-jam. `tf.memory().numTensors` tidak boleh naik antar tick. Dites di Task 1.
- `localStorage` diblokir atau berisi JSON rusak: Maintenance Logs tetap tampil, work order hanya di memori. Dites di Task 3.
- Model gagal dimuat (`/lstm_tfjs` 404): simulasi tetap jalan dengan risiko 0 dan alert sensor saja, tanpa crash. Dites di Task 2 (`applyRisks` dengan risiko 0) dan dicek di Task 4.
- React StrictMode menjalankan effect dua kali: hanya satu interval aktif, tick tidak dobel. Dicek di Task 4 (jam simulasi maju tepat 1 jam per 2 detik di dev).

---

### Task 1: Fitur, jendela, dan LSTM batch

**Files:**
- Create: `src/live/features.js`, `src/live/lstm.js`, `scripts/features.test.mjs`, `scripts/lstm.test.mjs`, `scripts/helpers/loadModel.mjs`
- Modify: `src/App.jsx` (hapus `FEATURE_MEAN`, `FEATURE_STD`, `scaleFeatures`, `prepareTimeSeriesData`, `loadLSTMModel`, `predictMachineRisk`; impor dari modul baru), `package.json` (`"test": "node --test \"scripts/*.test.mjs\""`)

**Interfaces:**
- Produces: `features.js`: `FEATURE_MEAN`, `FEATURE_STD`, `scaleFeatures(row: number[]) -> number[]`, `toWindow(rows: Row[]) -> number[][]` (30×4, pad di depan dengan baris pertama bila <30, nol bila kosong), `zScores(row: Row) -> {pressure, rotate, vibration, volt}`. `Row` = baris `machines.json` (`pressure, rotate, vibration, volt` angka).
- Produces: `lstm.js`: `loadLSTMModel(url = "/lstm_tfjs/model.json") -> Promise<Model|null>` (promise di-cache, seperti sekarang), `predictRisks(model, windows: number[][][]) -> Promise<number[]>` (persen bulat 0–100; `[]` bila `windows` kosong; semua 0 bila `model` null).
- Produces: `scripts/helpers/loadModel.mjs`: `loadModelFromDisk() -> Promise<Model>` memuat `public/lstm_tfjs` lewat IO handler `fs` (lihat cara memuat `weightsManifest` dan menggabung buffer).

- [ ] **Step 1: Tes gagal.** `features.test.mjs`: `scaleFeatures(FEATURE_MEAN)` → `[0,0,0,0]`; `toWindow` dari 10 baris → panjang 30 dan baris 0–20 sama dengan baris pertama yang diskalakan; dari 40 baris → hanya 30 terakhir; dari `[]` → 30 baris `[0,0,0,0]`; `zScores` baris dengan `pressure = 100.8614 - 2.5*11.0522` → `pressure ≈ -2.5`. `lstm.test.mjs` (model asli via helper): `predictRisks(model, [toWindow(m1), toWindow(m2)])` panjang 2, tiap nilai bilangan bulat 0–100; `predictRisks(null, [w])` → `[0]`; `predictRisks(model, [])` → `[]`; `tf.memory().numTensors` sebelum dan sesudah 5 panggilan sama.
- [ ] **Step 2:** `npm test` → FAIL (modul tidak ada).
- [ ] **Step 3: Implementasi** kedua modul; `predictRisks` membuat satu `tf.tensor3d(windows, [n, 30, 4])`, membaca `data()`, lalu `dispose` input dan output. Pindahkan pemakaian di `App.jsx` ke modul baru tanpa mengubah perilaku load saat ini.
- [ ] **Step 4:** `npm test` → PASS; `npm run lint` bersih; `npm run build` sukses.
- [ ] **Step 5: Commit** `Pindahkan fitur dan LSTM ke modul live dengan prediksi batch`.

### Task 2: Armada — replay, skenario, alert

**Files:**
- Create: `src/live/fleet.js`, `scripts/fleet.test.mjs`

**Interfaces:**
- Consumes: `toWindow`, `zScores`, `FEATURE_STD` (Task 1); `RISK_CRITICAL`, `RISK_WARNING` (`src/risk.js`).
- Produces:
  - `createFleet(rows: Row[], initialRisks: Record<string, number>) -> Fleet`. Mengelompokkan per `machine_id`, urut `datetime`; status awal langsung dari `initialRisks` (>50 Critical, >30 Warning) plus ambang sensor baris terakhir, dan alert untuk yang tidak Normal; memilih 3 mesin skenario: UID numerik terkecil dengan `initialRisks < 10`, mulai di tick 1, 11, 21.
  - `advanceFleet(fleet) -> Fleet` — tick+1, jam simulasi +1 jam, tiap mesin menerima baris replay berikutnya (indeks berputar atas baris aslinya, timestamp = jam simulasi) dengan offset skenario bila ada.
  - `windowsFor(fleet) -> { uids: string[], windows: number[][][] }`.
  - `applyRisks(fleet, risks: Record<string, number>, nowMs: number) -> Fleet` — perbarui streak sensor dan LSTM, tingkat, status, alert (aturan persis seperti spec bagian "Aturan alert dan status").
  - `recoverScenario(fleet, uid) -> Fleet` — hapus offset, skenario mulai lagi setelah 30 tick.
  - `machineViews(fleet) -> Machine[]`, `fleetStats(fleet) -> { avgTempCurrent, tempTrendPct, criticalCount, healthyScore }` (rumus seperti `processCSVDataWithPredictions` sekarang), `chartFor(fleet, uid) -> {time, temp, rpm}[]` (50 titik terakhir), `activeAlerts(fleet) -> Alert[]` (skenario dulu, lalu terbaru).
  - `Fleet = { tick, simTime: string, machines: Record<uid, MachineState>, alerts: Alert[] }`; `Alert = { id, uid, level, source, detail, startedAtMs, simTime, scenario }`. `airTemp` deterministik per UID (bukan acak per tick).
  - Offset skenario: hanya `pressure` dan `rotate` turun bertahap (getaran tidak disentuh); kurva bebas, asal tes waktu di Step 1 lolos.

- [ ] **Step 1: Tes gagal** (`fleet.test.mjs`, data dari `public/data/machines.json`):
  - `createFleet` → 100 mesin; `machineViews` mempertahankan semua field objek mesin + `scenario`; mesin dengan risiko awal 55 langsung `Critical` dengan alert `LSTM prediction`.
  - `advanceFleet` → `simTime` maju tepat 1 jam; jumlah baris tiap mesin non-skenario +1 dan nilainya sama dengan baris replay asli.
  - LSTM: risiko 55 pada 2 tick → belum Critical (Warning); tick ke-3 → Critical; lalu 0 pada 2 tick → masih Critical; tick ke-3 → Normal.
  - LSTM 55 x3 lalu 40 x3 → Critical lalu Warning.
  - Sensor: tekanan −3 SD selama 2 tick → Normal; tick ke-3 → Warning `Sensor threshold` dengan detail menyebut `pressure`.
  - Alert hanya dibuat saat status naik (5 tick Critical → 1 alert); hilang saat Normal.
  - `applyRisks` dengan semua risiko 0 tidak melempar dan hanya alert sensor yang muncul.
  - `activeAlerts` menaruh alert skenario di atas walau lebih lama.
  - **Tes waktu skenario** (model asli via helper, loop `advanceFleet → windowsFor → predictRisks → applyRisks`): mesin skenario pertama mencapai Warning `Sensor threshold` ≤ tick 10 dan Critical `LSTM prediction` ≤ tick 30; ketiga mesin skenario mencapai Critical ≤ tick 50.
  - `recoverScenario` → setelah 3 tick dengan risiko 0 mesin kembali Normal, dan offset kembali diterapkan setelah 30 tick.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3: Implementasi** `fleet.js` (murni: tanpa React, tanpa tfjs, tanpa `window`).
- [ ] **Step 4:** `npm test` → PASS; `npm run lint` bersih.
- [ ] **Step 5: Commit** `Tambah simulasi armada: replay, skenario demo, dan aturan alert`.

### Task 3: Work order dan riwayat dataset

**Files:**
- Create: `src/live/workOrders.js`, `scripts/workOrders.test.mjs`

**Interfaces:**
- Consumes: `Alert` (Task 2).
- Produces: `datasetLogs(rows: Row[]) -> Log[]`; `loadWorkOrders(storage = globalThis.localStorage) -> Log[]`; `saveWorkOrders(orders, storage)`; `createWorkOrder(orders, alert, simTime) -> Log[]`; `updateWorkOrder(orders, id, patch: {status?, technician?}) -> Log[]`; `TECHNICIANS: string[]`. `Log = { id, machineId, machineName, status, type, technician, date: Date, duration, description, priority, source: "Dataset"|"Live alert", scenario: boolean, alertId? }` (field sama dengan log sekarang + `source`, `scenario`, `alertId`).

- [ ] **Step 1: Tes gagal:**
  - `datasetLogs(machines.json)` → 54 log; semua `status === "Completed"`, `source === "Dataset"`, `technician === "—"`, `duration === "—"`, `priority === "—"`; ID `DS-0001`.. berurutan; baris dengan `failure !== "none"` → `type === "Corrective"` dan deskripsi `"Replaced comp1 after comp1 failure"`; lainnya `Preventive` dengan `"Replaced comp2"`.
  - `createWorkOrder` dari alert LSTM Critical → `type "Predictive"`, `priority "High"`, `status "Open"`, ID `WO-0001`; dari alert sensor Warning → `Inspection`, `Medium`, `WO-0002`; alert yang sama dua kali selagi work order-nya belum Completed → tidak menambah.
  - `updateWorkOrder` mengubah status dan teknisi tanpa mengubah work order lain.
  - Simpan lalu muat dengan storage tiruan → sama (termasuk `date` sebagai `Date`).
  - Storage melempar error atau berisi `"{rusak"` → `loadWorkOrders` mengembalikan `[]`, `saveWorkOrders` tidak melempar.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3: Implementasi** `workOrders.js`.
- [ ] **Step 4:** `npm test` → PASS; `npm run lint` bersih.
- [ ] **Step 5: Commit** `Tambah work order dan riwayat maintenance dari dataset`.

### Task 4: Hook `useLiveFleet` dan sambungan App

**Files:**
- Create: `src/live/useLiveFleet.js`
- Modify: `src/App.jsx` (pemuatan data, state mesin, header, props komponen, konteks Copilot)

**Interfaces:**
- Consumes: Task 1–3.
- Produces: `useLiveFleet() -> { loading, machines, stats, alerts, simTime, paused, setPaused, chartFor(uid), workOrders, logs, createWorkOrderFor(alertId), updateWorkOrder(id, patch), resetDemo() }`. `logs` = work order (terbaru dulu) lalu riwayat dataset. Menyelesaikan work order mesin skenario memanggil `recoverScenario`.

- [ ] **Step 1:** Implementasi hook: muat `machines.json` + model, prediksi awal (batch) → `createFleet`; `setInterval` 2000 ms yang dilewati saat `paused` atau `document.hidden`; tiap tick `advanceFleet → windowsFor → predictRisks → applyRisks`; satu interval per mount (bersihkan di cleanup). `resetDemo` mengosongkan work order tersimpan dan membuat ulang armada dari data awal.
- [ ] **Step 2:** `App.jsx`: ganti `loadDatabaseDataWithPredictions`/`convertDatabaseDataToCSV`/`processCSVDataWithPredictions` dengan hook; simpan `selectedUid` (default mesin pertama) dan turunkan `selectedMachine` dari `machines`; `chartData = chartFor(selectedUid)`. Header menampilkan `"● LIVE"`, jam simulasi (`2016-01-01 14:00`), tombol Pause/Resume. Copilot menerima `alerts` dan menambah ringkasan alert aktif ke konteks.
- [ ] **Step 3: Verifikasi:** `npm test` PASS, `npm run lint` bersih, `npm run build` sukses. Di `npm run dev` (headless browser): jam simulasi maju tepat 1 jam per ~2 detik (tidak dobel di StrictMode); angka panel mesin terpilih berubah antar tick; Pause menghentikan jam; `tf.memory().numTensors` stabil setelah 20 tick; dengan `/lstm_tfjs/model.json` diblokir (request interception) halaman tetap jalan.
- [ ] **Step 4: Commit** `Jalankan simulasi live di dashboard lewat useLiveFleet`.

### Task 5: Alert, badge skenario, dan Maintenance Logs

**Files:**
- Modify: `src/components/DashboardContent.jsx`, `src/components/MachinesAssets.jsx`, `src/components/MaintenanceLogs.jsx`, `src/App.jsx` (props baru)

**Interfaces:**
- Consumes: `alerts`, `logs`, `createWorkOrderFor`, `updateWorkOrder`, `resetDemo` dan `machine.scenario` dari Task 4.

- [ ] **Step 1:** `DashboardContent`: panel **Alerts** (tingkat, mesin, sumber, detail, umur "12s", badge `Demo scenario`, tombol `Create work order` atau "WO-000N" bila sudah dibuat); toast di pojok untuk alert baru dari mesin skenario saja (hilang sendiri ~5 detik). Badge `Demo scenario` di grafik mesin terpilih.
- [ ] **Step 2:** `MachinesAssets`: badge `Demo scenario` pada kartu mesin skenario.
- [ ] **Step 3:** `MaintenanceLogs`: hapus `generateMockLogs`, pakai `logs`; tag `Dataset`/`Live alert`; untuk `Live alert`, dropdown status (`Open`, `In Progress`, `Completed`) dan teknisi (`TECHNICIANS`); tombol `Reset demo`; filter/sort yang ada tetap jalan dengan nilai baru (`Open`, `—`).
- [ ] **Step 4: Verifikasi:** `npm test` PASS, `npm run lint` bersih, `npm run build` sukses. Di browser: dalam 60 detik muncul Warning lalu Critical untuk mesin skenario dengan toast; `Create work order` membuat `WO-0001` di Maintenance Logs; ubah ke `Completed` → mesin skenario kembali Normal; reload → work order tetap; `Reset demo` → work order hilang dan jam simulasi kembali ke awal; screenshot Overview dan Maintenance Logs.
- [ ] **Step 5: Commit** `Tampilkan alert live, badge skenario, dan work order di Maintenance Logs`, lalu push ke `main`.
