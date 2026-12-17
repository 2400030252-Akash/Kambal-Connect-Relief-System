from typing import Literal, Protocol

from boto3.session import Session
from botocore.client import BaseClient

from app.config import settings

ServiceName = Literal["bedrock-runtime", "dynamodb", "events", "lambda", "s3", "transcribe"]


class ClientFactory(Protocol):
    def client(self, service: ServiceName) -> BaseClient: ...


class BotoClients:
    """Lazy factory for future injection. Phase 1 never constructs a session."""

    def __init__(self, session: Session) -> None:
        self.session = session

    def client(self, service: ServiceName) -> BaseClient:
        return self.session.client(service, region_name=settings.aws_region)
