from datetime import datetime
from urllib.parse import urlparse
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


def _strip_empty_to_none(value):
    if isinstance(value, str):
        cleaned = value.strip()
        return cleaned or None
    return value


def _validate_http_url(value: str | None) -> str | None:
    if value is None:
        return None

    if any(ch.isspace() for ch in value):
        raise ValueError("Video URL must not contain spaces")

    parsed = urlparse(value)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise ValueError("Video URL must start with http:// or https://")

    return value


class ExerciseBase(BaseModel):
    name: str = Field(min_length=1, max_length=150)
    target_joint: str = Field(min_length=1, max_length=100)
    min_angle_threshold: float | None = Field(default=None, ge=0)
    max_angle_threshold: float | None = Field(default=None, ge=0)
    instructions: str | None = None
    video_url: str | None = Field(default=None, max_length=500)
    is_active: bool = True

    @field_validator("instructions", "video_url", mode="before")
    @classmethod
    def normalize_optional_text(cls, value):
        return _strip_empty_to_none(value)

    @field_validator("video_url")
    @classmethod
    def validate_video_url(cls, value: str | None) -> str | None:
        return _validate_http_url(value)

    @model_validator(mode="after")
    def validate_angle_range(self):
        if (
            self.min_angle_threshold is not None
            and self.max_angle_threshold is not None
            and self.min_angle_threshold > self.max_angle_threshold
        ):
            raise ValueError("Minimum angle cannot exceed maximum angle")
        return self


class ExerciseCreate(ExerciseBase):
    pass


class ExerciseUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=150)
    target_joint: str | None = Field(default=None, min_length=1, max_length=100)
    min_angle_threshold: float | None = Field(default=None, ge=0)
    max_angle_threshold: float | None = Field(default=None, ge=0)
    instructions: str | None = None
    video_url: str | None = Field(default=None, max_length=500)
    is_active: bool | None = None

    @field_validator("instructions", "video_url", mode="before")
    @classmethod
    def normalize_optional_text(cls, value):
        return _strip_empty_to_none(value)

    @field_validator("video_url")
    @classmethod
    def validate_video_url(cls, value: str | None) -> str | None:
        return _validate_http_url(value)

    @model_validator(mode="after")
    def validate_angle_range(self):
        if (
            self.min_angle_threshold is not None
            and self.max_angle_threshold is not None
            and self.min_angle_threshold > self.max_angle_threshold
        ):
            raise ValueError("Minimum angle cannot exceed maximum angle")
        return self


class ExerciseResponse(ExerciseBase):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    created_at: datetime