// Mengubah model.json hasil Keras 3 ke format Keras 2 yang dibaca TensorFlow.js.
// Tanpa ini tf.loadLayersModel gagal ("An InputLayer should be passed either a
// `batchInputShape` or an `inputShape`") dan aplikasi jatuh ke risiko acak.
// Bobot (.bin) tidak diubah.
//
// Pakai: node scripts/fix-keras3-model.cjs [path/model.json]

const fs = require('fs');
const path = require('path');

const file = process.argv[2] || path.join(__dirname, '..', 'public', 'lstm_tfjs', 'model.json');
const model = JSON.parse(fs.readFileSync(file, 'utf8'));

// {module, class_name, config, registered_name} -> {class_name, config}; DTypePolicy -> 'float32'
function clean(value) {
  if (Array.isArray(value)) return value.map(clean);
  if (!value || typeof value !== 'object') return value;
  if (value.class_name === 'DTypePolicy') return value.config.name;
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (k === 'module' || k === 'registered_name') continue;
    out[k] = clean(v);
  }
  return out;
}

const layers = model.modelTopology.model_config.config.layers;
for (const layer of layers) {
  if (layer.config.batch_shape) {
    layer.config.batch_input_shape = layer.config.batch_shape;
    delete layer.config.batch_shape;
  }
  // Keras 3: [{args: [{config: {keras_history: [name, 0, 0]}}]}] -> Keras 2: [[[name, 0, 0, {}]]]
  layer.inbound_nodes = (layer.inbound_nodes || []).map((node) =>
    Array.isArray(node)
      ? node
      : node.args
          .filter((a) => a && a.class_name === '__keras_tensor__')
          .map((a) => [...a.config.keras_history, {}])
  );
  layer.config = clean(layer.config);
}

fs.writeFileSync(file, JSON.stringify(model));
console.log(`Model diperbarui: ${file}`);
