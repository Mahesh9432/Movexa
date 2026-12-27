from datetime import date, datetime, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.dependencies import get_current_user
from app.database.connection import Base, get_db
from app.main import app
from app.models.exercise import Exercise
from app.models.patient import Patient
from app.models.physiotherapist import Physiotherapist
from app.models.prescription import Prescription
from app.models.rehab_session import RehabSession
from app.models.rep_metric import RepMetric
from app.models.user import User


@pytest.fixture
def env():
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    TestingSession = sessionmaker(bind=engine, autocommit=False, autoflush=False)
    session = TestingSession()

    p_user = User(
        full_name="Meera Patient",
        email="meera@example.com",
        hashed_password="hashed",
        role="PATIENT",
        is_active=True,
    )
    pt_user = User(
        full_name="Dr. Arjun Physio",
        email="arjun@example.com",
        hashed_password="hashed",
        role="PHYSIOTHERAPIST",
        is_active=True,
    )
    session.add_all([p_user, pt_user])
    session.flush()

    patient = Patient(
        user_id=p_user.id,
        date_of_birth=date(1996, 6, 12),
        gender="Female",
        injury="Shoulder impingement",
        affected_area="Right shoulder",
        treatment_start_date=date(2026, 2, 1),
    )
    physio = Physiotherapist(
        user_id=pt_user.id,
        qualification="MPT",
        registration_number="MH-9012",
        verification_status="VERIFIED",
    )
    exercise = Exercise(
        name="Shoulder Flexion",
        target_joint="Shoulder",
        instructions="Raise arm slowly.",
        is_active=True,
    )
    session.add_all([patient, physio, exercise])
    session.flush()

    rx = Prescription(
        patient_id=patient.id,
        physiotherapist_id=physio.id,
        exercise_id=exercise.id,
        target_sets=3,
        target_reps=10,
        is_active=True,
    )
    session.add(rx)
    session.flush()

    rehab = RehabSession(
        patient_id=patient.id,
        prescription_id=rx.id,
        status="COMPLETED",
        started_at=datetime(2026, 12, 20, 9, 0, tzinfo=timezone.utc),
        completed_at=datetime(2026, 12, 20, 9, 20, tzinfo=timezone.utc),
    )
    session.add(rehab)
    session.flush()

    metric = RepMetric(
        session_id=rehab.id,
        rep_number=1,
        set_number=1,
        assessment_status="ASSESSED",
        range_of_motion=142.5,
        confidence=0.91,
        movement_data={"set_number": 1},
    )
    session.add(metric)
    session.commit()

    def override_get_db():
        yield session

    app.dependency_overrides[get_db] = override_get_db

    with TestClient(app) as client:
        yield client, p_user, pt_user

    app.dependency_overrides.clear()
    session.close()


def test_patient_can_read_own_progress(env):
    client, p_user, _pt_user = env
    app.dependency_overrides[get_current_user] = lambda: p_user

    res = client.get("/api/patients/me/progress")
    assert res.status_code == 200
    body = res.json()
    assert body["patient"]["full_name"] == "Meera Patient"
    assert body["summary"]["total_sessions"] == 1
    assert body["summary"]["completed_sessions"] == 1
    assert body["summary"]["assessed_repetitions"] == 1
    assert len(body["sessions"]) == 1
    assert body["sessions"][0]["exercise_name"] == "Shoulder Flexion"
    assert body["sessions"][0]["repetitions_data"][0]["range_of_motion"] == 142.5


def test_physio_cannot_access_patient_me_progress(env):
    client, _p_user, pt_user = env
    app.dependency_overrides[get_current_user] = lambda: pt_user

    res = client.get("/api/patients/me/progress")
    assert res.status_code == 403
