from pathlib import Path


MIGRATION = (
    Path(__file__).resolve().parents[1]
    / "backend"
    / "alembic"
    / "versions"
    / "20261224_extension_agent_notification_status.py"
)


def test_extension_agent_notification_migration_is_additive():
    source = MIGRATION.read_text(encoding="utf-8")

    assert 'revision = "20261224_agent_notify"' in source
    assert 'down_revision = "20261127_kebele_verification"' in source
    for column in (
        "notification_status",
        "notification_provider",
        "notification_channel",
        "notification_error",
        "notification_updated_at",
    ):
        assert column in source
    assert "op.drop_table" not in source
    assert "drop_constraint" not in source
