import * as tf from "@tensorflow/tfjs";
import { WINDOW_SIZE } from "./features.js";

// Yang disimpan adalah promise-nya: kalau loader dipanggil bersamaan (misalnya
// effect dijalankan dua kali oleh StrictMode), model tetap hanya dimuat sekali.
let lstmModelPromise = null;

export const loadLSTMModel = (url = "/lstm_tfjs/model.json") => {
  lstmModelPromise ??= tf
    .loadLayersModel(url)
    .then((model) => {
      console.log("✅ LSTM model loaded successfully");
      return model;
    })
    .catch((error) => {
      console.error("❌ Error loading LSTM model:", error);
      return null;
    });
  return lstmModelPromise;
};

// Prediksi banyak jendela sekaligus (satu tensor [n, 30, 4]).
// Hasil: persen bulat 0-100 per jendela. Model null -> semua 0.
export const predictRisks = async (model, windows) => {
  if (windows.length === 0) return [];
  if (!model) {
    console.warn("LSTM model not available, risk set to 0");
    return windows.map(() => 0);
  }
  let input;
  let output;
  try {
    input = tf.tensor3d(windows, [windows.length, WINDOW_SIZE, 4]);
    output = model.predict(input);
    const data = await output.data();
    return Array.from(data, (p) => Math.round(p * 100));
  } finally {
    // Bebaskan tensor walau predict gagal, supaya tidak bocor saat jalan berjam-jam
    input?.dispose();
    output?.dispose();
  }
};
