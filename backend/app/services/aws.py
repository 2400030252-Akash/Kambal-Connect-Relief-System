import os
from functools import lru_cache
from typing import Literal, Protocol

from boto3.session import Session
from botocore.client import BaseClient
from botocore.config import Config

from app.config import settings

ServiceName = Literal["bedrock-runtime", "dynamodb", "events", "lambda", "s3", "transcribe"]


class ClientFactory(Protocol):
    def client(self, service: ServiceName) -> BaseClient: ...


class BotoClients:
    """Workstations use the existing named profile. Lambda uses its execution role."""

    def __init__(self, session: Session) -> None:
        self.session = session

    def client(self, service: ServiceName) -> BaseClient:
        return self.session.client(
            service,
            region_name=settings.aws_region,
            config=Config(
                connect_timeout=3,
                read_timeout=10,
                retries={
                    "total_max_attempts": 1 if service == "bedrock-runtime" else 2,
                    "mode": "standard",
                },
            ),
        )


@lru_cache
def session():
    if os.environ.get("AWS_LAMBDA_FUNCTION_NAME"):
        return Session(region_name=settings.aws_region)
    profile = os.environ.get("AWS_PROFILE")
    if not profile:
        import botocore.session

        names = [n for n in botocore.session.get_session().available_profiles if n != "default"]
        if len(names) != 1:
            raise RuntimeError("Select the authorized named AWS_PROFILE.")
        profile = names[0]
    if profile == "default":
        raise RuntimeError("A named AWS profile is required.")
    base = Session(profile_name=profile, region_name=settings.aws_region)
    creds = base.get_credentials()
    if not creds:
        raise RuntimeError("Named profile credentials unavailable.")
    sts = base.client("sts")
    if sts.get_caller_identity()["Arn"].endswith(":root"):
        raise RuntimeError("Root credentials are not supported.")
    if creds.get_frozen_credentials().token:
        return base
    # Ephemeral STS session, never saved to disk. No IAM access key creation.
    from botocore.credentials import RefreshableCredentials

    def temporary():
        t = sts.get_session_token(DurationSeconds=3600)["Credentials"]
        return {
            "access_key": t["AccessKeyId"],
            "secret_key": t["SecretAccessKey"],
            "token": t["SessionToken"],
            "expiry_time": t["Expiration"].isoformat(),
        }

    isolated = Session(profile_name=profile, region_name=settings.aws_region)
    isolated._session._credentials = RefreshableCredentials.create_from_metadata(
        metadata=temporary(), refresh_using=temporary, method="sts-session"
    )
    return isolated


@lru_cache
def client(service: ServiceName):
    return BotoClients(session()).client(service)
