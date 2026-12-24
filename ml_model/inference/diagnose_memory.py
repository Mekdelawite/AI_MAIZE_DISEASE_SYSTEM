"""Measure process RSS through the MaizeCare inference lifecycle.

Run from the repository root:
    python -m ml_model.inference.diagnose_memory path/to/maize_leaf.jpg [--gradcam]

RSS is this process's resident memory, not host/system memory or container
memory accounting. TensorFlow and model stages are reported as deltas as well
as absolute RSS. Results depend on OS, TensorFlow build, and allocator behavior.
"""

from __future__ import annotations

import argparse
import gc
import os
import sys
from pathlib import Path

import psutil


def rss_mb(process: psutil.Process) -> float:
    return process.memory_info().rss / (1024 * 1024)


def report(stage: str, process: psutil.Process, baseline: float) -> None:
    current = rss_mb(process)
    print(f"{stage}: RSS={current:.1f} MiB, delta_from_baseline={current - baseline:+.1f} MiB", flush=True)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("image", type=Path)
    parser.add_argument("--gradcam", action="store_true", help="also initialize and run Grad-CAM")
    args = parser.parse_args()
    if not args.image.is_file():
        parser.error(f"image does not exist: {args.image}")

    process = psutil.Process(os.getpid())
    baseline = rss_mb(process)
    report("baseline (Python + psutil)", process, baseline)

    # Import TF only after baseline so its incremental footprint is visible.
    import tensorflow as tf

    report(f"after TensorFlow import ({tf.__version__})", process, baseline)

    from ml_model.inference.validator import ImageValidator

    ImageValidator._load_validity_model()
    report("after validity classifier load", process, baseline)

    from ml_model.ai_service.diagnosis_service import DiagnosisService

    service = DiagnosisService()
    report("after disease classifier load + warm-up", process, baseline)

    result = service.diagnose(str(args.image), explain=False)
    del result
    gc.collect()
    report("after complete diagnosis + GC", process, baseline)

    if args.gradcam:
        result = service.diagnose(str(args.image), explain=True)
        del result
        gc.collect()
        report("after Grad-CAM initialization + diagnosis + GC", process, baseline)
    else:
        print("Grad-CAM stage: skipped (pass --gradcam to measure)", flush=True)

    print("Note: RSS excludes neither shared-library residency nor allocator caches; it is not Render container memory usage.", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
