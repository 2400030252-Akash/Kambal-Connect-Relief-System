# AWS deployment runbook

**Read-only checks passed.** Owner approval covers the seven-day Mumbai demo, three dedicated roles, paid tests and notification-only budget. Application and hosting acceptance remain pending. See [administrator actions](AWS_IAM_REVIEW.md) and [cleanup](AWS_COST_AND_CLEANUP.md).

## What was checked

The existing named profile was discovered with `aws configure list-profiles`. The default profile was excluded. AWS CLI 2.44.5, the configured region and `aws sts get-caller-identity` confirmed Mumbai and a non-root IAM user. The profile supplied no session token or expiry. The Boto3 workstation factory can obtain temporary STS sessions in memory and refresh them without changing saved credentials. It rejects the root principal. A read-only STS session succeeded. No new IAM access keys or IAM users were created. CLI output containing identity and credential material must stay private. Never put credentials into Vite configuration.

| Probe | Observed outcome |
| --- | --- |
| Identity, list Lambda functions, DynamoDB tables, HTTP APIs, Cognito pools, Amplify apps, CloudWatch log groups | Read calls succeeded. Resource creation and invocation remain unverified. |
| Bedrock model catalog and model detail | `google.gemma-3-12b-it` listed on demand in `ap-south-1`. The runtime returned HTTP 429. |
| Model availability and IAM checks | Model authorized with regional, entitlement and agreement availability. IAM policy simulation and Access Analyzer checks succeeded. Applied model quotas remain unconfirmed. |
| CloudFormation and events | Both project-specific stack reads and event history lookup are permitted. The artifacts stack reached CREATE_COMPLETE and the private Lambda ZIP was uploaded. Direct bus descriptions and S3 account settings are outside the required checks. |
| Project rule lookup | EventBridge rule discovery worked. The project bus and recovery rule do not exist yet. |
| Lambda account settings and DynamoDB limits | Access denied despite list access. |
| Free Tier and credits | AWS confirmed the active Free Plan through June 19, 2027 with USD 100 remaining at preflight. Check [service eligibility and dates](AWS_COST_AND_CLEANUP.md). |
| Transcribe | `SubscriptionRequiredException`. Voice remains disabled. |

**Regional decision.** Keep inference in Mumbai. The Amazon Nova profiles returned by discovery were cross-region. The selected [Gemma 3 12B model card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-google-gemma-3-12b-it.html) lists Mumbai and Converse. There is no evidence that changing regions would resolve the account restrictions. If a future owner requests another region, compare price, latency, data location and allowed model resources before changing the template. No cross-region inference was enabled. Billing uses its own US East control endpoint.

## Local checks

Run these from `kambal-connect` after installing the [local dependencies](../README.md). The PowerShell wrapper selects the sole named profile for its child process and restores the previous environment afterward. If multiple named profiles exist, stop and explicitly resolve which account is authorized. The CLI wrapper and Boto3 deployment script never edit the credentials file.

~~~powershell
.\backend\.venv\Scripts\python.exe infrastructure\estimate.py
.\infrastructure\AwsDemo.ps1 -Action check -Hosting
.\backend\.venv\Scripts\python.exe infrastructure\build.py
~~~

The package builder downloads manylinux x86_64 wheels compatible with the Python 3.12 Amazon Linux 2023 runtime. It includes the existing CP-SAT solver, Mangum, FastAPI and synthetic seed. It excludes Windows binaries and the local virtual environment. Boto3 comes from the Lambda runtime. For repeat local checks with the same wheels, use `--cached`. The resulting `.lambda-build/kambal.zip` is excluded from Git. Native library loading is pending a genuine Lambda invocation.

Use `cfn-lint -t infrastructure/template.yaml infrastructure/artifacts.yaml -r ap-south-1` for offline schema checks. The local tests used a separate linter environment under `.lambda-build/lint`. The deployment uses native AWS::Lambda::Function resources after the initial SAM transform failed for lack of cloudformation:CreateChangeSet. It requires no transform permission. For a retry with the same uploaded package, use -ReusePackage to compare the local ZIP with S3, then deploy without repeating the upload. A failed initial create preserves completed resources for a controlled retry. Check both stacks for running resources even after a failed operation. Neither Docker nor a SAM CLI installation is needed for this packaging path.

## Owner and administrator review

1. Follow [the administrator runbook](AWS_IAM_REVIEW.md). Start with three read permissions, then repeat the named-profile checks. Review Access Analyzer findings and effective IAM access as administrator. Confirm plan end, service eligibility, quotas, model agreement and credits separately. Never upgrade the plan.
2. Review the [application stack](../infrastructure/template.yaml), [artifact stack](../infrastructure/artifacts.yaml) and [seven-day estimate of USD 43.63](AWS_COST_AND_CLEANUP.md). Obtain explicit account-owner approval for the resources, demonstration dates, hosting and paid verification. Obtain separate approval for the optional budget and its recipient.
3. With approval, have the administrator create the three reviewed service roles and grant only missing permissions for the current stage. Do not provision on a failed readiness check. An operator flag records confirmation and cannot substitute for approval.

## Approved deployment sequence

~~~powershell
.\infrastructure\AwsDemo.ps1 -Action check -Hosting
.\infrastructure\AwsDemo.ps1 -Action deploy -Hosting -AccountOwnerApproved -PermissionsAndCreditsVerified
.\infrastructure\AwsDemo.ps1 -Action review-stack
~~~

The first deployment creates or updates two tagged stacks. A private encrypted bucket contains a unique package ZIP with 30-day expiry. The base application has two Lambdas, one on-demand table, EventBridge cancellation and scheduled recovery, seven-day logs, Cognito, an HTTP API and a static Amplify app with a main branch. An initial deployment leaves API routes disabled and the frontend unpublished until the administrator can review actual resource IDs. Updates preserve the existing routes. Voice and reset stay disabled.

The administrator must review the two newly rendered ID-specific policies. Apply the gateway policy only to the CloudFormation role and the publish policy only to the named user. The review command can fail after writing drafts if validation is denied. Require separate administrator validation in that case. Check all existing project resources and permissions before rerunning any failed stack operation.

~~~powershell
.\infrastructure\AwsDemo.ps1 -Action activate -Hosting -AccountOwnerApproved -PermissionsAndCreditsVerified
# Verify authenticated API behavior before publishing.
.\infrastructure\AwsDemo.ps1 -Action publish -Hosting -AccountOwnerApproved -PermissionsAndCreditsVerified
~~~

The publish step uses the existing base stack parameters, enables JWT routes and throttles, builds the frontend for this API, uploads the static site and waits for Amplify success. Only the verified site and API outputs should be shared. Cognito enrollment is required before authenticated acceptance. Static files, the API, application logic, event processing and state then run entirely on AWS independent of the workstation. Verify from a second device. Remove temporary operator write access after verification.

The script conditionally seeds the original scenario. For an existing empty stack the equivalent separate seed command is below. Preserve existing records. Use the actual table and bus stack outputs in the shell environment.

~~~powershell
$env:KAMBAL_MODE='AWS'
$env:KAMBAL_TABLE='<Table output>'
$env:KAMBAL_BUS='<BusName output>'
Push-Location backend
.\.venv\Scripts\python.exe -m app.db seed --approved-cloud-seed
Pop-Location
$env:KAMBAL_MODE='LOCAL'
~~~

## Identity, hosting and cloud verification

Cognito has self-registration disabled. The account owner controls enrollment of a synthetic demonstration coordinator in the `coordinator` group. This is a Cognito application user, separate from the IAM deployment identity. The script does not create users, assign credentials or send invitations. Use an approved private enrollment process. No identity provider tokens belong in source control.

The SPA uses authorization code with PKCE. API Gateway validates the JWT. Mangum passes its verified context to FastAPI, which checks access-token use and coordinator group membership. All cloud routes require authentication. The local demo header cannot authorize cloud calls. Cloud reset is disabled unless deliberately enabled by the stack parameter and still requires coordinator authorization plus explicit confirmation. CORS allows the localhost callback and, when approved, the generated Amplify origin. Manual Amplify ZIP deployment publishes only `frontend/dist` with HTTPS and a SPA fallback. No public repository is needed.

For optional local diagnostics only, use the cloud-configured build on the registered localhost callback. This does not satisfy the seven-day hosting requirement. The following values are public configuration only.

~~~powershell
Set-Location frontend
$env:VITE_API_BASE_URL='<ApiUrl output>'
$env:VITE_AUTH_DOMAIN='<AuthDomain output>'
$env:VITE_CLIENT_ID='<ClientId output>'
npm run dev
~~~

Open `http://localhost:5174/` for Cognito. The API origin excludes `/api`. Remove these variables in the next local-only shell or start a fresh terminal.

The [cloud acceptance script](../infrastructure/cloud_smoke.py) is deliberately separate from pytest. Only after approval, against a fresh dedicated deployment, the authorized operator can run `.\backend\.venv\Scripts\python.exe infrastructure\cloud_smoke.py --approved-demo-test`. It reads the endpoint from the tagged stack and takes a short-lived application access token through a hidden prompt. It first checks a public HTTPS page, matching hosted JavaScript settings and an unauthenticated HTTP 401. It checks all three languages and asks for confirmation of the Telugu form before modifying the disposable demo. It confirms the plan, submits competing claims, waits for the persisted cancellation event and reassignment, completes a delivery and re-reads metrics. Review EventBridge and Lambda logs for the correlation ID and reload the browser. This script has not run against AWS.

Use [the cleanup runbook](AWS_COST_AND_CLEANUP.md) after the demonstration. The free plan must remain unchanged.
