# Kambal Connect

**Right Supplies. Right People. Right Time.**

Kambal Connect helps a winter relief coordinator turn shelter requests into warehouse reservations and volunteer deliveries. The Phase 2 demo uses a fictional Delhi network. Eight shelters need **390 blankets** and three depots have **300 available**, leaving a projected shortage of **90**. Four of five registered volunteers are initially available.

[Two-minute demo](#two-minute-demo) · [How allocation works](docs/ALLOCATION_ENGINE.md) · [Phase 2 handoff and API](docs/PHASE_2_HANDOFF.md) · [Phase 1 archive](docs/PHASE_1_HANDOFF.md)

![Smart Allocation showing a calculated draft](docs/phase-2-draft.png)

## Run locally

Use two PowerShell terminals in the project directory. The tested environment uses Python 3.11, Node.js 24, npm 11 and Chrome on Windows. Skip installation steps when dependencies are already installed.

### 1. Start the API

~~~powershell
Set-Location backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
~~~

Startup creates the SQLite schema and seeds an empty database. Restarting preserves saved data. To initialize the schema and load the fixture separately, use these optional commands from `backend`.

~~~powershell
.\.venv\Scripts\python.exe -m app.db init
.\.venv\Scripts\python.exe -m app.db seed
~~~

[API health](http://127.0.0.1:8000/health) · [OpenAPI explorer](http://127.0.0.1:8000/docs) · [Dashboard data](http://127.0.0.1:8000/api/dashboard)

### 2. Start the dashboard

~~~powershell
Set-Location frontend
npm ci
npm run dev
~~~

Open [Command Center](http://127.0.0.1:5174/). The **SQLite demo** badge identifies the connected app. An API outage offers a retry. Browser storage keeps UI preferences. The historical Phase 1 browser-only demo has a separate, explicit `npm run dev:offline` mode on port 5175.

### Configuration

No credentials are required. For custom backend settings copy [.env.example](.env.example) to `.env` at the project root. `KAMBAL_DATABASE` defaults to `backend/kambal.sqlite3`. `KAMBAL_ALLOWED_ORIGINS` is a JSON array of allowed frontend origins. Set `VITE_API_URL` in the frontend shell before starting Vite to change the API origin, omitting `/api`. On Linux or macOS, use `python3` to create the environment and `.venv/bin/python` for subsequent commands.

## Two-minute demo

1. **Command Center** shows 390 needed, 300 available and a 90-blanket gap. To start fresh, use **Settings → Reset demo data → Confirm reset**. This replaces all operational records in the selected demo database for every connected browser.
2. **Smart Allocation → Generate allocation plan** calculates actual quantities. Inspect **Details** for the score, depot stock, straight-line distances and volunteer capacity. Close the panel and select **Confirm plan**. Reservations increase by 300 blankets. Completed coverage stays at 45 from past receipts.
3. Select **Open deliveries**. Choose a **blanket** trip with at least two eligible volunteers, such as the five-blanket Asha Kiran Home trip. Select **Claim delivery → Confirm claim**.
4. Before starting the trip, select **Simulate Volunteer Cancellation**. Read the original volunteer, replacement and reason in the replanning banner. The reservation stays with the trip.
5. Select **Start delivery → Mark delivered**. Inspect **Inventory Hub** and **Impact Analytics**. A five-blanket delivery changes completed coverage from 45 to 50, demand from 390 to 385 and blanket reservations from 300 to 295. Refresh to verify persistence.

To include intake, select **AI Request Intake → English → Extract request** before generating, choose **Muskaan Centre**, review, acknowledge and submit. For a separate exception demo, claim a 65-blanket trip with only one eligible driver and cancel before pickup. The dashboard flags it for reassignment. An in-transit cancellation requires a coordinator to verify delivery or return.

[Score explanation](docs/phase-2-explanation.png) · [Reassignment](docs/phase-2-replacement.png) · [Mobile draft](docs/phase-2-phone.png)

## Project layout

| Location | Responsibility |
| --- | --- |
| `frontend/src` | Nine React and TypeScript pages, typed API calls, TanStack Query, maps, forms and charts |
| `frontend/src/data/scenario.json` | Shared synthetic input for seeding, tests and the offline preview |
| `backend/app/repositories` | SQLite transaction and repository boundaries |
| `backend/app/routes` and `backend/app/models` | FastAPI endpoints and Pydantic validation |
| `backend/app/services` | Scoring, OR-Tools optimization, plan lifecycle, inventory, reassignment, metrics and integration interfaces |
| `backend/tests` and `frontend/tests` | API, concurrency, restart, browser and responsive-layout checks |

## Verification

From `backend` run the Python suite. The restart test launches a temporary API process twice.

~~~powershell
.\.venv\Scripts\python.exe -m pytest -q
~~~

From `frontend` run the unit, build and browser checks. The build includes `tsc --noEmit`. Playwright uses installed Chrome by default. Set `$env:BROWSER_CHANNEL='msedge'` to use Edge. The connected suite uses its own temporary SQLite file, port 8014 for FastAPI and port 5184 for Vite. The offline regression suite uses port 5175.

~~~powershell
npm test
npm run build
npm run test:e2e
npm run test:live
~~~

## Demo limits

Keep the services on localhost and use fictional data. The coordinator header simulates a role and provides no identity verification. Priority is a decision aid based on synthetic weather and configurable assumptions. Distances are straight-line estimates. OpenStreetMap tiles need internet access and the app also includes a schematic. Intake handles the three sample messages with local rules and supports manual entry. Audio validation is local. No cloud resources were provisioned. Live extraction, transcription, weather, notifications and AWS persistence remain future work.
