import pytest
from sqlalchemy.engine import make_url
from sqlalchemy import text

from backend.app.main import create_app
from backend.app.extensions import db


@pytest.fixture(scope="session")
def app():
    app = create_app("testing")
    with app.app_context():
        uri = app.config.get("SQLALCHEMY_DATABASE_URI")
        if not uri:
            raise RuntimeError("Tests require DATABASE_URL targeting ai_maize_disease_test.")
        parsed = make_url(uri)
        if parsed.get_backend_name() != "postgresql" or parsed.database != "ai_maize_disease_test":
            raise RuntimeError("Refusing destructive test setup: configured database must be ai_maize_disease_test.")
        actual = db.session.execute(text("SELECT current_database()")).scalar_one()
        if actual != "ai_maize_disease_test":
            raise RuntimeError(f"Refusing destructive test setup: connected to {actual!r}.")
        db.drop_all()
        db.create_all()
    yield app
    with app.app_context():
        db.session.remove()
        db.drop_all()


@pytest.fixture()
def client(app):
    return app.test_client()


@pytest.fixture()
def database(app):
    with app.app_context():
        actual = db.session.execute(text("SELECT current_database()")).scalar_one()
        if actual != "ai_maize_disease_test":
            raise RuntimeError(f"Refusing destructive test setup: connected to {actual!r}.")
        db.session.remove()
        db.drop_all()
        db.create_all()
        yield db
        db.session.remove()
        db.drop_all()
