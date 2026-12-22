"""Automated tests for the inference image preprocessing pipeline."""

import numpy as np
from PIL import Image

from preprocess import ImagePreprocessor
from validator import ImageValidator


def test_preprocess_converts_resizes_and_normalizes_image(tmp_path, monkeypatch):
    image_path = tmp_path / "grayscale_sample.png"
    pixels = np.tile(np.arange(256, dtype=np.uint8), (256, 1))
    Image.fromarray(pixels, mode="L").save(image_path)

    monkeypatch.setattr(
        ImageValidator,
        "validate",
        staticmethod(lambda path: path),
    )

    tensor = ImagePreprocessor.preprocess(str(image_path))

    assert tensor.shape == (1, 224, 224, 3)
    assert tensor.dtype == np.float32
    assert np.isfinite(tensor).all()
    assert tensor.min() >= -1.0
    assert tensor.max() <= 1.0
    np.testing.assert_allclose(tensor[:, :, :, 0], tensor[:, :, :, 1])
    np.testing.assert_allclose(tensor[:, :, :, 1], tensor[:, :, :, 2])
