import uuid

from sqlalchemy import Column, DateTime, ForeignKey, UniqueConstraint, Uuid, func

from app.database.connection import Base


class ConnectionRequest(Base):
    """A pending invitation. The row is deleted once the patient answers."""

    __tablename__ = "connection_requests"
    __table_args__ = (
        UniqueConstraint("patient_id", "physiotherapist_id", name="uq_connection_request"),
    )

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    patient_id = Column(Uuid(as_uuid=True), ForeignKey("patients.id"), nullable=False, index=True)
    physiotherapist_id = Column(Uuid(as_uuid=True), ForeignKey("physiotherapists.id"), nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
