import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as tf from "@tensorflow/tfjs";

const dir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../public/lstm_tfjs"
);

// Muat model dari disk lewat IO handler kustom (tfjs di Node tidak bisa fetch file).
export const loadModelFromDisk = async () => {
  const json = JSON.parse(await readFile(path.join(dir, "model.json"), "utf8"));
  const manifest = json.weightsManifest;
  const weightSpecs = manifest.flatMap((g) => g.weights);
  const buffers = await Promise.all(
    manifest.flatMap((g) => g.paths).map((p) => readFile(path.join(dir, p)))
  );
  const all = Buffer.concat(buffers);
  const weightData = all.buffer.slice(all.byteOffset, all.byteOffset + all.length);
  return tf.loadLayersModel({
    load: async () => ({
      modelTopology: json.modelTopology,
      weightSpecs,
      weightData,
      format: json.format,
      generatedBy: json.generatedBy,
      convertedBy: json.convertedBy,
    }),
  });
};
