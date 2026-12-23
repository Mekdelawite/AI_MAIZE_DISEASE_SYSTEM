"""Automated, model-independent tests for the disease predictor contract."""

import importlib
import sys
import types

import numpy as np
import pytest


@pytest.fixture
def predictor_module(monkeypatch):
    """A fake model verifies the prediction result without loading model weights."""
    previous_predictor = sys.modules.pop("predictor", None)
    logger_stub = types.ModuleType("logger")
    logger_stub.log_prediction = lambda **_kwargs: None
    logger_stub.log_error = lambda **_kwargs: None
    monkeypatch.setitem(sys.modules, "logger", logger_stub)
    module = importlib.import_module("predictor")
    yield module
    sys.modules.pop("predictor", None)
    if previous_predictor is not None:
        sys.modules["predictor"] = previous_predictor


def test_predict_returns_class_confidence_and_top_predictions(
    predictor_module,
    monkeypatch,
):
    class FakeModel:
        def predict(self, tensor, verbose=0):
            assert tensor.shape == (1, 224, 224, 3)
            assert verbose == 0
            return np.array([[0.05, 0.80, 0.10, 0.05]], dtype=np.float32)

    monkeypatch.setattr(
        predictor_module.ImagePreprocessor,
        "preprocess",
        staticmethod(lambda _path: np.zeros((1, 224, 224, 3), dtype=np.float32)),
    )

    predictor = object.__new__(predictor_module.DiseasePredictor)
    predictor.model = FakeModel()
    result = predictor.predict("unused-test-image.jpg")

    assert result["prediction"]["class_name"] == "Common_Rust"
    assert result["prediction"]["confidence"] == 80.0
    assert result["prediction"]["status"] == "High Confidence"
    assert result["top_predictions"][0]["class_name"] == "Common_Rust"
    assert len(result["top_predictions"]) == 3
