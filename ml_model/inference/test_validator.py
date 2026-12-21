"""Automated validity-classifier tests using a small deterministic fake model."""

import numpy as np
import pytest
from PIL import Image

from validator import ImageValidator
from ml_model.inference.exceptions import ImageNotFoundError, InvalidImageError


@pytest.fixture
def validity_image(tmp_path):
    image_path = tmp_path / "sample_leaf.jpg"
    pixels = np.random.default_rng(532).integers(
        0,
        256,
        size=(240, 240, 3),
        dtype=np.uint8,
    )
    Image.fromarray(pixels, mode="RGB").save(image_path)
    return image_path


@pytest.fixture
def fake_validity_model(monkeypatch):
    class FakeModel:
        probabilities = np.array([[0.15, 0.85]], dtype=np.float32)
        observed_tensor = None

        def predict(self, tensor, verbose=0):
            self.observed_tensor = tensor
            assert verbose == 0
            return self.probabilities

    model = FakeModel()
    config = {
        "input_size": [32, 32],
        "class_indices": {"invalid_image": 0, "valid_maize_leaf": 1},
        "valid_probability_threshold": 0.75,
    }
    monkeypatch.setattr(
        ImageValidator,
        "_load_validity_model",
        classmethod(lambda _cls: (model, config)),
    )
    return model


def test_validity_classifier_accepts_score_above_configured_threshold(
    validity_image,
    fake_validity_model,
):
    ImageValidator._validate_maize_leaf(validity_image)

    assert fake_validity_model.observed_tensor.shape == (1, 32, 32, 3)
    assert np.isfinite(fake_validity_model.observed_tensor).all()


def test_validity_classifier_rejects_score_below_configured_threshold(
    validity_image,
    fake_validity_model,
):
    fake_validity_model.probabilities = np.array([[0.80, 0.20]], dtype=np.float32)

    with pytest.raises(InvalidImageError, match="does not appear to show a maize leaf"):
        ImageValidator._validate_maize_leaf(validity_image)


def test_validator_rejects_missing_image(tmp_path):
    with pytest.raises(ImageNotFoundError):
        ImageValidator.validate(tmp_path / "missing.jpg")
