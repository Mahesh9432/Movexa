from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field


AppointmentStatus = Literal[
    "PENDING_PHYSIO",
    "RESCHEDULE_REQUESTED",
    "CONFIRMED",
    "REJECTED",
    "CANCELLED",
]

AppointmentAction = Literal["ACCEPT", "REJECT", "RESCHEDULE", "CANCEL"]


class AppointmentCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    scheduled_at: AwareDatetime
    duration_minutes: int = Field(default=30, ge=15, le=180)
    reason: str | None = Field(default=None, max_length=500)


class AppointmentRespond(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action: AppointmentAction
    proposed_at: AwareDatetime | None = None
    note: str | None = Field(default=None, max_length=500)


class AppointmentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    patient_id: UUID
    physiotherapist_id: UUID
    patient_name: str
    patient_email: str | None = None
    physiotherapist_name: str
    clinic_name: str | None = None
    scheduled_at: datetime
    proposed_at: datetime | None = None
    duration_minutes: int
    status: AppointmentStatus
    reason: str | None = None
    response_note: str | None = None
    created_at: datetime
    updated_at: datetime
