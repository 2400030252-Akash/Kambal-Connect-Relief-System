# Kambal Connect

**Right Supplies. Right People. Right Time.**

Winter relief coordinators need to match shelters with warehouse stock and volunteer capacity. Kambal Connect brings incoming requests, stock counts, delivery assignments and impact reporting into one dashboard for an AWS Winter Hackathon demonstration.

Phase 1 uses a fictional Delhi network. Eight shelters need 390 more blankets. Three warehouses have 300 available, leaving a gap of 90. Five volunteers are registered and three shelters have critical shortages. All names, locations, contacts, weather and activity records are synthetic.

[Desktop dashboard](docs/command-center-desktop.png) · [Phone dashboard with fallback map](docs/command-center-mobile.png)

## Run locally

Tested with Node.js 24, npm 11, Python 3.11 and Chrome on Windows. The commands below use PowerShell from the `kambal-connect` directory. Use a separate terminal for each service. If dependencies are already installed, skip the installation lines.

### Frontend

```powershell
Set-Location frontend
npm ci
npm run dev
```

Open [Command Center](http://127.0.0.1:5174/). Vite uses port 5174. Stick to the same browser and origin to retain local edits. The UI runs independently of the API in Phase 1.

### Backend

```powershell
Set-Location backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

[GET /health](http://127.0.0.1:8000/health) reports process liveness. [OpenAPI documentation](http://127.0.0.1:8000/docs) is available locally. On macOS and Linux, use `python3` to create the environment and `.venv/bin/python` for subsequent commands.

### Environment

The defaults work without a configuration file. To override them, copy [.env.example](.env.example) to `.env` at the project root. The backend reads `KAMBAL_ENVIRONMENT`, `KAMBAL_ALLOWED_ORIGINS` (a JSON array of exact local origins) and `KAMBAL_AWS_REGION`. No credentials or AWS resources are required. Keep actual environment files out of source control.

## Demo walkthrough

1. Open **Command Center** and select the Yamuna Haven marker. Review its 65-blanket shortage, then open shelter details. The layers button switches between OpenStreetMap and a local schematic.
2. Open **AI Request Intake**, choose the English, Hindi or Telugu sample and extract it. Select Yamuna Haven, review the 60 people and 25 existing blankets, then confirm. Its shortage becomes 35 and network demand falls to 360. Unsupported text can be entered manually.
3. Use **Shelter Network** to add or edit a shelter, inspect request history, and switch between cards and a table. Use **Inventory Hub** to add warehouse supplies or replace stock totals. Check the transaction history.
4. Open **Settings** and reset the demo to restore the initial numbers. This also resets preferences. Check the integration panel.
5. Review the example plan in **Smart Allocation**. Open Details to see the rationale and adjust a planned quantity.
6. In **Volunteer Operations**, claim an assignment, cancel it and claim again. Start transit and mark it delivered. Compare the available warehouse stock and shelter need with **Impact Analytics**. Only completed deliveries increase coverage.
7. Check the synthetic three-day outlook in **Weather Intelligence**. Use Ctrl+K to find a record and refresh to check persistence.

## Implementation

| Directory | Contents |
| --- | --- |
| `frontend/src` | React, TypeScript, Vite, Tailwind CSS, React Router, Lucide, React Leaflet, Recharts, TanStack Query, Zod, pages and local services |
| `frontend/src/data/scenario.json` | Single shared scenario used by both test suites |
| `frontend/public` | Original logo, Delhi illustrations and fallback map |
| `frontend/tests` | Chrome workflow and responsive layout tests |
| `backend/app` | FastAPI, Pydantic, CORS, configuration, error handlers, repository contracts and a lazy Boto3 client factory |
| `backend/tests` | Pytest API and data contract tests |
| `infrastructure` | Reserved for future cloud definitions |
| `docs` | [Phase 1 handoff](docs/PHASE_1_HANDOFF.md) |

## Verification

From `frontend` run the following commands. Playwright uses installed Chrome by default and starts the development server if needed. For Edge, set `$env:BROWSER_CHANNEL='msedge'` before running the browser suite.

```powershell
npm run typecheck
npm test
npm run build
npm run test:e2e
```

From `backend` run the following command.

```powershell
.\.venv\Scripts\python.exe -m pytest -q
```

## Boundaries and next phases

Use fictional records only. The browser stores a versioned snapshot in localStorage. This demo has no authentication, shared database or distributed claim protection. OpenStreetMap tiles require internet access. The local schematic is approximate and unsuitable for navigation.

Extraction recognizes the three supplied messages deterministically. Audio is validated locally, with no upload or transcription. Planning uses editable example blanket assignments. Weather is synthetic. No AI inference, automatic reassignment, cloud writes or real-world dispatch occurs.

- **Phase 2** adds backend persistence, allocation, atomic claims and automatic replanning.
- **Phase 3** connects AWS services, Bedrock multilingual intake and weather automation.
- **Phase 4** covers deployment, expanded tests and demonstration preparation.
