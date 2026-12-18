# Live Fleet & Maintenance Logs — Design

## Intent

MaintenX adalah demo portofolio (dibuka recruiter, biasanya sekitar 1 menit). Saat ini tampilannya statis: data mesin dimuat sekali dari `public/data/machines.json`, LSTM dihitung sekali, Maintenance Logs berisi data acak yang berganti tiap reload. Tujuannya: dashboard terasa seperti sistem monitoring yang hidup, yaitu data sensor mengalir, model LSTM menilai ulang risiko secara langsung, alert muncul, dan alert bisa diubah menjadi work order. Semuanya tetap jujur tentang mana yang data asli dan mana yang rekayasa demo.

## Goals

- Data sensor mengalir: setiap **2 detik = 1 jam simulasi**, tiap mesin mendapat pembacaan baru.
- LSTM menilai ulang risiko ke-100 mesin setiap tick, dalam **satu panggilan batch** `[100, 30, 4]`.
- Alert dari dua sumber, diberi tag jelas di UI: **"Sensor threshold"** dan **"LSTM prediction"**.
- **Skenario demo** pada 3 mesin: dalam ~30–60 detik setelah halaman dibuka, pengunjung melihat Warning lalu Critical. Mesin skenario diberi label **"Demo scenario"**.
- Maintenance Logs: riwayat dari **catatan maintenance asli** di dataset, ditambah **work order** yang dibuat dari alert, bisa diubah statusnya, tersimpan di `localStorage`.
- Copilot menerima kondisi mesin terkini (bukan potret saat load).

## Non-goals

- Backend, database, atau data yang dibagi antar pengunjung.
- Melatih ulang atau mengganti model LSTM.
- Web Worker untuk simulasi atau inference.
- Settings yang tersimpan (tetap seperti sekarang).

## Anti-goals

- Angka atau field yang dikarang lalu ditampilkan seolah data asli (teknisi, durasi, prioritas pada riwayat dataset).
- Rekayasa demo tanpa label.
- Alert yang berkedip-kedip setiap tick.
- UI patah-patah atau tab browser terasa berat karena inference.
- Kunci API Gemini terkirim ke browser (aturan yang sudah ada tetap berlaku).

## Constraints

- React 19, Vite 7, Tailwind 4, `@tensorflow/tfjs` 4.22, Recharts 3. **Tanpa dependency baru.**
- Ambang status LSTM yang ada: `RISK_CRITICAL = 50`, `RISK_WARNING = 30` di `src/risk.js`.
- Normalisasi fitur yang ada (urutan pressure, rotate, vibration, volt):
  `FEATURE_MEAN = [100.8614, 446.5707, 40.3865, 170.7809]`, `FEATURE_STD = [11.0522, 52.6989, 5.3719, 15.5113]`.
- Bentuk objek mesin yang dipakai komponen tetap: `{ id, uid, type, processTemp (=pressure), rpm (=rotate), wear (=vibration), torque (=volt), status, risk, airTemp }`. Status: `"Normal" | "Warning" | "Critical"`.
- Deploy di Vercel sebagai situs statis + `api/copilot.js`.
- Komentar kode dalam bahasa Indonesia; teks UI dalam bahasa Inggris (seperti sekarang).

## Temuan tentang model (dasar keputusan)

Diuji di Node pada `public/lstm_tfjs` dan `machines.json`:

- Output model hampir biner: ~0% atau ~51–58%, tidak pernah di atas 58%.
- Model **tidak** menaikkan risiko sebelum 7 failure asli di data (risiko 0%).
- Risiko naik bila **tekanan atau RPM turun**; getaran yang naik justru menurunkan risiko.
- Replay data asli tanpa rekayasa sudah membuat sekitar 12% jendela >50%, dan 18 dari 40 mesin sehat sempat >50% dalam 40 tick.

## Approaches

1. **Modul JS murni + satu hook React** — simulasi, aturan alert, dan work order di modul yang bisa dites dengan `node --test`; hook `useLiveFleet` menjalankan tick; LSTM batch di thread utama. **Dipilih** (oleh user): paling sederhana, bisa dites, model cukup kecil untuk thread utama.
2. Sama, tetapi simulasi + LSTM di Web Worker — UI lebih mulus di HP lemah, tapi perlu memuat model di worker, protokol pesan, dan konfigurasi build. Belum perlu untuk model sekecil ini.
3. Replay dihitung lebih dulu oleh skrip, browser hanya memutar — paling ringan, tapi LSTM tidak lagi berjalan di browser, padahal itu nilai jual utama. Dicoret.

Untuk sumber alert, dipilih (oleh user) **gabungan ambang sensor + LSTM**, bukan LSTM saja (tidak ada tahap Warning, getaran tinggi tidak tertangkap) dan bukan melatih ulang model (proyek terpisah).

Untuk skenario demo, dipilih (oleh user) **replay dataset + rekayasa bertahap pada beberapa mesin, dengan label**, bukan replay murni (alert belum tentu terlihat dalam 1 menit) dan bukan data sintetis penuh (kurang nyata).

Untuk Maintenance Logs, dipilih (oleh user) **riwayat dari catatan maintenance asli**, bukan log acak.

## Design

### Aliran data (replay)

- Saat load, tiap mesin memakai seluruh riwayat aslinya (~100 baris), jadi tampilan awal sama dengan sekarang.
- Tiap tick, tiap mesin menerima baris berikutnya dengan **memutar ulang barisnya sendiri dari awal** (indeks berputar). Baris hasil replay diberi timestamp baru yang melanjutkan jam simulasi (+1 jam per tick dari baris terakhir dataset, `2016-01-01T06:00`).
- Buffer per mesin dibatasi (cukup untuk jendela LSTM 30 baris dan grafik 50 titik).
- Header menampilkan **"● LIVE"**, jam simulasi, dan tombol **Pause/Resume**. Tick juga berhenti saat tab tersembunyi (`document.hidden`).

### Skenario demo (3 mesin)

- Dipilih saat load: 3 mesin yang risiko LSTM awalnya <10% (deterministik, misalnya UID terkecil yang memenuhi), dengan jarak mulai **~10 tick** antar mesin, supaya kejadian datang bergiliran.
- Rekayasa diterapkan pada baris replay: **tekanan dan RPM turun bertahap** (getaran tidak direkayasa, karena menurunkan respons model).
  - Saat tekanan melewati −2,5 SD → **Warning** dari ambang sensor.
  - Penurunan berlanjut sampai model >50% → **Critical** dari LSTM.
- Target: Warning pertama dalam ~20 detik, Critical pertama dalam ~60 detik sejak halaman dibuka.
- Mesin skenario tetap rusak sampai work order-nya ditandai **Completed**, tanpa batas waktu (skenario tetap mulai ulang setiap halaman dibuka). Setelah itu rekayasa dihapus (kembali ke replay biasa), lalu skenario mesin itu mulai lagi setelah jeda **~30 tick**.
- Mesin skenario diberi badge **"Demo scenario"** di daftar mesin, grafik, alert, dan work order.

### Aturan alert dan status

- **Ambang sensor:** Warning bila salah satu fitur menyimpang **> 2,5 SD** dari `FEATURE_MEAN` (dengan `FEATURE_STD`) selama **3 tick berturut-turut**; selesai setelah **3 tick berturut-turut** di dalam ambang. Tag: `Sensor threshold`, menyebut fitur dan nilainya (mis. "pressure 72.9"). *(Keputusan saya: 7,7% baris data asli sudah melewati 2,5 SD, jadi tanpa syarat 3 tick alert akan berkedip.)*
- **LSTM** (`Tag: LSTM prediction`, menyebut persen risiko). *(Keputusan saya, karena output model hampir biner.)*
  - Warning **langsung** saat risiko > 30 (`RISK_WARNING`).
  - Naik ke Critical bila risiko **> 50 (`RISK_CRITICAL`) selama 3 tick berturut-turut**.
  - Turun satu tingkat setelah **3 tick berturut-turut** di bawah ambang tingkat itu: Critical → Warning bila risiko masih > 30, atau langsung → Normal bila ≤ 30.
- **Status awal saat load** sama dengan tampilan sekarang: hasil prediksi pertama langsung menentukan status (risiko > 50 langsung Critical), tanpa menunggu 3 tick. *(Keputusan saya: tampilan pertama tidak berubah.)*
- **Status mesin** = tingkat tertinggi dari kedua sumber. `machine.risk` tetap nilai LSTM terbaru.
- **Alert** dibuat saat status mesin naik (Normal → Warning, → Critical), bukan setiap tick. Satu alert aktif per mesin; alert selesai saat status kembali Normal. Mesin yang sudah Critical/Warning saat load mendapat alert sejak awal.
- **Semua alert ditampilkan** (dipilih oleh user): hasil model dari data asli tidak disembunyikan. Saat load sekitar 12 dari 100 mesin sudah Critical, dan replay biasa terus memunculkan Critical baru.
- **Panel Alerts** di Overview: daftar alert aktif dengan tingkat, mesin, sumber, nilai, dan umur ("12s"). **Alert mesin skenario disematkan paling atas** dengan badge "Demo scenario"; sisanya terbaru di atas.
- **Toast** kecil hanya untuk alert baru dari **mesin skenario**, supaya layar tidak ramai.
- Kartu statistik (critical count, health score, suhu rata-rata) dihitung ulang tiap tick.

### Maintenance Logs

**Riwayat dataset (read-only):**
- Sumber: baris dengan `component !== "no_maintenance"` (54 baris di `machines.json` saat ini).
- Jenis: **Corrective** bila baris yang sama punya `failure !== "none"`, selain itu **Preventive**.
- Deskripsi: "Replaced comp2" atau "Replaced comp1 after comp1 failure".
- Status **Completed**; tanggal dari `datetime` dataset; teknisi, durasi, dan prioritas ditampilkan **"—"**.
- ID `DS-0001`…, tag **"Dataset"**.
- 35 baris error (`error_id`) tidak dimasukkan.

**Work order dari alert:**
- Tombol **"Create work order"** di setiap alert aktif, dari mesin mana pun (satu work order terbuka per alert).
- Work order tetap terbuka walau alert-nya sudah selesai, sampai pengunjung mengubah statusnya. Menyelesaikan work order hanya berpengaruh pada data untuk **mesin skenario** (memulihkannya); untuk mesin lain hanya mengubah status log. *(Keputusan saya.)*
- Jenis: **Predictive** bila sumbernya LSTM, **Inspection** bila sumbernya ambang sensor.
- Prioritas: Critical → **High**, Warning → **Medium**.
- Status: **Open → In Progress → Completed**; teknisi dipilih dari daftar nama contoh.
- ID `WO-0001`…, tag **"Live alert"**, tanggal = jam simulasi saat dibuat.
- Disimpan di `localStorage`. Yang tersimpan hanya work order; simulasi (jam, posisi replay, skenario, alert) selalu mulai dari awal setiap halaman dibuka.
- Tombol **"Reset demo"** mengulang semuanya: menghapus work order dan memulai ulang jam simulasi, posisi replay, skenario, dan alert, seperti halaman baru dibuka. *(Keputusan saya.)*
- Filter dan sort yang ada (status, type, priority) tetap jalan untuk kedua jenis log.

### Copilot

Konteks yang dikirim ke `/api/copilot` memakai kondisi mesin terkini dan alert aktif saat pesan dikirim.

### Struktur kode (keputusan arsitektur)

- `src/live/fleet.js` — replay, jam simulasi, skenario, aturan alert/status (murni, tanpa React/tfjs).
- `src/live/workOrders.js` — riwayat dataset dan work order, termasuk baca/tulis `localStorage` (aman bila storage diblokir).
- `src/live/useLiveFleet.js` — hook yang menjalankan tick, batch LSTM, dan menyediakan state ke `App.jsx`.
- Fungsi LSTM yang sekarang di `App.jsx` dipindah ke modul sendiri supaya bisa dipakai hook (perilaku normalisasi tidak berubah).
- Tes dengan `node --test` (`scripts/*.test.mjs`), seperti di proyek portofolio; tambahkan script `test` di `package.json`.

## Left to the builder

- Bentuk kurva penurunan skenario (kecepatan, besar akhir), selama target waktu Warning ~20 detik dan Critical ~60 detik tercapai untuk mesin yang dipilih; verifikasi dengan model asli.
- Ukuran buffer per mesin, format tampilan jam simulasi, gaya toast, dan daftar nama teknisi contoh.
- Kunci `localStorage` dan format penyimpanannya.
- Cara menyusun ulang `App.jsx` selama bentuk objek mesin untuk komponen tidak berubah.
