from pathlib import Path
import random
from PIL import Image, ImageOps, ImageDraw

source = Path("dataset/invalid_image")
files = sorted(source.glob("COCO__*.jpg"))

if not files:
    print("No COCO images found in", source.resolve())
    raise SystemExit(1)

random.seed(42)
selected = random.sample(files, min(36, len(files)))

thumb_w, thumb_h = 180, 145
label_h = 25
columns = 6
rows = (len(selected) + columns - 1) // columns

sheet = Image.new(
    "RGB",
    (columns * thumb_w, rows * (thumb_h + label_h)),
    "white"
)
draw = ImageDraw.Draw(sheet)

for i, path in enumerate(selected):
    try:
        with Image.open(path) as im:
            im = ImageOps.exif_transpose(im).convert("RGB")
            im.thumbnail((thumb_w - 8, thumb_h - 8))

        x = (i % columns) * thumb_w
        y = (i // columns) * (thumb_h + label_h)

        sheet.paste(im, (x + (thumb_w - im.width) // 2, y + 4))
        draw.text((x + 5, y + thumb_h), path.name[:24], fill="black")
    except Exception as exc:
        print("Could not read", path.name, exc)

output = Path("coco_review.jpg").resolve()
sheet.save(output, quality=90)

print("COCO images available:", len(files))
print("Review sheet saved to:", output)