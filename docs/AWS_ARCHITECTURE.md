# Kambal Connect architecture

**Both local SQLite mode and the deployed AWS Mumbai (`ap-south-1`) stack are operational.** See [Phase 3 handoff](PHASE_3_HANDOFF.md), [Deployment guide](AWS_DEPLOYMENT.md), [AI details](AI_INTEGRATION.md), and [Hackathon submission pack](HACKATHON_SUBMISSION.md).

~~~mermaid
flowchart TD
  UI[React coordinator dashboard]
  UI -->|LOCAL| Local[FastAPI on Uvicorn]
  Local --> SQLite[(SQLite)]
  Local -->|synchronous| Replan[Replanning service]
  Local --> Solver[OR-Tools CP-SAT]
  Local -->|manual refresh| Weather[Open-Meteo]
  subgraph Cloud["AWS mode · deployed in ap-south-1"]
    Site[Amplify static hosting · HTTPS] --> UI
    UI -->|authorization code + PKCE S256| Auth[Cognito LITE · coordinator group]
    UI -->|access token · CORS 204| GW[API Gateway HTTP API v2 · GET/POST/PATCH]
    GW -->|verified JWT claims| API[Lambda Api · Mangum + FastAPI]
    API --> Solver
    API --> Weather
    API -->|TransactWriteItems + USAGE quotas| DB[(DynamoDB STATE and OUT outbox)]
    API -->|Converse · fallback on 0.0 quota| Model[Bedrock Runtime · gemma-3-12b-it]
    API -->|committed events| Bus[EventBridge custom bus]
    Bus -->|VolunteerCancelled only| Worker[Lambda Worker · idempotent replan]
    Recovery[Five-minute recovery rule] --> Worker
    Worker --> Replan
    Worker -->|conditional put| DB
    Worker -->|results and retries| Bus
    API -. disabled .-> Clips[Private S3]
    API -. disabled .-> Speech[Transcribe]
    Speech -. results .-> Clips
    API --> Logs[CloudWatch logs · 7-day TTL]
    Worker --> Logs
  end
~~~

## Storage and consistency

[SQLiteStore](../backend/app/repositories/sqlite.py) and [DynamoStore](../backend/app/repositories/dynamo.py) implement the same read and edit contract. The frontend reads one consistent operational snapshot. LOCAL uses the Phase 2 SQLite implementation. AWS mode never silently switches databases. Lambda uses its execution role, and the workstation uses the named AWS profile.

The on-demand table uses string keys `pk` for one scenario namespace, default `demo`, and `sk` for its purpose. `STATE` stores the revision and a compressed JSON snapshot containing shelters, warehouses, inventory, requests, plans, allocations, volunteers, deliveries, forecasts, transactions, events, reviews, pending work, bounded command keys and processed event IDs. `OUT#<revision>` stores a compressed event batch. Reads are strongly consistent `GetItem` calls and recovery uses a prefix `Query` on the same partition. There is no table scan or unused secondary index. A seed uses `attribute_not_exists(pk)`, so repeat initialization preserves the live scenario.

A claim reads a revision, checks trip status, current assignment, capacity and availability, and prepares one change with the matching event. `TransactWriteItems` writes the full new state only if the old revision still matches and inserts the outbox batch only if its key is absent. Two claims against one revision cannot both commit. The losing writer gets HTTP 409. Confirmation and completion use the same validation and conditional write. Delivery status and remaining need guard against duplicate deductions. Client `If-Match` guards stale data. An optional `Idempotency-Key` rejects repeats among the last 128 operational commands. An SDK transaction token covers retries of an individual DynamoDB call.

This is a bounded demo design. Writes serialize per scenario. The compressed record must remain below 380,000 bytes, with an explicit 413 error at the application limit. Large histories increase write costs. A larger deployment would need separately versioned entity and history partitions, indexing by actual access patterns and archival. No production scaling claim is made.

## Cancellation and recovery

1. A cloud cancellation before pickup frees the driver, retains the stock, saves the delivery version and marks the trip pending. Claims on that trip are blocked. The API commits the cancellation and durable outbox in one transaction. Local cancellations still execute synchronously.
2. [Bridge](../backend/app/services/automation.py) publishes a versioned envelope with event ID, scenario generation, UTC timestamp, correlation ID, type and an allowlist of operational fields. Contact details, raw messages, transcripts and explanation text are excluded. Publication checks entry failures. The outbox is deleted only after acceptance. A partial failure can deliver duplicates.
3. The custom rule matches only `VolunteerCancelled` from `kambal.operations`. The worker checks the persisted cause, current generation, pending ID and delivery version, then runs the existing replacement ranking. Replayed or superseded events cannot change a closed job. The original volunteer might already have claimed another job and is left alone.
4. The worker commits the result, processed ID and next batch under the revision condition. A successful replacement emits `DeliveryReassigned`. An unsuccessful one retains the stock and displays a coordinator alert. A returned or delivered in-transit load requires human review. A stale worker cannot overwrite a successful completion.
5. A five-minute rule retries unacknowledged batches and pending cancellations. The UI polls every 1.5 seconds during pending work and every 60 seconds otherwise on hosted Cognito builds. The connected local version keeps its 12-second interval. Retries are at least once. A long outage may need operational intervention.

Published types include `ReliefRequestCreated`, `AllocationPlanConfirmed`, `DeliveryClaimed`, `VolunteerCancelled`, `VolunteerUnavailable`, `DeliveryReassigned`, `DeliveryCompleted`, `InventoryUpdated` and `WeatherRiskUpdated`. Availability edits still use the existing synchronous repair path. EventBridge handles the before-pickup cancellation path. Step Functions adds no required orchestration here. In-app notifications use persisted activity and current risk data. No SNS messages are sent.

## Weather and operations

The [weather adapter](../backend/app/services/weather.py) sends synthetic coordinates to [Open-Meteo](https://open-meteo.com/en/docs). A manual request batches coordinates, validates current temperature, wind, timestamps and three daily ranges, and calculates the overnight low from 18:00 through 06:00 India time. Each shelter's own overnight low feeds the existing temperature factor. The dashboard shows a network summary. A plan keeps its score inputs and source. A fresh calculation uses updated weather.

Default cache duration is 60 minutes. A failure retains previous data and labels it stale or simulated. Project preparedness thresholds default to 8°C and 5°C. These have no official or medical status. Affected shelters with unmet need or vulnerable residents receive a proposed buffer of one blanket per ten children and elderly residents, rounded up. Only surplus after all current uncommitted needs can be proposed from nearby stock. Review records the proposal without reserving, dispatching or changing shelter reports. A separate 3°C scenario only changes the proposal preview.

CloudWatch receives route templates, duration, HTTP status, correlation IDs, processing outcomes and failure classes. Lambda and HTTP API supply service metrics. Model and audio contents are excluded from application logs. IAM roles have task-specific table, bus and log access. Only the API role can invoke the selected regional model or use optional audio resources.

The hosted middleware reserves one conditional DynamoDB counter update per admitted request under `USAGE#YYYY-MM-DD`. This uses a UTC day and leaves the operational snapshot revision and outbox untouched. See [quotas, billing and cleanup](AWS_COST_AND_CLEANUP.md) and [the IAM review](AWS_IAM_REVIEW.md).
