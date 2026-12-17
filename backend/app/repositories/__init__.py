from typing import Protocol, TypeVar

from app.models import Entity

T = TypeVar("T", bound=Entity)


class Repository(Protocol[T]):
    """Storage-independent operations. Claims will require a separate transaction."""

    async def get(self, record_id: str) -> T | None: ...

    async def list_all(self) -> list[T]: ...

    async def save(self, record: T) -> None: ...
