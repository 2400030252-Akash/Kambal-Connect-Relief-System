# Deployment files

Start with the [Phase 3 handoff](../docs/PHASE_3_HANDOFF.md), [owner approval and deployment guide](../docs/AWS_DEPLOYMENT.md) and [cost and cleanup plan](../docs/AWS_COST_AND_CLEANUP.md). The package bucket is deployed.

- `AwsDemo.ps1` selects the named profile and defaults to read-only checks.
- `deploy.py` runs the checks and protects creation and deletion with separate explicit operator flags.
- `template.yaml` defines the native CloudFormation application. `artifacts.yaml` defines private package storage.
- `build.py` creates a Linux CPython 3.12 package locally. `estimate.py` computes the pre-credit planning estimate.
- `cloud_smoke.py` is an opt-in, paid test for an approved, fresh cloud demo.

The named account passed the read-only readiness check. No script upgrades the account plan.

Review [IAM permissions and roles](../docs/AWS_IAM_REVIEW.md) first. `review_iam.py` renders private local drafts and optionally requests read-only validation. `budget.py` is a separately approved notification-only budget. The deployment stages are `deploy`, `activate` and `publish` with an administrator check of the real IDs in between. No shutdown is scheduled.
