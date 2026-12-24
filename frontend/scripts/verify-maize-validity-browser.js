
import * as tf from "@tensorflow/tfjs";

const result = document.getElementById("result");
const imageFile = document.getElementById("imageFile");
const preview = document.getElementById("preview");

let model = null;

async function loadModel() {
  result.textContent = "Loading maize validity model...";

  await tf.setBackend("cpu");
  await tf.ready();

  model = await tf.loadGraphModel(
    "/models/maize-validity-graph/model.json"
  );

  result.textContent =
    "Model loaded successfully.\nSelect a real image to test.";
}

imageFile.addEventListener("change", async () => {
  const file = imageFile.files?.[0];
  if (!file) return;

  if (!model) {
    result.textContent = "Model is not ready yet. Please wait.";
    return;
  }

  let imageUrl = null;
  let input = null;
  let output = null;

  try {
    result.textContent = "Processing image...";

    imageUrl = URL.createObjectURL(file);
    preview.src = imageUrl;
    preview.style.display = "block";

    await new Promise((resolve, reject) => {
      preview.onload = resolve;
      preview.onerror = () => reject(
        new Error("Could not read the selected image.")
      );
    });

    input = tf.tidy(() => {
      const pixels = tf.browser.fromPixels(preview);
      const resized = tf.image.resizeBilinear(pixels, [160, 160]);
      return resized.toFloat().div(127.5).sub(1).expandDims(0);
    });

    output = model.execute(input);

    const predictionTensor = Array.isArray(output)
      ? output[0]
      : output;

    const values = await predictionTensor.data();
    const score = values[0];

    if (!Number.isFinite(score)) {
      throw new Error("The model returned an invalid score.");
    }

    // The model was trained with:
    // 0 = invalid_image, 1 = valid_maize_leaf
    // Threshold = 0.5
    const isMaizeLeaf = score >= 0.5;

    result.textContent =
      "Image: " + file.name + "\n" +
      "Model output: " + score.toFixed(6) + "\n" +
      "Classification: " +
      (isMaizeLeaf ? "VALID MAIZE LEAF" : "INVALID IMAGE") +
      "\n\n" +
      "This is a model prediction, not a guarantee. " +
      "Test several real images before using it in diagnosis.";

    if (Array.isArray(output)) {
      output.forEach(tensor => tensor.dispose());
    } else {
      output.dispose();
    }
    output = null;
  } catch (error) {
    result.textContent =
      "Test failed: " + (error?.message || String(error));
    console.error(error);
  } finally {
    if (input) input.dispose();
    if (output) {
      if (Array.isArray(output)) {
        output.forEach(tensor => tensor.dispose());
      } else {
        output.dispose();
      }
    }
    if (imageUrl) URL.revokeObjectURL(imageUrl);
  }
});

loadModel().catch(error => {
  result.textContent =
    "Model loading failed: " + (error?.message || String(error));
  console.error(error);
});
