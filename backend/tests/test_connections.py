from types import SimpleNamespace

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.api.dependencies import get_current_user, require_verified_physiotherapist
from app.database.connection import Base, get_db
from app.main import app
from app.models import Patient, PatientTherapistAssignment, Physiotherapist, User


def make_user(db, email, role):
    user = User(full_name=email, email=email, hashed_password="x", role=role)
    db.add(user)
    db.flush()
    return user


def test_invite_then_accept():
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    with Session(engine) as db:
        patient_user = make_user(db, "pat@example.com", "PATIENT")
        physio_user = make_user(db, "doc@example.com", "PHYSIOTHERAPIST")
        db.add(Patient(user_id=patient_user.id))
        db.add(Physiotherapist(user_id=physio_user.id, qualification="BPT",
                               registration_number="R1", years_experience=1,
                               verification_status="VERIFIED"))
        db.commit()
        current = SimpleNamespace(user=physio_user)
        app.dependency_overrides[get_db] = lambda: db
        app.dependency_overrides[get_current_user] = lambda: current.user
        app.dependency_overrides[require_verified_physiotherapist] = lambda: current.user
        try:
            client = TestClient(app)
            for email in ("pat@example.com", "pat@example.com", "nobody@example.com"):
                assert client.post("/api/connection-requests", json={"email": email}).status_code == 202
            assert db.query(PatientTherapistAssignment).count() == 0

            current.user = patient_user
            [request] = client.get("/api/patients/me/connection-requests").json()
            url = f"/api/patients/me/connection-requests/{request['id']}"
            assert client.post(url, json={"action": "ACCEPT"}).status_code == 200
            assert db.query(PatientTherapistAssignment).count() == 1
            assert client.get("/api/patients/me/connection-requests").json() == []
        finally:
            app.dependency_overrides.clear()
