import test from "node:test";
import assert from "node:assert/strict";
import { formatSimClock, alertSummary, risksByUid } from "../src/live/summary.js";

test("formatSimClock: format dataset jadi 'YYYY-MM-DD HH:mm'", () => {
  assert.equal(formatSimClock("2016-01-01T14:00:00"), "2016-01-01 14:00");
  assert.equal(formatSimClock(""), "");
  assert.equal(formatSimClock(undefined), "");
});

test("risksByUid: pasangkan uid dan risiko sesuai urutan", () => {
  assert.deepEqual(risksByUid(["2", "10"], [5, 70]), { 2: 5, 10: 70 });
  assert.deepEqual(risksByUid(["1"], []), {});
});

test("alertSummary: tanpa alert", () => {
  assert.equal(alertSummary([]), "Alert aktif: tidak ada.");
});

test("alertSummary: hitung per tingkat dan daftar alert, dibatasi 10 baris", () => {
  const mk = (i, level) => ({
    id: `alert-${i}`, uid: String(i), level,
    source: "LSTM prediction", detail: "risk 60%",
  });
  const alerts = [mk(1, "Critical"), mk(2, "Warning"), mk(3, "Warning")];
  const text = alertSummary(alerts);
  assert.match(text, /3 alert/);
  assert.match(text, /1 Critical/);
  assert.match(text, /2 Warning/);
  assert.match(text, /UID 1 \| Critical \| LSTM prediction \| risk 60%/);

  const many = Array.from({ length: 14 }, (_, i) => mk(i, "Warning"));
  const lines = alertSummary(many).split("\n").filter((l) => l.startsWith("- UID"));
  assert.equal(lines.length, 10);
  assert.match(alertSummary(many), /4 alert lainnya/);
});
