
from pathlib import Path
import shutil

SOURCE = Path(r"C:\Users\nigus\Documents\Downloads\archive\data")
DESTINATION = Path(
    r"D:\Projects\AI_MAIZE_DISEASE_SYSTEM\ml_model"
    r"\validity_classifier\dataset\valid_maize_leaf"
)

VALID_EXTENSIONS = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}

CLASS_FOLDERS = [
    "Blight",
    "Common_Rust",
    "Gray_Leaf_Spot",
    "Healthy",
]

def main():
    if not SOURCE.is_dir():
        raise FileNotFoundError(f"Source dataset not found: {SOURCE}")

    DESTINATION.mkdir(parents=True, exist_ok=True)

    copied = 0

    for class_name in CLASS_FOLDERS:
        class_dir = SOURCE / class_name

        if not class_dir.is_dir():
            print(f"WARNING: Missing class folder: {class_dir}")
            continue

        for image_path in class_dir.rglob("*"):
            if not image_path.is_file():
                continue

            if image_path.suffix.lower() not in VALID_EXTENSIONS:
                continue

            # Prefix filenames with their original class to avoid
            # overwriting images with identical filenames.
            destination_name = f"{class_name}__{image_path.name}"
            destination_path = DESTINATION / destination_name

            if destination_path.exists():
                print(f"SKIPPED existing file: {destination_name}")
                continue

            shutil.copy2(image_path, destination_path)
            copied += 1

        print(f"Processed class: {class_name}")

    print(f"\nFinished. Images copied during this run: {copied}")
    print(f"Destination: {DESTINATION}")

if __name__ == "__main__":
    main()
