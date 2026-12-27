import uuid

from sqlalchemy import Column, DateTime, ForeignKey, Integer, String, Text, Uuid, func

from app.database.connection import Base


class Appointment(Base):
    """Appointment request and reschedule negotiation between patient and physio."""

    __tablename__ = "appointments"

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    patient_id = Column(
        Uuid(as_uuid=True),
        ForeignKey("patients.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    physiotherapist_id = Column(
        Uuid(as_uuid=True),
        ForeignKey("physiotherapists.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    scheduled_at = Column(DateTime(timezone=True), nullable=False)
    proposed_at = Column(DateTime(timezone=True), nullable=True)
    duration_minutes = Column(Integer, nullable=False, default=30)
    # PENDING_PHYSIO | RESCHEDULE_REQUESTED | CONFIRMED | REJECTED | CANCELLED
    status = Column(String(32), nullable=False, default="PENDING_PHYSIO", index=True)
    reason = Column(Text, nullable=True)
    response_note = Column(Text, nullable=True)
    created_at = Column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )
