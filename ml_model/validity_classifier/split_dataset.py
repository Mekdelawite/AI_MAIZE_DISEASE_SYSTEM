
from pathlib import Path
import random
import shutil

ROOT = Path("dataset")
OUTPUT = Path("split")
EXTENSIONS = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}
CLASSES = ["valid_maize_leaf", "invalid_image"]

if OUTPUT.exists() and any(OUTPUT.iterdir()):
    raise SystemExit(
        "STOP: split folder already contains files. "
        "Rename or remove that folder manually before retrying."
    )

random.seed(42)
plan = {}

for class_name in CLASSES:
    images = [
        p for p in (ROOT / class_name).rglob("*")
        if p.is_file() and p.suffix.lower() in EXTENSIONS
    ]

    random.shuffle(images)
    n = len(images)
    a = int(n * 0.70)
    b = int(n * 0.85)

    plan[class_name] = {
        "train": images[:a],
        "val": images[a:b],
        "test": images[b:],
    }

# Create and verify every destination before copying.
for class_name, splits in plan.items():
    for split_name in splits:
        (OUTPUT / split_name / class_name).mkdir(
            parents=True, exist_ok=True
        )

for class_name, splits in plan.items():
    for split_name, images in splits.items():
        target_dir = OUTPUT / split_name / class_name

        for i, source in enumerate(images):
            target = target_dir / f"{i:05d}{source.suffix.lower()}"
            shutil.copyfile(source, target)

print("Split completed:\n")
for split_name in ["train", "val", "test"]:
    total = 0
    for class_name in CLASSES:
        folder = OUTPUT / split_name / class_name
        count = sum(1 for p in folder.iterdir() if p.is_file())
        total += count
        print(f"{split_name}/{class_name}: {count}")
    print(f"{split_name} total: {total}\n")

print("Original dataset remains unchanged.")
print("Output:", OUTPUT.resolve())
