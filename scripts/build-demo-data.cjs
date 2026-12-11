// Membuat public/data/machines.json dari dump SQL (complete_database_setup.sql).
// Isinya sama dengan respons lama GET /api/machines: 10.000 baris terbaru,
// urut dari yang paling baru. Dipakai versi demo statis tanpa PostgreSQL.
//
// Pakai: node scripts/build-demo-data.cjs <path-ke-complete_database_setup.sql>

const fs = require('fs');
const path = require('path');
const readline = require('readline');

const LIMIT = 10000;
const src = process.argv[2];
if (!src) {
  console.error('Pakai: node scripts/build-demo-data.cjs <path-ke-complete_database_setup.sql>');
  process.exit(1);
}

const ROW = /^\('([^']+)', (\d+), ([\d.]+), ([\d.]+), ([\d.]+), ([\d.]+), '([^']*)', (\d+), '([^']*)', '([^']*)', '([^']*)'\)[,;]?$/;
const round = (n) => Math.round(parseFloat(n) * 10000) / 10000;

async function main() {
  const rows = [];
  const rl = readline.createInterface({ input: fs.createReadStream(src), crlfDelay: Infinity });
  for await (const line of rl) {
    const m = ROW.exec(line.trim());
    if (!m) continue;
    rows.push(m);
  }
  console.log(`Baris terbaca: ${rows.length}`);

  rows.sort((a, b) => (a[1] < b[1] ? 1 : a[1] > b[1] ? -1 : 0));
  const out = rows.slice(0, LIMIT).map((m, i) => ({
    id: i + 1,
    datetime: m[1].replace(' ', 'T'),
    machine_id: m[2],
    volt: round(m[3]),
    rotate: round(m[4]),
    pressure: round(m[5]),
    vibration: round(m[6]),
    model: m[7],
    age: Number(m[8]),
    failure: m[9],
    error_id: m[10],
    component: m[11],
  }));

  const dest = path.join(__dirname, '..', 'public', 'data', 'machines.json');
  fs.writeFileSync(dest, JSON.stringify(out));
  const machines = new Set(out.map((r) => r.machine_id)).size;
  console.log(`Tersimpan ${out.length} baris (${machines} mesin) ke ${dest}`);
  console.log(`Rentang waktu: ${out[out.length - 1].datetime} s.d. ${out[0].datetime}`);
}

main();
