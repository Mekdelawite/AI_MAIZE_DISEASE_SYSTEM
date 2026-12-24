import * as tf from "@tensorflow/tfjs";

const modelUrl = "/models/maize-validity/model.json";

async function main() {
  await tf.setBackend("cpu");
  await tf.ready();
  console.log("TensorFlow.js version:", tf.version.tfjs);
  console.log("Backend:", tf.getBackend());

  const model = await tf.loadLayersModel(modelUrl);
  console.log("Model loaded successfully.");
  console.log("Input shape:", model.inputs[0].shape);
  console.log("Output shape:", model.outputs[0].shape);

  const input = tf.zeros([1, 160, 160, 3]);
  const output = model.predict(input);
  console.log("Test output:", Array.from(await output.data()));
  input.dispose();
  output.dispose();
  model.dispose();
}

main().catch(err => {
  console.error("Verification failed:", err);
  process.exitCode = 1;
});
