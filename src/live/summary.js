// Fungsi murni kecil untuk UI live: format jam simulasi, ringkasan alert untuk
// Copilot, dan pemasangan uid dengan hasil prediksi.

// "2016-01-01T14:00:00" -> "2016-01-01 14:00"
export const formatSimClock = (simTime) =>
  simTime ? simTime.replace("T", " ").slice(0, 16) : "";

// uids dan risks sejajar (urutan dari windowsFor); risks kosong -> {}.
export const risksByUid = (uids, risks) =>
  risks.length === 0
    ? {}
    : Object.fromEntries(uids.map((uid, i) => [uid, risks[i]]));

const MAX_LINES = 10;

// Ringkasan alert aktif untuk konteks Copilot (prompt Copilot berbahasa Indonesia).
export const alertSummary = (alerts) => {
  if (alerts.length === 0) return "Alert aktif: tidak ada.";
  const count = (level) => alerts.filter((a) => a.level === level).length;
  const lines = alerts
    .slice(0, MAX_LINES)
    .map((a) => `- UID ${a.uid} | ${a.level} | ${a.source} | ${a.detail}`);
  const rest = alerts.length - MAX_LINES;
  if (rest > 0) lines.push(`- dan ${rest} alert lainnya`);
  return [
    `Alert aktif: ${alerts.length} alert (${count("Critical")} Critical, ${count("Warning")} Warning)`,
    ...lines,
  ].join("\n");
};
