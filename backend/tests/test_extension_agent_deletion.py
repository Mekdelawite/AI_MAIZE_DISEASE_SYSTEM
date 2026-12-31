from flask import Flask
from flask_jwt_extended import create_access_token
from sqlalchemy import event

from backend.app.extensions import db, jwt
from backend.app.models import (
    ExtensionAgentActivation,
    ExtensionAgentAssignmentHistory,
    GeographyRegion,
    GeographyWoreda,
    GeographyZone,
    User,
)
from backend.app.routes.admin import admin_bp


def _create_test_app():
    app = Flask(__name__)
    app.config.update(
        SQLALCHEMY_DATABASE_URI="sqlite:///:memory:",
        SQLALCHEMY_TRACK_MODIFICATIONS=False,
        JWT_SECRET_KEY="test-only-key-for-isolated-deletion-tests",
    )
    db.init_app(app)
    jwt.init_app(app)
    app.register_blueprint(admin_bp)
    return app


def test_delete_extension_agent_removes_only_its_activation():
    app = _create_test_app()
    with app.app_context():
        @event.listens_for(db.engine, "connect")
        def enable_foreign_keys(connection, _):
            connection.execute("PRAGMA foreign_keys=ON")

        db.create_all()
        try:
            admin = User(
                phone_number="09110000999",
                full_name="Test Admin",
                role="admin",
                password_hash="test",
            )
            agents = [
                User(phone_number=f"0911000000{i}", full_name=f"Agent {i}",
                     role="extension_agent", password_hash="test")
                for i in (1, 2)
            ]
            db.session.add_all([admin, *agents])
            db.session.flush()
            selected_id, other_id = (agent.id for agent in agents)
            db.session.add_all([
                ExtensionAgentActivation(user_id=agent.id, verification_method="sms")
                for agent in agents
            ])
            db.session.commit()
            token = create_access_token(
                identity=str(admin.id),
                additional_claims={"role": "admin"},
            )
            response = app.test_client().delete(
                f"/api/admin/extension-agents/{selected_id}",
                headers={"Authorization": f"Bearer {token}"},
            )
            assert response.status_code == 200
            assert db.session.get(User, selected_id) is None
            assert db.session.get(ExtensionAgentActivation, selected_id) is None
            assert db.session.get(User, other_id) is not None
            assert db.session.get(ExtensionAgentActivation, other_id) is not None
        finally:
            db.session.remove()
            db.drop_all()


def test_delete_extension_agent_with_assignment_history_is_blocked_and_preserved():
    app = _create_test_app()
    with app.app_context():
        @event.listens_for(db.engine, "connect")
        def enable_foreign_keys(connection, _):
            connection.execute("PRAGMA foreign_keys=ON")

        db.create_all()
        try:
            admin = User(
                phone_number="09110000998",
                full_name="Test Admin",
                role="admin",
                password_hash="test",
            )
            agent = User(
                phone_number="09110000101",
                full_name="Assigned Agent",
                role="extension_agent",
                password_hash="test",
            )
            region = GeographyRegion(id="history-region", name_en="History Region")
            zone = GeographyZone(
                id="history-zone",
                region_id=region.id,
                name_en="History Zone",
            )
            woreda = GeographyWoreda(
                id="history-woreda",
                zone_id=zone.id,
                name_en="History Woreda",
            )
            db.session.add_all([admin, agent, region, zone, woreda])
            db.session.flush()
            history = ExtensionAgentAssignmentHistory(
                user_id=agent.id,
                new_woreda_id=woreda.id,
            )
            db.session.add(history)
            db.session.commit()
            agent_id = agent.id
            history_id = history.id

            token = create_access_token(
                identity=str(admin.id),
                additional_claims={"role": "admin"},
            )
            response = app.test_client().delete(
                f"/api/admin/extension-agents/{agent_id}",
                headers={"Authorization": f"Bearer {token}"},
            )

            assert response.status_code == 409
            assert response.get_json()["error"]["code"] == "EXTENSION_AGENT_HISTORY_EXISTS"
            assert db.session.get(User, agent_id) is not None
            preserved_history = db.session.get(ExtensionAgentAssignmentHistory, history_id)
            assert preserved_history is not None
            assert preserved_history.user_id == agent_id
            assert preserved_history.new_woreda_id == woreda.id
        finally:
            db.session.remove()
            db.drop_all()
