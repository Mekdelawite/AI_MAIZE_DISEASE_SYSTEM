from backend.app.services.auth_service import AuthService
from backend.app.services.sms_service import SMSService


def test_auth_and_sms_normalize_etopian_09_and_plus_251_formats():
    for value in ("0911998877", "+251911998877"):
        normalized = AuthService.normalize_phone(value)
        assert normalized == "+251911998877"
        assert SMSService._normalize_phone(value) == "+251911998877"
