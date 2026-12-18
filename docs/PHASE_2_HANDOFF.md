# Phase 2 handoff · Kambal Connect

**Status** · Local Windows demo verified on 18 December 2026. All 70 tests passed. TypeScript and the production build passed. Use synthetic records only.

[Startup and two-minute demo](../README.md) · [Allocation guide for judges](ALLOCATION_ENGINE.md) · [Interactive API](http://127.0.0.1:8000/docs) · [Phase 1 archive](PHASE_1_HANDOFF.md)

## Run the existing installation

From the project root, start the API in one PowerShell terminal.

~~~powershell
Set-Location backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
~~~

In a second terminal at the project root start the frontend.

~~~powershell
Set-Location frontend
npm run dev
~~~

Open [Command Center](http://127.0.0.1:5174/). For the exact baseline use **Settings → Reset demo data → Confirm reset** in a disposable demo database. Reset replaces the shared records, including edits and history. Normal startup preserves them. Time since the last report changes live scores, so the critical count may drift on an older database.

## Observed demonstration

The connected Chrome test started with eight shelters, three depots, five registered volunteers, four ready to claim, and three critical shelters. It submitted the English example for Muskaan Centre and inspected a generated draft. Across all items there were 13 trips. The unchanged fixture in the mobile test needed 12 trips. Both runs allocated 300 blankets.

| Stage | Outstanding blankets | Free | Reserved | Cumulative completed coverage | Projected gap |
| --- | ---: | ---: | ---: | ---: | ---: |
| Fresh scenario or draft | 390 | 300 | 0 | 45 | 90 |
| Confirmed | 390 | 0 | 300 | 45 | 90 |
| Claimed and reassigned | 390 | 0 | 300 | 45 | 90 |
| Five blankets delivered | 385 | 0 | 295 | 50 | 90 |

In the browser, **Simulate Volunteer Cancellation** called the cancellation endpoint for Rohan Sen. The backend reassigned the five-blanket Asha Kiran Home trip to Kabir Joshi. The test checked the same delivery ID, changed assignee, completed the trip and reloaded the analytics page. The automated journey took about 14 seconds after loading, including waits for screenshot notifications. A presenter will also need time to explain each screen.

[Draft screenshot](phase-2-draft.png) · [Explanation screenshot](phase-2-explanation.png) · [Reassignment screenshot](phase-2-replacement.png) · [Phone screenshot](phase-2-phone.png)

## Application and database

- The nine React pages retain the existing navigation, map and responsive layout. [api.ts](../frontend/src/services/api.ts) validates server responses with Zod. [useDemo.tsx](../frontend/src/hooks/useDemo.tsx) uses TanStack Query for `GET /api/state`, invalidation after commands and a 12-second connected refresh. API errors have a retry path. Conflicts refresh data. UI preferences stay in the browser. The separate `dev:offline` mode retains Phase 1 behavior.
- [FastAPI](../backend/app/main.py) initializes the [SQLite repository](../backend/app/repositories/sqlite.py) on startup. From `backend`, `.\.venv\Scripts\python.exe -m app.db init` creates the schema and `.\.venv\Scripts\python.exe -m app.db seed` populates it only if metadata is absent. The default is `backend/kambal.sqlite3`. Set `KAMBAL_DATABASE` before startup for a private copy.
- The [shared fixture](../frontend/src/data/scenario.json) supplies synthetic coordinates, stock, requests, people and weather. Seeding shifts dates relative to the new seed time, retains historical receipts and excludes unconfirmed Phase 1 proposals. The database and WAL files are excluded from source control.
- The `records` table stores each entity separately as validated JSON keyed by `(kind, id)` with an ordering position. Collections include shelters, warehouses, inventory, requests, volunteers, plans, allocations, deliveries, events, transactions, replans, forecasts and overrides. The `metadata` row holds the revision and scenario metadata. Service-level validation checks related entities and quantities before commit.
- The `Operations` protocol exposes `read()` and `edit(expected)`. SQLite uses WAL, a read transaction for each snapshot, and one write transaction covering commands, their dependent records, events, validation and revision. Changed rows are written with a comparison against the loaded data. Any exception rolls the transaction back.

## HTTP contract

[Routes](../backend/app/routes/operations.py) · [Command models](../backend/app/models/commands.py) · [OpenAPI JSON](http://127.0.0.1:8000/openapi.json)

`GET /health` checks process liveness. All paths below use the `/api` prefix. Substitute the actual record ID for `{id}`. JSON uses camelCase. Lists return arrays, detail requests return records and errors have an `error` string. Successful creates return 201, other successful operations return 200. The API uses 403 for the demo role gate, 404 for unknown records, 409 for state conflicts and 422 for validation errors.

| Method | Path | Behavior |
| --- | --- | --- |
| GET | `/state`, `/dashboard`, `/analytics` | Combined application snapshot with revision, or derived metrics |
| GET | `/activity`, `/replans`, `/priorities` | Event log, replanning history or score breakdowns |
| GET, POST | `/shelters` | List or create a shelter |
| GET, PATCH | `/shelters/{id}` | Detail with priority factors or partial update |
| GET | `/warehouses`, `/inventory/transactions` | Depot locations or before/after stock changes |
| GET, POST | `/inventory` | List stock or add a receipt by warehouse and category |
| PATCH | `/inventory/{id}` | Set absolute on-hand or reserved counts, protecting plan reservations |
| GET, POST | `/requests` | List reports or submit the current request for a shelter |
| PATCH | `/requests/{id}` | Record a revision, preserving prior receipts and report history |
| GET, PATCH | `/volunteers` (GET), `/volunteers/{id}` (PATCH) | Roster or change availability, coordinates or capacity |
| POST | `/allocations/generate` | Generate with defaults, or pass `weights` and an optional `categories` list |
| GET | `/allocations`, `/allocations/{id}` | Plans with allocations, need, scores, solver status and override history |
| POST | `/allocations/{id}/confirm` | Validate, reserve and create deliveries atomically |
| POST | `/allocations/{id}/override` | Coordinator submits `allocationId` and `reason` with `quantity`, `inventoryId`, `volunteerId`, `priority` or `cancel` |
| POST | `/allocations/{id}/cancel` | Coordinator supplies a reason to cancel outstanding trips |
| GET | `/deliveries` | Delivery records with their allocation |
| POST | `/deliveries/{id}/claim`, `/deliveries/{id}/cancel` | Supply `volunteerId` to claim or trigger replanning |
| POST | `/deliveries/{id}/start`, `/deliveries/{id}/complete` | Start or record a handoff, optionally checking `volunteerId` |
| POST | `/deliveries/{id}/review` | Coordinator provides `action` of `returned` or `delivered` and a reason |
| POST | `/demo/reset` | Coordinator must provide `{"confirm":true}` |

Coordinator commands require `X-Demo-Role: coordinator` and a local or test environment. This is an asserted demo role. It provides no identity verification. The frontend supplies the numeric snapshot revision as `If-Match` for commands. A stale revision produces 409 and requires a fresh read.

## Priority and optimization

For each shelter, clamp each value below to [0, 1]. Let S equal its largest outstanding single-item shortage divided by 60, V equal children plus elderly residents divided by 24, C equal (13 minus synthetic overnight °C) divided by 10 and W equal elapsed waiting hours divided by 24.

**Score = 100 × (0.35S + 0.30V + 0.20C + 0.15W).** Weights are nonnegative and sum to one. Missing factors are flagged and the remaining weights renormalized. No usable weights cause an explicit error. Critical begins at 80, High at 60, Medium at 40 and Low covers lower values. The draft saves input values, factors, point contributions, missing data, scores, free quantities and trip limits. Explanations use these values and driver data.

[OR-Tools CP-SAT](../backend/app/services/optimizer.py) chooses integer loads and trip counts for each shelter, matching stock row and eligible driver. It limits total quantities to residual need and free inventory. Each trip is nonempty and limited by that volunteer's capacity. Each driver has at most five sequential trips per plan. The solver maximizes urgency-weighted units, then total units, minimizes unit-distance, then trips, then pickup and delivery distance plus two cost units per previously completed trip. Every proven optimum is frozen before the next stage. Sorted IDs, a single worker and a fixed seed stabilize tie handling. The UI reports a search limit if the best feasible solution lacks a proof of optimality. See [the algorithm guide](ALLOCATION_ENGINE.md) for the equations and worked example.

## Lifecycle, accounting and races

**Draft → Confirmed → In Progress → Completed**. A new calculation supersedes the prior draft. Cancellation is allowed for an unfinished plan when custody is clear. Confirmation of an already confirmed plan adds no duplicate reservations. Suggestions remain available for claims. An explicitly selected volunteer is assigned on confirmation. Priority overrides affect dispatch order while retaining the calculated score. Draft overrides require a reason, recheck combined stock, demand and capacity and record the previous and updated proposal with a timestamp.

| Action | Physical | Reserved | Delivered | Shelter need |
| --- | ---: | ---: | ---: | ---: |
| Draft, claim, start or change volunteer | unchanged | unchanged | unchanged | unchanged |
| Confirm quantity q | unchanged | +q | unchanged | unchanged |
| Cancel an undelivered plan row | unchanged | −q | unchanged | unchanged |
| Complete quantity q | −q | −q | +q | −q |

Free stock always equals physical minus reserved. Physical counts include units in transit until completion. Warehouse reservations may include manual holds. The reporting layer distinguishes them from confirmed shelter coverage. Completion updates the shelter's blankets or the request's received count for that clothing item. A second completion returns a conflict. Every stock mutation records its cause, counts before and after, time and associated IDs.

**Concurrent claims.** SQLite takes `BEGIN IMMEDIATE` before reading delivery and volunteer state. The winner assigns a single waiting delivery, changes the volunteer's status and records the claim in one commit. The next writer reads the committed state and receives 409. A unique partial index on active volunteer IDs also prevents two assigned, in-transit or review trips for one volunteer. The test synchronizes two independent HTTP clients at a barrier with different eligible volunteer IDs and no revision guard. It observed exactly one 200, one 409, one active assignment, one claim event and unchanged inventory.

## Automatic replanning

[The replanning service](../backend/app/services/replanning.py) handles changes inside the originating database transaction.

- **Cancellation before pickup.** Release the original volunteer, retain the reservation and exclude the original driver from this search. Filter for available or previously completed volunteers with enough capacity. Rank by straight-line pickup plus destination distance and prior workload, then stable ID. Assign the best candidate. If none fits, preserve the stock as **Awaiting reassignment** and surface a coordinator alert.
- **In transit.** Keep the delivery and reservation in **Review required**. A verified return starts a new replacement search. A verified delivery applies the normal inventory and impact update. Both require a reason.
- **Availability and capacity changes.** Repair affected assignments, update eligible suggestions and flag loads no on-duty vehicle can carry. A suitable volunteer becoming available can recover a waiting trip.
- **Stock and demand changes.** Reduce excess reservations, try a nearby matching pickup with enough free stock or trim infeasible trips. Protect in-transit custody and completed records. Recalculate a draft for residual need when applicable. Extra reservations require confirmation. Valid unrelated assignments stay in place.

## Analytics

The [reporting service](../backend/app/services/reporting.py) separates outstanding need, draft coverage, active commitments and completed supply. The projected stock gap is `max(0, outstanding − confirmed − free)`. A draft's unmet quantity can be higher when vehicle capacity limits distribution. Critical shelter counts use calculated priority and positive blanket need.

Completed blanket units estimate people reached at one blanket per person, including the 45 seed receipts. Repeat recipients cannot be deduplicated. Clothing is counted separately. Utilization is delivered units divided by delivered plus on-hand units across categories. Completion is delivered trips divided by all non-cancelled trips. Reassignment success is successful replacements divided by replacements plus unsuccessful searches. Pending custody reviews are excluded. A zero denominator yields zero.

## Events and Phase 3 boundaries

New domain events contain `id`, UTC `createdAt`, `name`, `type`, `message` and `payload`. Activity and inventory transactions are committed with their causes. Replanning records link to the triggering `eventId`. Reassignment checks existing results for that cause before processing a replay.

| Event | Payload fields |
| --- | --- |
| `ReliefRequestCreated` | `requestId`, `shelterId` |
| `AllocationPlanConfirmed` | `planId` |
| `DeliveryClaimed`, `VolunteerCancelled` | `deliveryId`, `volunteerId` |
| `DeliveryReassigned` | `causeId`, `replanId`, `deliveryId`, `originalId`, `replacementId` |
| `DeliveryCompleted` | `deliveryId`, `shelterId`, `volunteerId`, `quantity`, `category` |
| `InventoryUpdated` | `inventoryId`, optional `allocationId`, `before`, `after` |

Future work can implement [the integration protocols](../backend/app/services/ports.py) for Bedrock extraction, weather, EventBridge publishing and notifications. The existing Boto3 factory is lazy. No cloud resources, credentials, live transcription, external weather feed or AWS event stream are used here.

For DynamoDB, implement the repository contract using versioned items and conditional transactional writes. A claim should require an unclaimed waiting trip and a free, eligible volunteer and update both together with the event record. Reservation and completion writes must check stock, quantities and prior state atomically. Plan for bounded transaction sizes and an outbox with idempotent consumers keyed by event ID. Replace the demo header with verified identities and roles before any shared deployment.

## Verification and limits

| Check | Result |
| --- | --- |
| Python, `python -m pytest -q` from the backend virtual environment | 47 passed |
| Vitest, `npm test` | 8 passed |
| Phase 1 Playwright regression, `npm run test:e2e` | 9 passed |
| Connected Playwright, `npm run test:live` | 6 passed |
| **Total** | **70 passed** |
| `npm run build` including `tsc --noEmit` | Passed. Rollup discarded two unsupported annotations in Zod comments. |
| Ruff and `pip check` | Passed |

The [restart test](../backend/tests/test_restart.py) launched two Uvicorn processes in sequence on the same temporary file. It compared saved plans, allocations, deliveries, stock, transactions, events and revision across the restart, including one active claim and 300 reserved blankets. [Backend scenarios](../backend/tests/test_operations.py) cover optimization limits, race handling, cancellations, replay, releases, repairs, request revision and overrides. [Connected Chrome tests](../frontend/tests/live/connected.spec.ts) use a separate temporary database for the coordinator journey, editing, confirmed reset, API outage and retry, mobile override, missing replacement and verified return.

**Scope.** SQLite serializes writers and the demo reads a full network snapshot. Solving under the write transaction can delay another command. This approach is for a small local network. The model assumes equal handling units, cumulative volunteer workload and approximate distances. It omits route timing and real-time location. Weather and people are synthetic, the prioritization model is unvalidated and intake recognizes supplied samples or manual input. The app is a hackathon demonstration with no live relief dispatch.
