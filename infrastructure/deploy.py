"""Guarded CloudFormation deployment. Check is read-only. No account-plan or IAM-user operations."""

import argparse
import io
import os
import subprocess
import sys
import time
import zipfile
from datetime import UTC, datetime, timedelta
from decimal import Decimal, InvalidOperation
from pathlib import Path
from uuid import uuid4

import httpx
from botocore.exceptions import BotoCoreError, ClientError

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / "backend"))
from app.config import settings
from app.repositories.dynamo import DynamoStore
from app.services.aws import session
from app.services.reporting import snapshot
from estimate import BUFFER, DAYS, WEEK

tags = {"Project": "KambalConnect", "Environment": "Hackathon", "ManagedBy": "InfrastructureAsCode"}
stack = "kambal-connect-hackathon"
artifacts = stack + "-artifacts"
region = "ap-south-1"
model = "google.gemma-3-12b-it"


def describe(cf, name):
    try:
        row = cf.describe_stacks(StackName=name)["Stacks"][0]
    except ClientError as e:
        if (
            e.response["Error"]["Code"] == "ValidationError"
            and "does not exist" in e.response["Error"]["Message"]
        ):
            return None
        raise
    if not tags.items() <= {t["Key"]: t["Value"] for t in row["Tags"]}.items():
        raise SystemExit("Unrelated stack. Stopping.")
    return row


def outputs(row):
    return {i["OutputKey"]: i["OutputValue"] for i in row["Outputs"]}


def apply(cf, name, template, params, role):
    present = describe(cf, name)
    options = {
        "StackName": name,
        "RoleARN": role,
        "TemplateBody": (root / "infrastructure" / template).read_text(encoding="utf-8"),
        "Parameters": [{"ParameterKey": k, "ParameterValue": v} for k, v in params.items()],
        "Tags": [{"Key": k, "Value": v} for k, v in tags.items()],
    }
    if params.get("VoiceEnabled") == "true":
        options["Capabilities"] = ["CAPABILITY_IAM"]
    if name == stack and (
        not present or present["StackStatus"] in ("CREATE_FAILED", "UPDATE_FAILED")
    ):
        # Preserve successful resources on initial provisioning failures for scoped retries.
        options["DisableRollback"] = True
    if present:
        try:
            cf.update_stack(**options)
        except ClientError as e:
            if "No updates are to be performed" in e.response["Error"]["Message"]:
                return outputs(present)
            raise
    else:
        cf.create_stack(**options)
    cf.get_waiter("stack_update_complete" if present else "stack_create_complete").wait(
        StackName=name, WaiterConfig={"Delay": 10, "MaxAttempts": 180}
    )
    return outputs(describe(cf, name))


def check_plan(data, now):
    remaining = data["accountPlanRemainingCredits"]
    if data["accountPlanType"] != "FREE" or data["accountPlanStatus"] != "ACTIVE":
        raise ValueError("Active Free Plan required")
    amount = Decimal(str(remaining["amount"]))
    if remaining["unit"] != "USD" or not amount.is_finite() or amount < WEEK + BUFFER:
        raise ValueError("Insufficient credits for estimate plus reserve")
    if data["accountPlanExpirationDate"] <= now + timedelta(days=DAYS):
        raise ValueError("Plan duration too short")
    print("Free Plan end", data["accountPlanExpirationDate"].date(), "USD remaining", amount)


def preflight(s, cf, hosting):
    passed = True

    def probe(label, call):
        nonlocal passed
        try:
            result = call()
            print(label, "OK")
            return result
        except ClientError as e:
            passed = False
            print(label, e.response["Error"]["Code"])
        except (BotoCoreError, ValueError, KeyError, TypeError, InvalidOperation) as e:
            passed = False
            print(label, type(e).__name__)

    def model_access():
        b = s.client("bedrock")
        detail = b.get_foundation_model(modelIdentifier=model)["modelDetails"]
        if "ON_DEMAND" not in detail["inferenceTypesSupported"]:
            raise ValueError
        info = b.get_foundation_model_availability(modelId=model)
        if (
            info["authorizationStatus"] != "AUTHORIZED"
            or info["regionAvailability"] != "AVAILABLE"
            or info["entitlementAvailability"] != "AVAILABLE"
            or info["agreementAvailability"]["status"] != "AVAILABLE"
        ):
            raise ValueError

    def balance():
        data = s.client("freetier", region_name="us-east-1").get_account_plan_state()
        check_plan(data, datetime.now(UTC))

    def bus():
        events = s.client("events")
        events.list_rules(NamePrefix=stack, Limit=1)
        try:
            events.list_rules(EventBusName=stack + "-operations", NamePrefix=stack, Limit=1)
        except ClientError as e:
            if e.response["Error"]["Code"] != "ResourceNotFoundException" or current_stack:
                raise
            print("Project bus absent before stack creation.")

    probe("Free Plan", balance)
    probe("Artifact stack", lambda: describe(cf, artifacts))
    current_stack = probe("CloudFormation", lambda: describe(cf, stack))
    probe("Bedrock", model_access)
    probe("DynamoDB", lambda: s.client("dynamodb").list_tables(Limit=1))
    probe("Lambda", lambda: s.client("lambda").list_functions(MaxItems=1))
    probe("EventBridge rule discovery", bus)
    probe("HTTP API", lambda: s.client("apigatewayv2").get_apis(MaxResults="1"))
    probe("Cognito", lambda: s.client("cognito-idp").list_user_pools(MaxResults=1))
    if hosting:
        probe("Amplify", lambda: s.client("amplify").list_apps(maxResults=1))
    print(
        "Readiness checks do not establish write permissions, model inference or credit eligibility."
    )
    return passed


def build_ui(s, out, host):
    env = {
        **os.environ,
        "VITE_API_BASE_URL": out["ApiUrl"],
        "VITE_AUTH_DOMAIN": out["AuthDomain"],
        "VITE_CLIENT_ID": out["ClientId"],
    }
    folder = root / "frontend"
    subprocess.run(
        ["npm.cmd" if os.name == "nt" else "npm", "run", "build"], env=env, cwd=folder, check=True
    )
    if not host:
        return
    archive = io.BytesIO()
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as z:
        for f in (folder / "dist").rglob("*"):
            if f.is_file():
                z.write(f, f.relative_to(folder / "dist").as_posix())
    amplify = s.client("amplify")
    branch = {"appId": out["AmplifyId"], "branchName": "main"}
    job = amplify.create_deployment(**branch)
    response = httpx.put(job["zipUploadUrl"], content=archive.getvalue(), timeout=60)
    if response.is_error:
        raise SystemExit("Frontend upload failed")
    opts = {**branch, "jobId": job["jobId"]}
    amplify.start_deployment(**opts)
    for _ in range(90):
        status = amplify.get_job(**opts)["job"]["summary"]["status"]
        if status == "SUCCEED":
            print("Hosted UI", out["SiteUrl"])
            return
        if status in ("FAILED", "CANCELLED"):
            break
        time.sleep(5)
    raise SystemExit("Check Amplify deployment status.")


def cleanup(s, cf):
    for name in (stack, artifacts):
        row = describe(cf, name)
        if not row:
            continue
        out = outputs(row) if "Outputs" in row else {}
        if out.get("AudioBucket"):
            raise SystemExit("Handle approved audio and jobs separately before stack removal.")
        if name == artifacts and "Bucket" in out:
            storage = s.client("s3")
            for page in storage.get_paginator("list_objects_v2").paginate(
                Bucket=out["Bucket"], Prefix="packages/"
            ):
                for entry in page.get("Contents", []):
                    if entry["Key"].endswith(".zip"):
                        storage.delete_object(Bucket=out["Bucket"], Key=entry["Key"])
        cf.delete_stack(StackName=name)
        cf.get_waiter("stack_delete_complete").wait(StackName=name)
        print("Removed", name)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "action",
        choices=["check", "deploy", "activate", "publish", "cleanup", "alerts"],
        nargs="?",
        default="check",
    )
    parser.add_argument("--hosting", action="store_true")
    parser.add_argument("--cached", action="store_true", help="Reuse the checked Linux wheels.")
    parser.add_argument("--approved", action="store_true")
    parser.add_argument("--reuse-package", action="store_true")
    parser.add_argument("--permissions-and-credits-verified", action="store_true")
    args = parser.parse_args()
    if settings.aws_region != region:
        raise SystemExit("This plan only permits Mumbai.")
    if args.action != "check" and not args.approved:
        raise SystemExit("Explicit account-owner approval required.")
    s = session()
    cf = s.client("cloudformation")
    if args.action == "cleanup":
        cleanup(s, cf)
        return
    if args.action == "alerts":
        from budget import create

        create(s, stack)
        return
    ready = preflight(s, cf, args.hosting)
    if args.action == "check":
        return 0 if ready else 1
    if not ready or not args.permissions_and_credits_verified:
        raise SystemExit("Preflight or owner confirmation missing. No deployment started.")
    existing = describe(cf, stack)
    if (
        existing
        and "Outputs" in existing
        and outputs(existing).get("AmplifyId")
        and not args.hosting
    ):
        raise SystemExit("Refusing to remove existing hosting on update.")
    account = s.client("sts").get_caller_identity()["Account"]
    role = f"arn:aws:iam::{account}:role/{stack}-CloudFormation"
    if args.action in ("activate", "publish"):
        if not existing or existing.get("RoleARN") != role:
            raise SystemExit("Expected dedicated application stack and execution role.")
        params = {i["ParameterKey"]: i["ParameterValue"] for i in existing["Parameters"]}
        if (
            params["VoiceEnabled"] != "false"
            or params["ResetEnabled"] != "false"
            or params["ModelId"] != model
            or params["HostingEnabled"] != str(args.hosting).lower()
        ):
            raise SystemExit("Unexpected deployment parameters.")
        params["EnableRoutes"] = "true"
        out = apply(cf, stack, "template.yaml", params, role)
        if args.action == "publish":
            build_ui(s, out, args.hosting)
        print("API", out["ApiUrl"])
        return
    if not args.reuse_package:
        build = [sys.executable, str(root / "infrastructure/build.py")]
        if args.cached:
            build.append("--cached")
        subprocess.run(build, check=True)
    if args.reuse_package:
        storage_stack = describe(cf, artifacts)
        if (
            not storage_stack
            or storage_stack.get("RoleARN") != role
            or storage_stack["StackStatus"] not in ("CREATE_COMPLETE", "UPDATE_COMPLETE")
        ):
            raise SystemExit("Expected the completed project artifact stack.")
        bucket = outputs(storage_stack)["Bucket"]
    else:
        bucket = apply(cf, artifacts, "artifacts.yaml", {}, role)["Bucket"]
    storage = s.client("s3")
    key = "packages/" + uuid4().hex + ".zip"
    with (root / ".lambda-build/kambal.zip").open("rb") as package:
        if args.reuse_package:
            import hashlib
            import re

            files = storage.list_objects_v2(
                Bucket=bucket, Prefix="packages/", ExpectedBucketOwner=account
            )
            candidates = [
                entry
                for entry in files.get("Contents", [])
                if re.fullmatch(r"packages/[0-9a-f]{32}\.zip", entry["Key"])
                and entry["Size"] == os.fstat(package.fileno()).st_size
            ]
            if len(candidates) != 1 or files["IsTruncated"]:
                raise SystemExit("No unique previously uploaded package of the correct size.")
            key = candidates[0]["Key"]
            remote = storage.get_object(Bucket=bucket, Key=key, ExpectedBucketOwner=account)
            with remote["Body"] as stream:
                if (
                    hashlib.file_digest(stream, "sha256").digest()
                    != hashlib.file_digest(package, "sha256").digest()
                ):
                    raise SystemExit("The uploaded and local packages differ.")
            print("Verified and reused existing package.")
        else:
            storage.put_object(
                Bucket=bucket,
                Key=key,
                Body=package,
                ServerSideEncryption="AES256",
                ExpectedBucketOwner=account,
            )
    out = apply(
        cf,
        stack,
        "template.yaml",
        {
            "ArtifactBucket": bucket,
            "ArtifactKey": key,
            "ModelId": model,
            "HostingEnabled": str(args.hosting).lower(),
            "VoiceEnabled": "false",
            "ResetEnabled": "false",
            "EnableRoutes": next(
                (
                    v["ParameterValue"]
                    for v in (existing or {}).get("Parameters", [])
                    if v["ParameterKey"] == "EnableRoutes"
                ),
                "false",
            ),
        },
        role,
    )
    db = DynamoStore(s.client("dynamodb"), out["Table"])
    db.init(populate=True)
    state = snapshot(db.read())
    metrics = state["metrics"]
    print(
        "Shelters, depots, volunteers, demand, free, gap",
        len(state["shelters"]),
        len(state["warehouses"]),
        len(state["volunteers"]),
        metrics["demand"],
        metrics["available"],
        metrics["gap"],
    )
    print("Base stack complete. Review the ID-scoped policies before the publish step.")


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except ClientError as e:
        raise SystemExit(
            "AWS rejected operation · " + e.operation_name + " · " + e.response["Error"]["Code"]
        ) from None
    except (BotoCoreError, httpx.HTTPError) as e:
        raise SystemExit("Deployment connection or stack error · " + type(e).__name__) from None
