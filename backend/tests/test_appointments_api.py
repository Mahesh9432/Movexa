from datetime import date, datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.dependencies import get_current_user
from app.database.connection import Base, get_db
from app.main import app
from app.models.patient import Patient
from app.models.patient_therapist_assignment import PatientTherapistAssignment
from app.models.physiotherapist import Physiotherapist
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
        full_name="Asha Patient",
        email="asha@example.com",
        hashed_password="hashed",
        role="PATIENT",
        is_active=True,
    )
    pt_user = User(
        full_name="Dr. Vikram Physio",
        email="vikram@example.com",
        hashed_password="hashed",
        role="PHYSIOTHERAPIST",
        is_active=True,
    )
    session.add_all([p_user, pt_user])
    session.flush()

    patient = Patient(
        user_id=p_user.id,
        date_of_birth=date(1998, 4, 10),
        gender="Female",
        injury="ACL rehab",
        affected_area="Left knee",
        treatment_start_date=date(2026, 1, 1),
    )
    physio = Physiotherapist(
        user_id=pt_user.id,
        qualification="MPT",
        registration_number="MH-9001",
        clinic_name="Movexa Care Clinic",
        verification_status="VERIFIED",
    )
    session.add_all([patient, physio])
    session.flush()

    assignment = PatientTherapistAssignment(
        patient_id=patient.id,
        physiotherapist_id=physio.id,
        status="ACTIVE",
    )
    session.add(assignment)
    session.commit()

    def override_get_db():
        yield session

    app.dependency_overrides[get_db] = override_get_db

    with TestClient(app) as client:
        yield client, session, p_user, pt_user, assignment

    app.dependency_overrides.clear()
    session.close()


def as_user(user):
    app.dependency_overrides[get_current_user] = lambda: user


def test_patient_request_and_physio_accept(env):
    client, _db, p_user, pt_user, _a = env
    future = (datetime.now(timezone.utc) + timedelta(days=2)).isoformat()

    as_user(p_user)
    res = client.post(
        "/api/appointments",
        json={"scheduled_at": future, "duration_minutes": 45, "reason": "Knee check"},
    )
    assert res.status_code == 201
    appt = res.json()
    assert appt["status"] == "PENDING_PHYSIO"
    assert appt["physiotherapist_name"] == "Dr. Vikram Physio"

    # Visible to physio
    as_user(pt_user)
    listed = client.get("/api/appointments")
    assert listed.status_code == 200
    assert len(listed.json()) == 1
    assert listed.json()[0]["id"] == appt["id"]

    # Physio accepts
    acc = client.post(
        f"/api/appointments/{appt['id']}/respond",
        json={"action": "ACCEPT", "note": "See you at the clinic"},
    )
    assert acc.status_code == 200
    assert acc.json()["status"] == "CONFIRMED"
    assert acc.json()["response_note"] == "See you at the clinic"


def test_physio_reschedule_and_patient_accepts_new_time(env):
    client, _db, p_user, pt_user, _a = env
    initial = (datetime.now(timezone.utc) + timedelta(days=2)).isoformat()
    proposed = (datetime.now(timezone.utc) + timedelta(days=4)).isoformat()

    as_user(p_user)
    appt_id = client.post(
        "/api/appointments",
        json={"scheduled_at": initial, "reason": "Follow-up"},
    ).json()["id"]

    # Patient cannot accept their own pending request
    blocked = client.post(
        f"/api/appointments/{appt_id}/respond",
        json={"action": "ACCEPT"},
    )
    assert blocked.status_code == 409

    # Physio proposes a new time
    as_user(pt_user)
    resched = client.post(
        f"/api/appointments/{appt_id}/respond",
        json={
            "action": "RESCHEDULE",
            "proposed_at": proposed,
            "note": "Can we meet two days later?",
        },
    )
    assert resched.status_code == 200
    assert resched.json()["status"] == "RESCHEDULE_REQUESTED"
    assert resched.json()["proposed_at"] is not None

    # Patient accepts the new time -> CONFIRMED with updated scheduled_at
    as_user(p_user)
    confirmed = client.post(
        f"/api/appointments/{appt_id}/respond",
        json={"action": "ACCEPT"},
    )
    assert confirmed.status_code == 200
    assert confirmed.json()["status"] == "CONFIRMED"
    assert confirmed.json()["proposed_at"] is None


def test_reject_past_time_and_unassigned_patient(env):
    client, db, p_user, pt_user, assignment = env
    past = (datetime.now(timezone.utc) - timedelta(hours=2)).isoformat()
    future = (datetime.now(timezone.utc) + timedelta(days=1)).isoformat()

    as_user(p_user)
    bad = client.post("/api/appointments", json={"scheduled_at": past})
    assert bad.status_code == 422

    # Physio rejects a valid request
    valid = client.post("/api/appointments", json={"scheduled_at": future}).json()
    as_user(pt_user)
    rej = client.post(
        f"/api/appointments/{valid['id']}/respond",
        json={"action": "REJECT", "note": "Fully booked"},
    )
    assert rej.status_code == 200
    assert rej.json()["status"] == "REJECTED"

    # Unassigned patient gets 409
    assignment.status = "ENDED"
    assignment.ended_at = datetime.now(timezone.utc)
    db.commit()
    as_user(p_user)
    unassigned = client.post("/api/appointments", json={"scheduled_at": future})
    assert unassigned.status_code == 409
