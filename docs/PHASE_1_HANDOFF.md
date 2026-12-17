# Phase 1 handoff · Kambal Connect

Verified locally on 18 December 2026 IST. The [README](../README.md) covers installation and the demonstration sequence. All people, organizations, shelter sites, supplies and weather readings in the scenario are fictional.

## Architecture and runtime

The frontend runs on [127.0.0.1:5174](http://127.0.0.1:5174/). React Router owns navigation. TanStack Query holds a validated snapshot, and the provider in `frontend/src/hooks/useDemo.tsx` supplies the state, derived metrics and command dispatcher. Pages read the same data through `useDemo()`. The demo can run while the backend is offline.

[GET /health](http://127.0.0.1:8000/health) is the only application API. A successful response reports `status=ok`, `environment=local` by default and `scope=process`. It does not check a database or AWS. CORS allows local Vite origins and GET. Process settings live in `backend/app/config.py`, with root `.env` overrides. No AWS session is created at startup.

## Pages and entry points

Routes are in `frontend/src/App.tsx`. `frontend/src/layouts/Shell.tsx` provides navigation, the IST clock, search, the profile menu and local notifications. Page names below are relative to `frontend/src/pages/`.

| Path | Component | Current behavior |
| --- | --- | --- |
| `/` | `Dashboard.tsx` | Six KPIs, expandable Leaflet map, critical alerts, requests, warehouse availability, volunteers, sample delivery statuses, synthetic outlook and activity |
| `/intake` | `Intake.tsx` | Deterministic English, Telugu and Hindi samples, manual review, audio selection, explicit confirmation |
| `/shelters` | `Shelters.tsx` | Search, priority and relief filters, card/table views, add/edit forms, history and details via `?view=SH-001` |
| `/inventory` | `Inventory.tsx` | Warehouse totals, category and text filters, receipts, stock replacement and transactions |
| `/allocation` | `Allocation.tsx` | Editable illustrative blanket plan, example explanation and weight preview |
| `/volunteers` | `Volunteers.tsx` | Capacity-checked claims, transit, cancellation, delivery and history |
| `/weather` | `Weather.tsx` | Synthetic outlook and actions based on local demand |
| `/analytics` | `Analytics.tsx` | Recharts demand comparison, delivery status, priorities and derived coverage |
| `/settings` | `Settings.tsx` | Profile, notification preferences, default intake language, reset and disconnected integrations |

Shared form controls, panels and native dialogs are in `frontend/src/components/UI.tsx`. `frontend/src/components/ShelterMap.tsx` uses OpenStreetMap with attribution and substitutes `frontend/public/delhi.svg` on tile errors. The schematic is only for orientation. Shelter locations are synthetic. The logo and city illustrations are local SVGs.

## Data contracts

Use `frontend/src/types/domain.ts` for Zod runtime schemas and their inferred TypeScript types. Corresponding Pydantic models live in `backend/app/models/__init__.py`. Wire fields use camelCase. Pydantic also accepts snake_case. All entities have stable string IDs. Times are timezone-aware ISO strings. Counts are integers between 0 and 1,000,000. Requested and allocated quantities and carrying capacity must be positive.

| Model | Fields and relationships |
| --- | --- |
| Shelter | Name, neighborhood, lat/lng, residents, blankets on site, children, elderly, priority, relief status, updatedAt. Children and elderly together cannot exceed residents. |
| Warehouse | Name and neighborhood. One warehouse can have many inventory items. |
| InventoryItem | warehouseId, category, onHand, reserved, delivered and updatedAt. The UI merges receipts by warehouse and category. |
| ReliefRequest | shelterId, people, existing blanket count, item lines with category and quantity, urgency, language, notes, status and createdAt. Retains a snapshot for history. |
| Volunteer | Name, fictional contact email, capacity and availability status. One active assignment per person. |
| Allocation | shelterId, inventoryId, quantity, status and updatedAt. Warehouse and category come from the inventory row. |
| Delivery | allocationId, volunteerId, status and updatedAt. Each new claim creates a delivery record. Cancelled attempts stay in history. |
| ActivityEvent | Type, message and createdAt. Inventory events also power the transaction view. |
| WeatherForecast | Scenario date, temperature, low, high, condition and risk. Temperatures use Celsius. |

### Inventory and impact rules

The canonical fixture is `frontend/src/data/scenario.json`. Both runtimes test this file. The seed clock moves to the first load or reset while retaining relative timestamps. Forecasts then stay fixed for that scenario.

- Need per shelter is `max(0, residents - blankets)`. The eight initial values are 65, 55, 70, 40, 45, 35, 50 and 30. Summing these gives **390**. A critical alert requires Critical priority and positive need. The initial count is three.
- Free stock is `onHand - reserved`. North, Central and South have 120, 100 and 80 free blankets. Only warehouse blanket rows contribute to the **300**. Other categories are counted separately. Shelter blankets never enter free stock.
- The network shortfall is `max(0, demand - free blankets - committed blankets)`. The initial gap is **90**. A claim moves available units into commitments, keeping the gap unchanged. Ordinary manual reservations have no associated shelter and stay outside the commitment calculation.
- The sample has eight unclaimed allocations totaling 300 and three historical completed deliveries totaling 45. Delivered units are already reflected in shelter counts. Coverage estimates one person per delivered blanket. This is an approximation without person-level de-duplication.
- Utilization is delivered units divided by delivered plus on-hand units. Shelter reach counts distinct destinations of completed deliveries. Completion uses delivered allocations over all allocations, including sample plans. Participation counts distinct volunteers with an active or completed delivery. Cancelled attempts are excluded.
- A confirmed intake replaces the selected shelter’s current snapshot. It supersedes its previous open request. Duplicate reports do not add the same need twice. Blanket quantities must match the resident shortfall. Other categories use open request lines. A blanket-only request can become Fulfilled once need reaches zero. Multi-item requests remain open while non-blanket lines are unresolved.

### State transitions

| Action | Effects |
| --- | --- |
| Preview or override | Planned quantities are examples. No stock is reserved. Only unclaimed rows can change. The UI flags sample plans that no longer fit stock or demand. |
| Claim | Planned → Assigned. Check remaining need, unreserved source stock, capacity and volunteer availability. Reserve units and set the shelter to In progress. |
| Start transit | Assigned → In Transit. Inventory and impact remain unchanged. |
| Cancel | Assigned or In Transit → Cancelled on the attempt. Release stock, restore volunteer availability and return allocation to Planned. A new manual claim is required. |
| Mark delivered | Assigned or In Transit → Delivered. Decrement reserved and on-hand stock once, increase delivered units and shelter stock. A volunteer marked Delivered can claim again. |
| Reconcile shelter | Zero need gives Supplied. Positive need without a commitment gives Awaiting relief. A change cannot reduce demand below a current commitment. |

## Storage and service boundaries

`frontend/src/services/gateway.ts` defines `Gateway.load(): Promise<State>` and `Gateway.execute(command): Promise<State>`. The local adapter re-reads the latest record, applies the command to a clone, validates the resulting graph and saves it before publishing it to the UI. Settings and records share key `kambal.connect.v1` and schema version 1. Other tabs receive storage notifications. Invalid JSON or schema mismatches show a recovery screen. The confirmed reset replaces the entire local scenario. Browsers, ports and hostnames have separate storage.

Service files below are relative to `frontend/src/services/`.

| File | Phase 1 interface | Next integration |
| --- | --- | --- |
| `shelter.ts` | `saveShelter`, `refreshStatus` | Persist typed shelter updates and server-side status changes. |
| `inventory.ts` | `changeStock` | Replace local adjustments with validated, versioned warehouse mutations. |
| `request.ts` | `extract`, `addRequest` | Save confirmed requests and reconcile shelter state in one transaction. Bedrock intake belongs to Phase 3. |
| `allocation.ts` | `AllocationService.preview`, `override`, `limit` | Supply actual plans, explanations, configuration and guarded overrides. Wire the generate action in `pages/Allocation.tsx`. |
| `volunteer.ts` | `DeliveryAction`, `updateDelivery` | Submit claim, depart, cancel and deliver commands to the server. |
| `weather.ts` | `WeatherService.forecast` | Map future weather observations to typed forecasts with provenance and freshness. |
| `analytics.ts` | `analytics`, `need`, `free`, `committed` | Keep definitions consistent across API projections, dashboard and charts. |

## Phase 2 work

1. Implement repository adapters in `backend/app/repositories/` against `Repository[T]`. Add a separate atomic operation for related claim, volunteer, inventory and delivery writes. Keep stable IDs and add versions and idempotency keys.
2. Add FastAPI routers beside `backend/app/routes/health.py`, register them in `backend/app/main.py` and adjust supported CORS methods for the actual API. Keep authorization and validation server-side.
3. Add allocation and replanning services in `backend/app/services/`. Compute feasible quantities, surface reasons for each decision, and record overrides and reassignment outcomes. Use transactional or conditional writes for claims, including DynamoDB conditions when the persistence adapter is available.
4. Implement an HTTP gateway alongside `frontend/src/services/gateway.ts` and inject it in `frontend/src/hooks/useDemo.tsx`. Refresh authoritative state after commands and handle conflict responses. Preserve the local gateway as a demonstration option.
5. Extend tests for simultaneous claims, replayed delivery confirmations, partial failures, multi-item fulfillment and replanning. Reserve `backend/app/services/aws.py` and `infrastructure/` for later cloud wiring.

## Verification

| Check | Result |
| --- | --- |
| `npm run build` including `tsc --noEmit` | Passed. Production assets generated in `frontend/dist/`. Rollup removed two misplaced comment annotations in Zod. |
| `npm test` | 8 Vitest tests passed, covering the scenario, invalid records, duplicate claims, delivery accounting and extraction. |
| `npm run test:e2e` | 9 Chrome tests passed. All nine routes at 1440×960, 1024×768 and 390×844. Includes map fallback, mobile taps, create/edit, stock validation, sample and manual intake, search, preferences, local persistence, invalid data recovery and delivery transitions. |
| `python -m pytest -q` in the backend virtual environment | 17 tests passed. Includes all nine Pydantic model round trips, bad quantities, timestamps, counts, CORS and error responses. |
| Live HTTP and dependencies | GET /health returned 200 with the 5174 origin allowed. pip check found no broken requirements. |

Desktop and mobile screenshots were inspected. `frontend/tests/layout.spec.ts` captures all nine pages under the ignored Playwright results directory. Browser tests use isolated contexts and do not alter the coordinator’s saved data.

## Known limitations

The browser’s read-check-write cycle prevents duplicate sequential local claims. It provides no distributed concurrency guarantee, and simultaneous tabs may race. There is no authentication, cloud persistence, automatic reassignment, optimizer, live weather, audio transcription or model inference. The preference applies to intake language only. Blankets are the only dispatchable category. Editing stock, intake or shelter records can leave the fixed sample plan stale. Review the warning and override affected rows manually. Newly added shelters await the Phase 2 planner. All simulated features should retain their labels until their integrations are verified.
