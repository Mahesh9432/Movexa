from datetime import date, datetime, timezone
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.dependencies import get_current_user, require_verified_physiotherapist
from app.database.connection import Base, get_db
from app.main import app
from app.models.exercise import Exercise
from app.models.patient import Patient
from app.models.patient_therapist_assignment import PatientTherapistAssignment
from app.models.physiotherapist import Physiotherapist
from app.models.prescription import Prescription
from app.models.rehab_session import RehabSession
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
        full_name="Riya Patient",
        email="riya@example.com",
        hashed_password="x",
        role="PATIENT",
        is_active=True,
    )
    pt_user = User(
        full_name="Dr. Kabir Physio",
        email="kabir@example.com",
        hashed_password="x",
        role="PHYSIOTHERAPIST",
        is_active=True,
    )
    session.add_all([p_user, pt_user])
    session.flush()

    patient = Patient(
        user_id=p_user.id,
        date_of_birth=date(1997, 5, 1),
        gender="Female",
        injury="Knee sprain",
        affected_area="Right knee",
        treatment_start_date=date(2026, 2, 1),
    )
    physio = Physiotherapist(
        user_id=pt_user.id,
        qualification="MPT",
        registration_number="MH-777",
        verification_status="VERIFIED",
    )
    session.add_all([patient, physio])
    session.flush()

    session.add(
        PatientTherapistAssignment(
            patient_id=patient.id,
            physiotherapist_id=physio.id,
            status="ACTIVE",
        )
    )
    session.commit()

    def override_get_db():
        yield session

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_current_user] = lambda: pt_user
    app.dependency_overrides[require_verified_physiotherapist] = lambda: pt_user

    with TestClient(app) as client:
        yield client, session, patient, physio

    app.dependency_overrides.clear()
    session.close()


def test_delete_exercise_hard_and_hidden_modes(env):
    client, db, patient, physio = env

    unused = Exercise(name="Unused Stretch", target_joint="Ankle", is_active=True)
    used = Exercise(name="Used Squat", target_joint="Knee", is_active=True)
    db.add_all([unused, used])
    db.flush()

    db.add(
        Prescription(
            patient_id=patient.id,
            physiotherapist_id=physio.id,
            exercise_id=used.id,
            target_sets=3,
            target_reps=10,
            is_active=True,
        )
    )
    db.commit()

    r1 = client.delete(f"/api/exercises/{unused.id}")
    assert r1.status_code == 200
    assert r1.json()["mode"] == "hard"
    assert db.query(Exercise).filter(Exercise.id == unused.id).first() is None

    r2 = client.delete(f"/api/exercises/{used.id}")
    assert r2.status_code == 200
    assert r2.json()["mode"] == "hidden"
    assert db.query(Exercise).filter(Exercise.id == used.id).first().is_active is False


def test_block_duplicate_active_prescription_and_delete_modes(env):
    client, db, patient, physio = env

    ex1 = Exercise(name="Heel Slides", target_joint="Knee", is_active=True)
    ex2 = Exercise(name="Quad Sets", target_joint="Knee", is_active=True)
    db.add_all([ex1, ex2])
    db.commit()

    # Add first exercise -> OK
    res1 = client.post(
        "/api/prescriptions",
        json={
            "patient_id": str(patient.id),
            "physiotherapist_id": str(physio.id),
            "exercise_id": str(ex1.id),
            "target_sets": 3,
            "target_reps": 10,
        },
    )
    assert res1.status_code == 201
    rx1_id = res1.json()["id"]

    # Duplicate active exercise for same patient -> 409
    dup = client.post(
        "/api/prescriptions",
        json={
            "patient_id": str(patient.id),
            "physiotherapist_id": str(physio.id),
            "exercise_id": str(ex1.id),
            "target_sets": 4,
            "target_reps": 12,
        },
    )
    assert dup.status_code == 409

    # Second distinct exercise in same patient's plan -> OK
    res2 = client.post(
        "/api/prescriptions",
        json={
            "patient_id": str(patient.id),
            "physiotherapist_id": str(physio.id),
            "exercise_id": str(ex2.id),
            "target_sets": 2,
            "target_reps": 15,
        },
    )
    assert res2.status_code == 201
    rx2_id = res2.json()["id"]

    # Unused prescription -> hard delete
    del2 = client.delete(f"/api/prescriptions/{rx2_id}")
    assert del2.status_code == 200
    assert del2.json()["mode"] == "hard"

    # Prescription with session history -> safely hidden
    db.add(
        RehabSession(
            patient_id=patient.id,
            prescription_id=UUID(rx1_id),
            status="COMPLETED",
            started_at=datetime(2026, 12, 20, 8, 0, tzinfo=timezone.utc),
            completed_at=datetime(2026, 12, 20, 8, 25, tzinfo=timezone.utc),
        )
    )
    db.commit()

    del1 = client.delete(f"/api/prescriptions/{rx1_id}")
    assert del1.status_code == 200
    assert del1.json()["mode"] == "hidden"
