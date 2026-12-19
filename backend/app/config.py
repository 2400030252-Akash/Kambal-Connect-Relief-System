from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="KAMBAL_",
        env_file=Path(__file__).resolve().parents[2] / ".env",
        extra="ignore",
    )
    environment: Literal["local", "test", "staging", "production"] = "local"
    allowed_origins: list[str] = [
        "http://localhost:5174",
        "http://127.0.0.1:5174",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]
    aws_region: str = "ap-south-1"
    mode: Literal["LOCAL", "AWS"] = "LOCAL"
    table: str = ""
    bus: str = ""
    namespace: str = "demo"
    model_id: str = ""
    audio_bucket: str = ""
    cold_threshold: float = 8
    severe_threshold: float = 5
    forecast_minutes: int = 60
    allow_reset: bool = False
    # Legacy local-only extraction route (/api/requests/extract); disabled by default.
    extraction_mode: Literal["disabled", "mock", "bedrock"] = "disabled"
    bedrock_model_id: str = ""
    database: Path = Path(__file__).resolve().parents[1] / "kambal.sqlite3"


settings = Settings()
