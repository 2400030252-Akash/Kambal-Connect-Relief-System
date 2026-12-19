"""Render account-local IAM drafts. Optional Access Analyzer checks never attach policies."""

import argparse
import json
import os
import re
from pathlib import Path

import boto3
from botocore.exceptions import BotoCoreError, ClientError

HERE = Path(__file__).resolve().parent
DEST = HERE.parent / "cloud-output" / "iam"
WARNING = "Policy was NOT validated — manual review required before attachment"


def render(path, account, app_id=None, api_id=None):
    if not re.fullmatch(r"[0-9]{12}", account):
        raise ValueError("Invalid account.")
    doc = path.read_text(encoding="utf-8").replace("<ACCOUNT_ID>", account)
    if "<APP_ID>" in doc:
        if not app_id:
            return None
        if not re.fullmatch("[a-z0-9]{1,20}", app_id):
            raise ValueError("Invalid Amplify app ID.")
        doc = doc.replace("<APP_ID>", app_id)
    if "<API_ID>" in doc:
        if not api_id:
            return None
        if not re.fullmatch("[a-z0-9]{1,20}", api_id):
            raise ValueError("Invalid API ID.")
        doc = doc.replace("<API_ID>", api_id)
    return json.loads(doc)


def validate(analyzer, name, doc):
    options = {"policyType": "IDENTITY_POLICY"}
    if name.endswith("-trust"):
        options = {
            "policyType": "RESOURCE_POLICY",
            "validatePolicyResourceType": "AWS::IAM::AssumeRolePolicyDocument",
        }
    issues = set()
    try:
        while True:
            page = analyzer.validate_policy(policyDocument=json.dumps(doc), **options)
            issues.update((item["findingType"], item["issueCode"]) for item in page["findings"])
            if not page.get("nextToken"):
                break
            options["nextToken"] = page["nextToken"]
    except ClientError as e:
        print(name, e.response["Error"]["Code"], WARNING)
        return False
    except BotoCoreError:
        print(name, WARNING)
        return False
    print(name, sorted(issues) if issues else "No findings")
    return not issues


def main():
    args = argparse.ArgumentParser()
    args.add_argument("--validate", action="store_true")
    args.add_argument(
        "--published-stack",
        action="store_true",
        help="Read the real Amplify ID from the provisioned stack.",
    )
    options = args.parse_args()
    profile = os.environ.get("AWS_PROFILE")
    if not profile or profile == "default":
        raise SystemExit("Use the authorized named profile.")
    session = boto3.Session(profile_name=profile, region_name="ap-south-1")
    caller = session.client("sts").get_caller_identity()
    if caller["Arn"].endswith(":root"):
        raise SystemExit("Root is unsupported.")
    app_id = api_id = None
    if options.published_stack:
        from deploy import describe, outputs, stack

        row = describe(session.client("cloudformation"), stack)
        if not row or not (api_id := outputs(row).get("ApiId")):
            raise SystemExit("No tagged gateway output.")
        app_id = outputs(row).get("AmplifyId")
    DEST.mkdir(exist_ok=True, parents=True)
    analyzer = session.client("accessanalyzer") if options.validate else None
    passed = True
    for path in sorted((HERE / "iam").glob("*.json")):
        doc = render(path, caller["Account"], app_id, api_id)
        if doc:
            (DEST / path.name).write_text(json.dumps(doc, indent=2) + "\n", encoding="utf-8")
        else:
            print("Scoped policy withheld pending real stack IDs. Syntax checks use example IDs.")
        if analyzer:
            passed = (
                validate(
                    analyzer,
                    path.stem,
                    doc or render(path, caller["Account"], "dexampleonly", "abc123defg"),
                )
                and passed
            )
    print("Local drafts in cloud-output/iam. Nothing attached.")
    return 0 if passed else 1


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (ClientError, BotoCoreError) as e:
        raise SystemExit("Account or stack lookup unavailable: " + type(e).__name__) from None
