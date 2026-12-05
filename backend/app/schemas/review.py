from datetime import datetime
from pydantic import BaseModel, ConfigDict, Field


class ReviewCreate(BaseModel):
    rating: int = Field(..., ge=1, le=5)
    comment: str | None = Field(default=None, max_length=1000)


class ReviewRead(BaseModel):
    id: int
    booking_id: int
    host_id: int
    client_id: int
    client_name: str
    rating: int
    comment: str | None = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class ReviewSummaryResponse(BaseModel):
    average_rating: float
    total_reviews: int
    items: list[ReviewRead]
