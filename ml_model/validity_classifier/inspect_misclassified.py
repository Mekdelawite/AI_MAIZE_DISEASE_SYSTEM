from pathlib import Path
import numpy as np
import tensorflow as tf
from tensorflow.keras.utils import load_img, img_to_array
from tensorflow.keras.applications.mobilenet_v2 import preprocess_input

ROOT = Path.cwd()
MODEL_PATH = ROOT / "artifacts" / "maize_validity_best.keras"
TEST_DIR = ROOT / "split" / "test"
IMAGE_SIZE = (160, 160)
THRESHOLD = 0.5
EXTENSIONS = {".jpg", ".jpeg", ".png", ".bmp", ".webp", ".tif", ".tiff"}

if not MODEL_PATH.exists():
    raise FileNotFoundError(f"Model not found: {MODEL_PATH}")

if not TEST_DIR.exists():
    raise FileNotFoundError(f"Test directory not found: {TEST_DIR}")

class_indices = {"invalid_image": 0, "valid_maize_leaf": 1}
model = tf.keras.models.load_model(MODEL_PATH, compile=False)

errors = []
total = 0

print("Loading model and inspecting test images...")
print("This may take a little time on CPU.\n")

for class_name, true_label in class_indices.items():
    folder = TEST_DIR / class_name

    if not folder.exists():
        raise FileNotFoundError(f"Class folder not found: {folder}")

    paths = sorted(
        p for p in folder.rglob("*")
        if p.is_file() and p.suffix.lower() in EXTENSIONS
    )

    for start in range(0, len(paths), 16):
        batch_paths = paths[start:start + 16]
        images = []

        for path in batch_paths:
            image = load_img(path, target_size=IMAGE_SIZE, color_mode="rgb")
            images.append(img_to_array(image))

        batch = preprocess_input(np.asarray(images, dtype=np.float32))
        scores = model.predict(batch, verbose=0).reshape(-1)

        for path, score in zip(batch_paths, scores):
            predicted_label = int(score >= THRESHOLD)
            total += 1

            if predicted_label != true_label:
                predicted_name = (
                    "valid_maize_leaf" if predicted_label == 1
                    else "invalid_image"
                )
                errors.append((path, class_name, predicted_name, float(score)))

print(f"Images inspected: {total}")
print(f"Misclassified images: {len(errors)}")
print("\n--- MISCLASSIFIED IMAGES ---")

if not errors:
    print("No misclassified images found in this run.")
else:
    for i, (path, actual, predicted, score) in enumerate(errors, 1):
        print(f"\n{i}. File: {path.relative_to(ROOT)}")
        print(f"   Actual: {actual}")
        print(f"   Predicted: {predicted}")
        print(f"   Valid-maize probability: {score:.6f}")

print("\nInspection complete. No files were changed.")
