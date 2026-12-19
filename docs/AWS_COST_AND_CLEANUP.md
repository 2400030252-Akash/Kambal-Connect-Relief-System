# Seven-day budget and cleanup

**Owner approval received** for the application, tests and notification-only alerts. Keep the Free Plan unchanged. Start the seven consecutive days at the first successful hosted acceptance check. Record the UTC start and the earliest cleanup time, 168 hours later. No 24-hour shutdown, expiry of the application or automatic cleanup is scheduled. Recheck the plan end and budget coverage at launch.

## Credit balance and service eligibility

The owner verified **USD 100 active AWS Free Tier credits**, USD 0 used, USD 100 remaining and a credit expiration of **December 19, 2027**. They also verified root MFA and no active root access keys. The named profile confirmed a USD 100 balance and the active plan end on June 19, 2027 through the Free Tier API. [AWS Free Plan rules](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html) end the plan at six months or credit exhaustion, whichever comes first. Do not use the credit expiration as the service end date. The deployment check requires an active Free Plan, more than seven days left and at least the projected cost plus USD 30 in USD credits. Also allow time for setup and unrelated usage. Recheck the actual applicable products under **Billing → Credits → AWS Free Tier**. General eligibility cannot establish coverage for every SKU or a particular model.

| Required capability | Published evidence | Evidence for this account |
| --- | --- | --- |
| Lambda, DynamoDB, HTTP API and S3 | [Serverless offers](https://aws.amazon.com/free/serverless/) include Free Plan access. On-demand requests can consume credits. | Lambda, table and API discovery succeeded. S3 account settings read was denied. Artifact uploads succeeded. |
| CloudFormation, CloudWatch, Cognito Lite | [DevOps offers](https://aws.amazon.com/free/devops/) and [Cognito offers](https://aws.amazon.com/free/security/) describe access. | Logs and user pool discovery succeeded. Both named-stack reads passed. |
| Bedrock | [AI Free Tier](https://aws.amazon.com/free/ai/) allows credits on both plans. The [model card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-google-gemma-3-12b-it.html) supports regional Mumbai inference. | On-demand Gemma 3 12B listed. Bedrock confirmed entitlement, agreement, region and authorization. The applied inference quota is unverified. Direct runtime checks returned HTTP 429. No subscriptions were added. |
| EventBridge | [EventBridge pricing](https://aws.amazon.com/eventbridge/pricing/) meters custom events. Verify custom bus and rule eligibility on this plan. | The default bus rule query succeeded. The named project bus was absent. No rule or bus creation tested. |
| Amplify | [Amplify pricing and limits](https://docs.aws.amazon.com/amplify/latest/userguide/pricing.html) describe Basic hosting limits. Use only the existing eligible tier. | App discovery succeeded. Check available capacity, build and traffic allowance before creating a static main branch. |
| AWS Budgets | [AWS Free Tier budget guidance](https://docs.aws.amazon.com/hands-on/latest/control-your-costs-free-tier-budgets/control-your-costs-free-tier-budgets.html) and [pricing](https://aws.amazon.com/aws-cost-management/aws-budgets/pricing/). Use notification-only tracking. | Created and read back the USD 70 custom cost budget. AWS reported four thresholds with one email subscriber each. |
| Transcribe | Omitted. | AWS returned `SubscriptionRequiredException`. No transcription or audio bucket in this plan. |

Decline plan upgrades, trial conversions and new subscriptions. An access denial does not establish ineligibility. If a required feature is unavailable, stop before incurring charges and report the exact limitation. Mumbai remains the only application region. Account billing and budgets use their US East control endpoint.

## Cost model

The [offline calculator](../infrastructure/estimate.py) uses USD before promotional credits and taxes. Regional Gemma rates came from the [Mumbai AWS price file](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonBedrock/current/ap-south-1/index.json). Other rates are conservative planning allowances, subject to actual usage, pricing and eligibility. The weekly total uses unrounded daily values.

| Workload per day | USD per day |
| --- | ---: |
| 100 Gemma requests averaging up to 10,000 input and 550 output tokens, USD 0.11 and USD 0.34 per million respectively | 0.1287 |
| 12,000 [Lambda](https://aws.amazon.com/lambda/pricing/) calls including recovery and retries, 1.5 GB at 2 seconds average, USD 0.000025 per GB-second plus USD 0.30 per million requests | 0.9036 |
| [DynamoDB](https://aws.amazon.com/dynamodb/pricing/on-demand/) 800,000 write units and 2 million read units including transactions, USD 2 and USD 0.50 per million | 2.6000 |
| HTTP API, events and 288 scheduled recovery opportunities | 0.1000 |
| Two Cognito Lite coordinators | 0.1000 |
| CloudWatch logging and private S3 packages | 0.4500 |
| Amplify static hosting and delivery | 0.3500 |
| Up to 5 GB API transfer | 0.7500 |
| Regional and usage contingency | 0.8500 |
| **Daily total** | **6.2323** |
| **Seven days** | **43.6261** |
| **Projected remaining from USD 100** | **56.3739** |

This leaves about USD 26.37 beyond the USD 30 reserve under those assumptions. The target is under USD 10 per day and under USD 70 overall. Extra traffic, transfer, retries, large records, logs, taxes, setup time and other account usage can change actual spend. If the daily target or the reserve is at risk, inform the owner immediately and pause discretionary test traffic. Obtain a decision before changing service availability. Review usage and remaining credits at least daily and before any high-volume demonstration.

## Alerts and controls

Only after **specific approval for budget creation and delivery to an approved address**, use the separate alert permission or have the administrator configure the budget in the console. Do not send credentials or access tokens in chat.

~~~powershell
.\infrastructure\AwsDemo.ps1 -Action alerts -AccountOwnerApproved
~~~

The operator enters the recipient privately and confirms the proposed dates. The [budget driver](../infrastructure/budget.py) creates one account-wide USD 70 actual-cost budget named `kambal-connect-hackathon-seven-days`, with separate email alerts **above USD 20, 40, 60 and 70**. Use unblended costs, exclude credits and refunds, include taxes and specify [absolute thresholds](https://docs.aws.amazon.com/aws-cost-management/latest/APIReference/API_budgets_Notification.html). Account-wide tracking captures competing credit use and untagged costs. No automatic actions run. The [custom period](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-best-practices.html) covers seven consecutive 24-hour periods from creation, rounded out to UTC midnight boundaries with an exclusive end. This normally includes two partial days across eight UTC dates. Configure close to launch and verify that the exclusive end covers the whole demonstration. If the budget exists, review it manually. If custom tracking is unavailable, have the administrator review daily usage and cumulative cost across any month boundary. Do not upgrade.

**Alerts can arrive late and cannot guarantee the USD 30 reserve.** AWS reporting can lag actual consumption. Verify all four notifications in Billing. The active budget was verified for December 19, 2026 00:00 UTC through December 27, 2026 00:00 UTC exclusive. AWS confirmed the four subscribers by threshold, with credits excluded. Delivery of a threshold email has not been tested. If hosted acceptance occurs after December 20 at 00:00 UTC, extend monitoring with the administrator to cover all 168 hours.

- [Gateway throttles](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-throttling.html) target 3 requests per second with burst 8, and 1 per second with burst 3 for the AI route. API Gateway throttling is best effort.
- Authenticated cloud requests atomically reserve daily counters in DynamoDB. All coordinators share 10,000 admitted requests, 100 AI attempts, 400 other non-read attempts, 60 plan generations and 48 weather refreshes. Plan and weather calls also consume the 400 allowance. Rejected limits return HTTP 429 with a retry time. Counters roll over at midnight UTC without deleting data. A counter service failure blocks processing with HTTP 503. AWS can still meter rejected requests, reads, gateway traffic, hosting and worker activity.
- The browser checks ordinary cloud state every 60 seconds while active and pending jobs every 1.5 seconds. Bedrock gets one SDK attempt, with 550 output tokens for extraction or 100 for fact selection. Lambda uses 1,536 MB and a 28-second timeout. Custom cancellations have three target retries and scheduled recovery has one. CloudWatch groups retain seven days. Package objects expire after 30 days. No provisioned capacity, NAT gateways, new paid tiers, voice, SNS or Step Functions are planned.

## Cleanup after 168 hours

1. Confirm the seven-day window is complete. Obtain separate deletion approval. Close clients, record final metrics, export any required demo data and verify the account, region and the two tagged stack names. The table, coordinator pool and site will be deleted.
2. Grant only the [temporary cleanup access](AWS_IAM_REVIEW.md) with stack reads. Retain CloudFormation and runtime roles through deletion. The command below deletes the application stack first, then the dedicated package ZIPs and artifact stack. If it fails, review the specific stack event before retrying.

~~~powershell
.\infrastructure\AwsDemo.ps1 -Action cleanup -AccountOwnerApproved
~~~

3. Confirm `DELETE_COMPLETE` for `kambal-connect-hackathon` and `kambal-connect-hackathon-artifacts`. Check Amplify, the gateway, EventBridge recovery rule, bus, Lambda, Cognito, DynamoDB, logs and S3 for retained resources. Do not delete unrelated resources. The local SQLite database is separate.
4. The administrator should retain final billing evidence until reporting catches up, then remove only the dedicated budget and any remaining notifications with approval. Detach temporary operator policies and remove the three dedicated roles and project policies once their stacks are gone. Check the credit balance again. No script changes credentials or the account plan.

When using the administrator's CloudFormation stack, delete `kambal-connect-hackathon-iam` **last** with administrator approval after both workload stacks have been removed. This revokes its managed grants and removes its dedicated roles. Verify that the temporary KambalConnectVerify and project read grants are removed separately when no longer needed. Remove only the template objects belonging to this demo if CloudFormation staged uploads in a shared S3 bucket. Leave unrelated objects and buckets intact.
