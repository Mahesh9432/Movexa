"""add connection requests

Revision ID: f1a2b3c4d5e6
Revises: e5f6a7b8c9d0
"""
from alembic import op
import sqlalchemy as sa

revision = "f1a2b3c4d5e6"
down_revision = "e5f6a7b8c9d0"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "connection_requests",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("patient_id", sa.Uuid(), sa.ForeignKey("patients.id"), nullable=False),
        sa.Column("physiotherapist_id", sa.Uuid(), sa.ForeignKey("physiotherapists.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("patient_id", "physiotherapist_id", name="uq_connection_request"),
    )
    op.create_index("ix_connection_requests_patient_id", "connection_requests", ["patient_id"])


def downgrade():
    op.drop_table("connection_requests")
