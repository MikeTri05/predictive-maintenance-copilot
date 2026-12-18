// Normalisasi StandardScaler: (x - mean) / std per fitur, dihitung dari seluruh
// dataset (877.209 baris). Urutan: pressure, rotate, vibration, volt.
// Model dilatih dengan input yang sudah diskalakan: tanpa ini semua risiko ~1%.
export const FEATURE_MEAN = [100.8614, 446.5707, 40.3865, 170.7809];
export const FEATURE_STD = [11.0522, 52.6989, 5.3719, 15.5113];

export const WINDOW_SIZE = 30;

export const scaleFeatures = (row) =>
  row.map((v, i) => (v - FEATURE_MEAN[i]) / FEATURE_STD[i]);

const toVector = (r) => [
  parseFloat(r.pressure),
  parseFloat(r.rotate),
  parseFloat(r.vibration),
  parseFloat(r.volt),
];

// Jendela 30 x 4 dari baris yang sudah berurutan waktu: ambil 30 terakhir,
// pad di depan dengan baris pertama bila kurang, nol semua bila kosong.
export const toWindow = (rows) => {
  const features = rows.slice(-WINDOW_SIZE).map((r) => scaleFeatures(toVector(r)));
  if (features.length === 0) {
    return Array.from({ length: WINDOW_SIZE }, () => [0, 0, 0, 0]);
  }
  while (features.length < WINDOW_SIZE) {
    features.unshift([...features[0]]);
  }
  return features;
};

// Z-score satu baris terhadap rata-rata dan simpangan baku dataset.
export const zScores = (row) => {
  const [pressure, rotate, vibration, volt] = scaleFeatures(toVector(row));
  return { pressure, rotate, vibration, volt };
};
