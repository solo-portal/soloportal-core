"""update active slot unique index for cancel pending

Revision ID: 5317fd1afa99
Revises: 432b6cc93732
Create Date: 2026-12-13 03:29:08.948638

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '5317fd1afa99'
down_revision: Union[str, Sequence[str], None] = '432b6cc93732'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.drop_index("uq_bookings_active_slot", table_name="bookings")
    op.create_index(
        "uq_bookings_active_slot",
        "bookings",
        ["slot_id"],
        unique=True,
        postgresql_where=sa.text("status != 'CANCELLED'"),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index("uq_bookings_active_slot", table_name="bookings")
    op.create_index(
        "uq_bookings_active_slot",
        "bookings",
        ["slot_id"],
        unique=True,
        postgresql_where=sa.text("status = 'CONFIRMED'"),
    )
