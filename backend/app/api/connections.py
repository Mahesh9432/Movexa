from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, EmailStr
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.dependencies import require_role, require_verified_physiotherapist
from app.database.connection import get_db
from app.models.connection_request import ConnectionRequest
from app.models.patient import Patient
from app.models.patient_therapist_assignment import PatientTherapistAssignment
from app.models.physiotherapist import Physiotherapist
from app.models.user import User

router = APIRouter(prefix="/api", tags=["Connections"])


class Invite(BaseModel):
    email: EmailStr


class Answer(BaseModel):
    action: Literal["ACCEPT", "DECLINE"]


@router.post("/connection-requests", status_code=202)
def send_request(
    data: Invite,
    user: User = Depends(require_verified_physiotherapist),
    db: Session = Depends(get_db),
):
    physio = db.query(Physiotherapist).filter_by(user_id=user.id).one()
    patient = (
        db.query(Patient)
        .join(User, Patient.user_id == User.id)
        .filter(User.email == data.email.lower(), User.is_active.is_(True))
        .first()
    )
    if patient is not None:
        try:
            db.add(ConnectionRequest(patient_id=patient.id, physiotherapist_id=physio.id))
            db.commit()
        except IntegrityError:
            db.rollback()  # Already pending.
    # Same reply either way, so this cannot be used to discover accounts.
    return {"message": "If a patient account uses this email, they will see your request."}


@router.get("/patients/me/connection-requests")
def list_requests(
    user: User = Depends(require_role("PATIENT")),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(ConnectionRequest, Physiotherapist, User)
        .join(Patient, ConnectionRequest.patient_id == Patient.id)
        .join(Physiotherapist, ConnectionRequest.physiotherapist_id == Physiotherapist.id)
        .join(User, Physiotherapist.user_id == User.id)
        .filter(
            Patient.user_id == user.id,
            Physiotherapist.verification_status == "VERIFIED",
            User.is_active.is_(True),
        )
        .all()
    )
    return [
        {
            "id": request.id,
            "full_name": physio_user.full_name,
            "qualification": physio.qualification,
            "clinic_name": physio.clinic_name,
        }
        for request, physio, physio_user in rows
    ]


@router.post("/patients/me/connection-requests/{request_id}")
def answer_request(
    request_id: UUID,
    data: Answer,
    user: User = Depends(require_role("PATIENT")),
    db: Session = Depends(get_db),
):
    patient = db.query(Patient).filter_by(user_id=user.id).first()
    request = db.query(ConnectionRequest).filter_by(id=request_id).first()
    if patient is None or request is None or request.patient_id != patient.id:
        raise HTTPException(404, "Request not found")

    if data.action == "ACCEPT":
        physio = db.query(Physiotherapist).filter_by(id=request.physiotherapist_id).first()
        if physio is None or physio.verification_status != "VERIFIED":
            raise HTTPException(409, "This physiotherapist is not available")
        if db.query(PatientTherapistAssignment).filter_by(patient_id=patient.id, status="ACTIVE").first():
            raise HTTPException(409, "You already have an assigned physiotherapist")
        db.add(PatientTherapistAssignment(
            patient_id=patient.id, physiotherapist_id=physio.id, status="ACTIVE"
        ))

    db.delete(request)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Unable to answer this request")
    return {"status": data.action}
