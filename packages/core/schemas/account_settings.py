"""Validated settings; infrastructure choices reflect supported server behavior."""

from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, Field, field_validator


class Preferences(BaseModel):
    appearance: Literal["light", "dark", "system"] = "light"
    language: Literal["en", "fr", "ar"] = "en"
    timezone: str = "UTC"
    dateFormat: Literal["medium", "day-first", "iso"] = "medium"
    numberFormat: Literal["en-US", "fr-FR", "de-DE", "ar-MA"] = "en-US"
    project: str = Field("", max_length=36)
    refresh: Literal["5", "15", "30", "60"] = "15"
    logging: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"
    editorTheme: Literal["vscode-light", "vscode-dark", "github"] = "vscode-light"
    fontSize: Literal["12", "13", "14", "15", "16", "18", "20"] = "14"
    timestamps: bool = True
    modelFormat: Literal["mlflow"] = "mlflow"
    modelVersioning: Literal[True] = True
    storage: Literal["minio", "server"] = "minio"
    compute: Literal["cpu"] = "cpu"
    model_config = {"extra": "forbid"}

    @field_validator("timezone")
    @classmethod
    def valid_timezone(cls, value):
        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError) as exc:
            raise ValueError("Select a valid IANA timezone.") from exc
        return value


class General(BaseModel):
    workspaceName: str = Field("MLOpsLite Workspace", min_length=1, max_length=100)
    dataFormat: Literal["parquet", "csv", "json"] = "parquet"
    saveDrafts: bool = True
    checkUpdates: bool = False
    model_config = {"extra": "forbid", "str_strip_whitespace": True}


class Profile(BaseModel):
    jobTitle: str = Field("", max_length=100)
    organization: str = Field("", max_length=150)
    location: str = Field("", max_length=150)
    bio: str = Field("", max_length=300)
    avatar: str = Field("", max_length=2900000)
    model_config = {"extra": "forbid"}

    @field_validator("avatar")
    @classmethod
    def valid_avatar(cls, value):
        if value:
            import base64
            import binascii
            import io

            from PIL import Image

            try:
                header, encoded = value.split(",", 1)
                if header not in (
                    "data:image/png;base64",
                    "data:image/jpeg;base64",
                    "data:image/webp;base64",
                ):
                    raise ValueError("Unsupported image type.")
                content = base64.b64decode(encoded, validate=True)
                if len(content) > 2 * 1024 * 1024:
                    raise ValueError("Profile photos must be smaller than 2 MB.")
                image = Image.open(io.BytesIO(content))
                if image.width * image.height > 16000000 or image.format not in (
                    "PNG",
                    "JPEG",
                    "WEBP",
                ):
                    raise ValueError("Unsupported image dimensions or format.")
                image.verify()
            except (ValueError, binascii.Error, OSError, Image.DecompressionBombError) as exc:
                raise ValueError(
                    "Choose a valid PNG, JPG or WebP image smaller than 2 MB."
                ) from exc
        return value


class Notifications(BaseModel):
    channels: dict[Literal["email", "slack", "webhook"], bool] = Field(
        default_factory=lambda: {"email": False, "slack": False, "webhook": False}
    )
    events: dict[
        Literal["experiments", "deployments", "monitoring", "alerts", "models", "projects"], bool
    ] = Field(
        default_factory=lambda: {
            "experiments": True,
            "deployments": True,
            "monitoring": True,
            "alerts": True,
            "models": False,
            "projects": False,
        }
    )
    frequency: Literal["realtime", "daily", "weekly"] = "realtime"
    model_config = {"extra": "forbid"}


class Reauthenticate(BaseModel):
    password: str = Field(min_length=1, max_length=200)
    otp_code: str | None = Field(None, min_length=6, max_length=40)
    model_config = {"extra": "forbid"}


class ConfirmTotp(BaseModel):
    otp_code: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")


class ConnectionInput(BaseModel):
    config: dict[str, str | int | bool] = Field(default_factory=dict, max_length=12)
    credentials: dict[str, str] | None = Field(None, max_length=5)
    model_config = {"extra": "forbid"}
