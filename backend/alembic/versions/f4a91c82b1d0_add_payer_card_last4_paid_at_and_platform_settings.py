"""add payer_card_last4, paid_at to bookings and platform_settings table

Revision ID: f4a91c82b1d0
Revises: 7c5667f3843c
Create Date: 2026-12-30 23:25:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "f4a91c82b1d0"
down_revision: Union[str, Sequence[str], None] = "7c5667f3843c"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """افزودن ۴ رقم آخر کارت مبدا و زمان پرداخت به رزروها + جدول تنظیمات حساب واسط."""
    op.add_column(
        "bookings",
        sa.Column("payer_card_last4", sa.String(length=4), nullable=True),
    )
    op.add_column(
        "bookings",
        sa.Column("paid_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_table(
        "platform_settings",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column(
            "escrow_card_number",
            sa.String(length=25),
            server_default="6037-6976-4456-7411",
            nullable=False,
        ),
        sa.Column(
            "escrow_card_holder",
            sa.String(length=150),
            server_default="حساب واسط پلتفرم سولوپورتال",
            nullable=False,
        ),
        sa.Column(
            "commission_percent",
            sa.Integer(),
            server_default="5",
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.execute(
        sa.text(
            "INSERT INTO platform_settings (id, escrow_card_number, escrow_card_holder, commission_percent) "
            "VALUES (1, '6037-6976-4456-7411', 'حساب واسط پلتفرم سولوپورتال', 5) "
            "ON CONFLICT (id) DO NOTHING"
        )
    )


def downgrade() -> None:
    op.drop_table("platform_settings")
    op.drop_column("bookings", "paid_at")
    op.drop_column("bookings", "payer_card_last4")
