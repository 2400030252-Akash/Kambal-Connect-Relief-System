from fastapi import APIRouter

from app.config import settings

router = APIRouter()


@router.get("/health")
def health() -> dict[str, str]:
    """Liveness of this process only. No external dependencies are checked."""
    return {
        "status": "ok",
        "service": "kambal-connect",
        "environment": settings.environment,
        "scope": "process",
    }
