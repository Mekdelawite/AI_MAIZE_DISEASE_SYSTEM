import os
os.environ["TF_CPP_MIN_LOG_LEVEL"] = "2"

import json
from pathlib import Path

import numpy as np
import tensorflow as tf
from tensorflow.keras import layers, models
from tensorflow.keras.applications import MobileNetV2
from tensorflow.keras.applications.mobilenet_v2 import preprocess_input
from tensorflow.keras.preprocessing.image import ImageDataGenerator
from tensorflow.keras.callbacks import (
    ModelCheckpoint,
    EarlyStopping,
    ReduceLROnPlateau,
)

# Keep CPU and memory usage reasonable for this computer.
tf.config.threading.set_intra_op_parallelism_threads(2)
tf.config.threading.set_inter_op_parallelism_threads(2)
tf.keras.utils.set_random_seed(42)

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "split"
OUTPUT_DIR = BASE_DIR / "artifacts"
OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

IMAGE_SIZE = (160, 160)
BATCH_SIZE = 8
EPOCHS = 12
BEST_MODEL = OUTPUT_DIR / "maize_validity_best.keras"

for split_name in ("train", "val", "test"):
    if not (DATA_DIR / split_name).is_dir():
        raise FileNotFoundError(f"Missing dataset folder: {DATA_DIR / split_name}")

# Mild augmentation for training only.
train_datagen = ImageDataGenerator(
    preprocessing_function=preprocess_input,
    rotation_range=12,
    width_shift_range=0.08,
    height_shift_range=0.08,
    zoom_range=0.12,
    horizontal_flip=True,
    fill_mode="nearest",
)

eval_datagen = ImageDataGenerator(
    preprocessing_function=preprocess_input
)

train_gen = train_datagen.flow_from_directory(
    str(DATA_DIR / "train"),
    target_size=IMAGE_SIZE,
    batch_size=BATCH_SIZE,
    class_mode="binary",
    shuffle=True,
    seed=42,
)

val_gen = eval_datagen.flow_from_directory(
    str(DATA_DIR / "val"),
    target_size=IMAGE_SIZE,
    batch_size=BATCH_SIZE,
    class_mode="binary",
    shuffle=False,
)

test_gen = eval_datagen.flow_from_directory(
    str(DATA_DIR / "test"),
    target_size=IMAGE_SIZE,
    batch_size=BATCH_SIZE,
    class_mode="binary",
    shuffle=False,
)

print("\nClass mapping:", train_gen.class_indices)

if train_gen.class_indices.get("valid_maize_leaf") != 1:
    raise ValueError(
        "Expected valid_maize_leaf to have label 1. "
        "Check the dataset folder names."
    )

# Compensate for the moderate difference in class counts.
counts = np.bincount(train_gen.classes, minlength=2)
total = int(counts.sum())
class_weights = {
    i: total / (2.0 * max(int(counts[i]), 1))
    for i in range(2)
}
print("Training class counts:", counts.tolist())
print("Class weights:", class_weights)

# Use ImageNet pretrained features; freeze the backbone initially.
backbone = MobileNetV2(
    weights="imagenet",
    include_top=False,
    input_shape=(IMAGE_SIZE[0], IMAGE_SIZE[1], 3),
)
backbone.trainable = False

inputs = layers.Input(shape=(IMAGE_SIZE[0], IMAGE_SIZE[1], 3))
x = backbone(inputs, training=False)
x = layers.GlobalAveragePooling2D()(x)
x = layers.Dropout(0.25)(x)
outputs = layers.Dense(1, activation="sigmoid")(x)

model = models.Model(inputs, outputs, name="maize_image_validity")
model.compile(
    optimizer=tf.keras.optimizers.Adam(learning_rate=1e-3),
    loss="binary_crossentropy",
    metrics=[
        "accuracy",
        tf.keras.metrics.Precision(name="precision"),
        tf.keras.metrics.Recall(name="recall"),
        tf.keras.metrics.AUC(name="auc"),
    ],
)

model.summary()

callbacks = [
    ModelCheckpoint(
        filepath=str(BEST_MODEL),
        monitor="val_loss",
        save_best_only=True,
        verbose=1,
    ),
    EarlyStopping(
        monitor="val_loss",
        patience=3,
        restore_best_weights=True,
        verbose=1,
    ),
    ReduceLROnPlateau(
        monitor="val_loss",
        factor=0.3,
        patience=2,
        min_lr=1e-6,
        verbose=1,
    ),
]

print("\nStarting training...")
history = model.fit(
    train_gen,
    validation_data=val_gen,
    epochs=EPOCHS,
    callbacks=callbacks,
    class_weight=class_weights,
    verbose=1,
)

# Evaluate the best checkpoint on the separate, untouched test split.
print("\nLoading best validation checkpoint...")
model = tf.keras.models.load_model(BEST_MODEL)

test_gen.reset()
test_metrics = model.evaluate(test_gen, return_dict=True, verbose=1)

test_gen.reset()
probabilities = model.predict(test_gen, verbose=1).reshape(-1)
y_true = test_gen.classes
y_pred = (probabilities >= 0.5).astype(np.int32)

tn = int(np.sum((y_true == 0) & (y_pred == 0)))
fp = int(np.sum((y_true == 0) & (y_pred == 1)))
fn = int(np.sum((y_true == 1) & (y_pred == 0)))
tp = int(np.sum((y_true == 1) & (y_pred == 1)))

results = {
    "class_indices": train_gen.class_indices,
    "image_size": list(IMAGE_SIZE),
    "threshold": 0.5,
    "test_metrics": {k: float(v) for k, v in test_metrics.items()},
    "confusion_matrix": {
        "true_invalid_predicted_invalid": tn,
        "true_invalid_predicted_valid": fp,
        "true_valid_predicted_invalid": fn,
        "true_valid_predicted_valid": tp,
    },
    "test_samples": int(len(y_true)),
}

with open(OUTPUT_DIR / "test_results.json", "w", encoding="utf-8") as f:
    json.dump(results, f, indent=2)

with open(OUTPUT_DIR / "class_mapping.json", "w", encoding="utf-8") as f:
    json.dump({
        "class_indices": train_gen.class_indices,
        "input_size": list(IMAGE_SIZE),
        "valid_probability_threshold": 0.5,
        "preprocessing": "tensorflow.keras.applications.mobilenet_v2.preprocess_input",
    }, f, indent=2)

print("\n========== TEST RESULTS ==========")
for name, value in test_metrics.items():
    print(f"{name}: {value:.4f}")

print("\nConfusion matrix at threshold 0.5:")
print("True invalid, predicted invalid:", tn)
print("True invalid, predicted valid:  ", fp)
print("True valid, predicted invalid:  ", fn)
print("True valid, predicted valid:    ", tp)

print("\nSaved best model:", BEST_MODEL)
print("Saved test results:", OUTPUT_DIR / "test_results.json")
print("Training complete.")
