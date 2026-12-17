"""Integration boundaries. No cloud clients are constructed by these services."""

from typing import Protocol

from app.models import WeatherForecast
from app.models.commands import RequestInput


class RequestExtractor(Protocol):
    def extract(self, message: str, language: str) -> RequestInput: ...


class WeatherSource(Protocol):
    def forecasts(self) -> list[WeatherForecast]: ...


class EventPublisher(Protocol):
    def publish(self, event: dict) -> None: ...


class Notifications(Protocol):
    def notify(self, event_id: str, recipient: str, message: str) -> None: ...
