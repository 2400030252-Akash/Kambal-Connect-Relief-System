# Administrator review for Kambal Connect

The owner approved a seven-day Mumbai deployment, scoped roles, paid tests and notification-only alerts. The administrator enabled the initial reads and the temporary verification policy. The CLI confirmed IAM simulation, Access Analyzer validation and stack event lookup. Keep the existing named profile. No new access keys or plan changes are needed.

## Administrator stack

The local, account-specific file `cloud-output/Kambal-IAM-1.json` is for administrator review. AWS Access Analyzer returned no findings on the final role, trust, deployment and budget policies. The template passed Mumbai schema lint. The generated access policies exclude S3 package upload and DynamoDB seed access already allowed by the existing profile. The original simulation implicitly denied stack creation, updates, tagging, passing the dedicated role, budget access, publishing and role creation. Simulator decisions can differ from live enforcement.

Use **CloudFormation → Mumbai → Create stack → With new resources → Upload a template file** as the authorized administrator. Select that file, name the stack `kambal-connect-hackathon-iam`, check the three named service roles plus two scoped customer-managed policies attached to the verified deployment user and acknowledge named IAM resources only after review. The console may stage the file in a private S3 bucket. Do not delegate role or policy management to the deployment user. Confirm stack completion and repeat scope checks before the app stacks. The following sections explain the permissions and manual alternative. Do not duplicate grants already provisioned by the IAM stack.

## A. Confirm the missing reads

| Preflight permission now verified | Scope and purpose |
| --- | --- |
| `cloudformation:DescribeStacks` | The two Mumbai stack ARNs named in the policy. Prevents overwriting unrelated stacks and allows reading deployment outputs. |
| `bedrock:GetFoundationModelAvailability` | The [Bedrock authorization reference](https://docs.aws.amazon.com/service-authorization/latest/reference/list_bedrock.html) has no individual resource type for this check. The policy limits it to Mumbai. Inference is separate. |
| `freetier:GetAccountPlanState` | [Free Tier](https://docs.aws.amazon.com/service-authorization/latest/reference/list_awsfreetier.html) has no resource type for this read. It uses the US East billing endpoint and reports the plan, end date and remaining credit. |

These reads failed initially and succeeded after the administrator's change. These are the minimum additional reads for the revised check given the other successful permissions. `events:DescribeEventBus` and `events:ListEventBuses` were denied. The narrower existing workflow calls `events:ListRules` using the project prefix. The project bus, recovery rule, API Lambda and DynamoDB table were absent on lookup. A missing resource response cannot establish future permissions on an existing resource.

Before the verification grant, additional diagnostics returned access denied for `iam:GetUser`, `iam:ListAttachedUserPolicies`, `iam:ListUserPolicies`, `iam:ListGroupsForUser`, `iam:SimulatePrincipalPolicy`, `access-analyzer:ValidatePolicy`, `servicequotas:ListServiceQuotas`, `cloudformation:ValidateTemplate`, `cloudformation:GetTemplateSummary` and `budgets:ViewBudget`. Earlier diagnostics also failed for `cloudformation:ListStacks`, `freetier:GetFreeTierUsage`, `billing:GetCredits`, `lambda:GetAccountSettings`, `dynamodb:DescribeLimits` and `s3:GetAccountPublicAccessBlock`. Omit these from the deployment grant. Budget access is a separate option. No attempt was made to create, update, delete or invoke a paid service to discover a denial.

## B. Apply just the read policy

1. On the project machine open PowerShell at the project root. Privately identify the existing IAM user. The following commands show only the IAM user name on the local terminal. Keep the output private.

~~~powershell
$names = @(aws configure list-profiles --no-cli-pager | Where-Object { $_ -ne 'default' })
if ($names.Count -ne 1) { throw 'Select the authorized named profile locally.' }
$profileName = $names[0]
$caller = aws sts get-caller-identity --profile $profileName --region ap-south-1 --output json --no-cli-pager | ConvertFrom-Json
if ($caller.Arn -notmatch ':user/') { throw 'Unexpected principal.' }
$caller.Arn.Split('/')[-1]
~~~

2. The [portable draft](../infrastructure/iam/01-preflight.json) uses `<ACCOUNT_ID>`. The local copy at `cloud-output\iam\01-preflight.json` has already been rendered privately from STS. Confirm its account number matches the administrator's intended account. Do not paste template placeholders or put the rendered files into Git.
3. Sign in using an authorized administrator with MFA. In IAM open **Users**, select the verified user and review direct policies, groups, boundary, any organization restrictions and explicit denies. Check that the actions and resource paths match. An allow cannot override an explicit deny. Do not weaken a boundary or organization control.
4. In **IAM → Policies → Create policy → JSON**, paste the rendered read policy. Review Access Analyzer findings with the administrator's privileges. Resolve errors, security warnings and scope issues before proceeding. Name the customer-managed policy `KambalConnectDemoRead`. Attach it only to the verified user through **Permissions → Add permissions → Attach policies directly**. Use an existing project-specific group if appropriate. No root login, broad billing policy, administrator access or IAM write permissions are needed for that user.
5. Rerun the read check below. If it fails, review the precise denial or eligibility result first. Never switch plans or regions to force a pass.

~~~powershell
.\infrastructure\AwsDemo.ps1 -Action check -Hosting
~~~

## C. Review deployment privileges separately

Use the [IAM policy simulator](https://policysim.aws.amazon.com/) and the administrator's policy editor to check each action against the exact ARN, region and applicable condition context. The simulator has [limitations](https://docs.aws.amazon.com/IAM/latest/UserGuide/access_policies_testing-policies.html). Existing effective allows should be omitted from any new policy. The missing grants found by simulation are listed above. Confirm the administrator controls all resources tagged `Project=KambalConnect` in Mumbai and that unrelated resources do not share that tag. If they do, stop and further isolate the project.

Before resource creation, review [the estimate and credits](AWS_COST_AND_CLEANUP.md) and obtain explicit account-owner authorization for the listed services, costs, dates, paid verification and any alert recipient. Only then create the following dedicated roles in **IAM → Roles → Create role → Custom trust policy**. Use the exact names and the default role path. For each role validate the trust in the trust editor, then add the corresponding **inline role policy** through its Permissions tab. Do not copy trust policies into identity policies.

| Role suffix after `kambal-connect-hackathon-` | Trust | Role permissions and scope |
| --- | --- | --- |
| `Api` | [Lambda trust](../infrastructure/iam/lambda-trust.json) | [API runtime](../infrastructure/iam/api-runtime.json) for its logs, demo partition, daily quotas, project bus and one regional model |
| `Worker` | [Lambda trust](../infrastructure/iam/lambda-trust.json) | [Worker runtime](../infrastructure/iam/worker-runtime.json) for its logs, demo partition and bus |
| `CloudFormation` | [Stack trust](../infrastructure/iam/cloudformation-trust.json) | [Execution policy](../infrastructure/iam/cloudformation-execution.json) for the two reviewed templates, rollback and deletion. Keep as an inline role policy because its size exceeds a single customer-managed policy. |

The service role can provision and delete demo resources and pass the two runtime roles only to Lambda. It cannot manage IAM policies or create roles. Some create operations require regional scope or server-assigned IDs. Check request tags for new pools and sites, resource tags for existing resources, service-role trust conditions, Lambda package reads and all handler dependencies. AWS can change handler requirements. If a condition fails, review the specific CloudFormation event and CloudTrail action before approving any adjustment.

**Delegation risk.** Anyone who can modify a stack can use the [CloudFormation service role](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/using-iam-servicerole.html) through it. Restrict stack access and inspect the exact templates and ZIP. Application code runs with the Lambda roles. A seed grant can write the demo partition. The driver checks for an absent seed, but IAM does not enforce that condition. Remove the operator's temporary grants immediately after use.

| Timing | Principal | Draft and review |
| --- | --- | --- |
| Owner-approved creation | Named user | [02-deploy](../infrastructure/iam/02-deploy.json) limits stack writes, `iam:PassRole` to one role for CloudFormation, and tags. Existing permissions cover package uploads and seed access. |
| After base stack, before publishing | CloudFormation role only | [Gateway routes](../infrastructure/iam/gateway-routes.json) scopes routes, authorizers, integrations and stages to the actual API ID. Keep through cleanup. |
| After base stack, before publishing | Named user | [03-publish](../infrastructure/iam/03-publish.json) limits publication to this app's main branch. Job read access already exists. Retain the stack update permission for activation. |
| Optional approved budget | Named user only if the administrator does not configure alerts directly | [04-alerts](../infrastructure/iam/04-alerts.json) covers just the named budget. `ModifyBudget` includes changing or deleting it. Revoke this grant once configured. |
| After seven days and separate deletion approval | Named user | [05-cleanup](../infrastructure/iam/05-cleanup.json) with stack reads. Deployment IAM writes are unnecessary for cleanup. |

Always use the rendered copies. The two ID-dependent drafts are withheld until `.\infrastructure\AwsDemo.ps1 -Action review-stack` reads the tagged stack. The review command writes the files before attempting Access Analyzer validation. If validation access remains denied, the administrator must validate them separately in the console. Never replace unknown IDs with wildcards. Do not attach the execution policy to the named user. See [the deployment sequence](AWS_DEPLOYMENT.md).

## How the drafts were derived

The local analysis used `uvx iam-policy-autopilot@latest generate-policies <absolute-source-paths> --region ap-south-1 --account <account-number> --service-hints <services> --pretty` across the deployment and budget drivers, DynamoDB repository, limits, Bedrock, automation and optional voice code. The analysis identified possible operations and optional dependencies. Resource handlers were checked against the [Mumbai CloudFormation registry schemas](https://schema.cloudformation.ap-south-1.amazonaws.com/CloudformationSchema.zip). The staged drafts omit optional voice, repository integrations, customer KMS keys, object ACLs, retention bypass, broad account discovery and unused billing privileges. No upload or attachment command ran.
