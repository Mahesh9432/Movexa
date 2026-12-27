from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session, aliased

from app.api.dependencies import get_current_user, require_role
from app.database.connection import get_db
from app.models.appointment import Appointment
from app.models.patient import Patient
from app.models.patient_therapist_assignment import PatientTherapistAssignment
from app.models.physiotherapist import Physiotherapist
from app.models.user import User
from app.schemas.appointment import (
    AppointmentCreate,
    AppointmentRespond,
    AppointmentResponse,
)

router = APIRouter(prefix="/api", tags=["Appointments"])


def _now_utc() -> datetime:
    return datetime.now(timezone.utc)


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _serialize(appointment, patient_user, physio, physio_user) -> dict:
    return {
        "id": appointment.id,
        "patient_id": appointment.patient_id,
        "physiotherapist_id": appointment.physiotherapist_id,
        "patient_name": patient_user.full_name,
        "patient_email": patient_user.email,
        "physiotherapist_name": physio_user.full_name,
        "clinic_name": physio.clinic_name,
        "scheduled_at": appointment.scheduled_at,
        "proposed_at": appointment.proposed_at,
        "duration_minutes": appointment.duration_minutes,
        "status": appointment.status,
        "reason": appointment.reason,
        "response_note": appointment.response_note,
        "created_at": appointment.created_at,
        "updated_at": appointment.updated_at,
    }


@router.get("/appointments", response_model=list[AppointmentResponse])
def list_appointments(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    patient_user_alias = aliased(User)
    physio_user_alias = aliased(User)

    base_query = (
        db.query(
            Appointment,
            Patient,
            patient_user_alias,
            Physiotherapist,
            physio_user_alias,
        )
        .join(Patient, Patient.id == Appointment.patient_id)
        .join(patient_user_alias, patient_user_alias.id == Patient.user_id)
        .join(Physiotherapist, Physiotherapist.id == Appointment.physiotherapist_id)
        .join(physio_user_alias, physio_user_alias.id == Physiotherapist.user_id)
    )

    if current_user.role == "PATIENT":
        rows = (
            base_query.filter(Patient.user_id == current_user.id)
            .order_by(Appointment.scheduled_at.asc())
            .all()
        )
    elif current_user.role == "PHYSIOTHERAPIST":
        rows = (
            base_query.filter(Physiotherapist.user_id == current_user.id)
            .order_by(Appointment.scheduled_at.asc())
            .all()
        )
    else:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to view appointments",
        )

    return [
        _serialize(appt, p_user, physio, pt_user)
        for appt, _patient, p_user, physio, pt_user in rows
    ]


@router.post(
    "/appointments",
    response_model=AppointmentResponse,
    status_code=status.HTTP_201_CREATED,
)
def request_appointment(
    data: AppointmentCreate,
    current_user: User = Depends(require_role("PATIENT")),
    db: Session = Depends(get_db),
):
    scheduled_at = _ensure_utc(data.scheduled_at)
    if scheduled_at <= _now_utc():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Please choose a future date and time.",
        )

    patient_row = (
        db.query(Patient, PatientTherapistAssignment, Physiotherapist, User)
        .join(
            PatientTherapistAssignment,
            PatientTherapistAssignment.patient_id == Patient.id,
        )
        .join(
            Physiotherapist,
            Physiotherapist.id == PatientTherapistAssignment.physiotherapist_id,
        )
        .join(User, User.id == Physiotherapist.user_id)
        .filter(
            Patient.user_id == current_user.id,
            PatientTherapistAssignment.status == "ACTIVE",
        )
        .first()
    )

    if patient_row is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Connect with a physiotherapist before requesting an appointment.",
        )

    patient, _assignment, physio, physio_user = patient_row
    now = _now_utc()

    appointment = Appointment(
        patient_id=patient.id,
        physiotherapist_id=physio.id,
        scheduled_at=scheduled_at,
        proposed_at=None,
        duration_minutes=data.duration_minutes,
        status="PENDING_PHYSIO",
        reason=data.reason.strip() if data.reason and data.reason.strip() else None,
        response_note=None,
        created_at=now,
        updated_at=now,
    )

    db.add(appointment)
    db.commit()
    db.refresh(appointment)

    return _serialize(appointment, current_user, physio, physio_user)


@router.post(
    "/appointments/{appointment_id}/respond",
    response_model=AppointmentResponse,
)
def respond_to_appointment(
    appointment_id: UUID,
    data: AppointmentRespond,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    patient_user_alias = aliased(User)
    physio_user_alias = aliased(User)

    row = (
        db.query(
            Appointment,
            Patient,
            patient_user_alias,
            Physiotherapist,
            physio_user_alias,
        )
        .join(Patient, Patient.id == Appointment.patient_id)
        .join(patient_user_alias, patient_user_alias.id == Patient.user_id)
        .join(Physiotherapist, Physiotherapist.id == Appointment.physiotherapist_id)
        .join(physio_user_alias, physio_user_alias.id == Physiotherapist.user_id)
        .filter(Appointment.id == appointment_id)
        .first()
    )

    if row is None:
        raise HTTPException(status_code=404, detail="Appointment not found")

    appointment, patient, p_user, physio, pt_user = row
    is_patient = current_user.role == "PATIENT" and patient.user_id == current_user.id
    is_physio = (
        current_user.role == "PHYSIOTHERAPIST"
        and physio.user_id == current_user.id
    )

    if not is_patient and not is_physio:
        raise HTTPException(status_code=404, detail="Appointment not found")

    note = data.note.strip() if data.note and data.note.strip() else None
    action = data.action
    now = _now_utc()

    if action == "CANCEL":
        if appointment.status not in (
            "PENDING_PHYSIO",
            "RESCHEDULE_REQUESTED",
            "CONFIRMED",
        ):
            raise HTTPException(
                status_code=409,
                detail="This appointment can no longer be cancelled.",
            )
        appointment.status = "CANCELLED"
        appointment.proposed_at = None
        if note is not None:
            appointment.response_note = note

    elif is_physio:
        if appointment.status != "PENDING_PHYSIO":
            raise HTTPException(
                status_code=409,
                detail="Only pending patient requests can be answered by the physiotherapist.",
            )

        if action == "ACCEPT":
            appointment.status = "CONFIRMED"
            appointment.proposed_at = None
            if note is not None:
                appointment.response_note = note
        elif action == "REJECT":
            appointment.status = "REJECTED"
            appointment.proposed_at = None
            if note is not None:
                appointment.response_note = note
        elif action == "RESCHEDULE":
            if data.proposed_at is None:
                raise HTTPException(
                    status_code=422,
                    detail="Select a new date and time to propose.",
                )
            proposed = _ensure_utc(data.proposed_at)
            if proposed <= now:
                raise HTTPException(
                    status_code=422,
                    detail="Proposed time must be in the future.",
                )
            appointment.status = "RESCHEDULE_REQUESTED"
            appointment.proposed_at = proposed
            if note is not None:
                appointment.response_note = note

    elif is_patient:
        if appointment.status != "RESCHEDULE_REQUESTED":
            raise HTTPException(
                status_code=409,
                detail="Waiting for your physiotherapist to respond first.",
            )

        if action == "ACCEPT":
            if appointment.proposed_at is None:
                raise HTTPException(
                    status_code=409,
                    detail="No rescheduled time is available to accept.",
                )
            appointment.scheduled_at = appointment.proposed_at
            appointment.proposed_at = None
            appointment.status = "CONFIRMED"
            if note is not None:
                appointment.response_note = note
        elif action == "REJECT":
            appointment.proposed_at = None
            appointment.status = "REJECTED"
            if note is not None:
                appointment.response_note = note
        else:
            raise HTTPException(
                status_code=403,
                detail="Only your physiotherapist can propose a new time.",
            )

    appointment.updated_at = now
    db.commit()
    db.refresh(appointment)

    return _serialize(appointment, p_user, physio, pt_user)
