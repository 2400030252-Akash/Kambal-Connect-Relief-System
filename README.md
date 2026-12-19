# Kambal Connect

**Right Supplies. Right People. Right Time.**

Kambal Connect is a serverless winter relief operations platform that turns multilingual shelter requests into explainable warehouse reservations and resilient volunteer deliveries. Built for the AWS Winter Hackathon on **AWS Mumbai (`ap-south-1`)** using a fictional Delhi NCR network of **8 shelters**, **3 supply depots**, and **5 volunteers** (initially **390 blankets needed**, **300 available**, **90 projected shortage**, and **45 delivered**).

- **Live HTTPS Website:** [https://main.d2uy84v4t97sx1.amplifyapp.com](https://main.d2uy84v4t97sx1.amplifyapp.com) *(AWS Amplify Hosting, `main` branch, runs independently of any workstation)*
- **Authenticated HTTP API:** `https://a8jlamud6j.execute-api.ap-south-1.amazonaws.com` *(API Gateway HTTP API v2, Cognito JWT)*
- **Hackathon Submission Pack:** [Demo script, slides, 20 judge Q&As & checklist](docs/HACKATHON_SUBMISSION.md)

[Architecture](docs/AWS_ARCHITECTURE.md) · [Phase 3 Handoff](docs/PHASE_3_HANDOFF.md) · [Deployment Guide](docs/AWS_DEPLOYMENT.md) · [Costs & Cleanup](docs/AWS_COST_AND_CLEANUP.md) · [AI Integration](docs/AI_INTEGRATION.md) · [Allocation Engine](docs/ALLOCATION_ENGINE.md) · [IAM Review](docs/AWS_IAM_REVIEW.md)

> **Honest Disclosures:** All operational records are **synthetic Delhi NCR demonstration data**. **Amazon Bedrock** (`google.gemma-3-12b-it`) is configured and authorized but **runs in fallback mode** because all 32 checked model-specific inference quotas in `ap-south-1` are `0.0` (`Adjustable: False` on Gemma 3 and GPT-OSS). **Amazon Transcribe** is disabled (`SubscriptionRequiredException`). **Weather data** defaults to a simulated three-day forecast until manually refreshed via Open-Meteo.

![Smart Allocation showing a calculated draft](docs/phase-2-draft.png)

## Problem & Solution

During severe winter cold waves, grassroots relief networks often juggle unstructured multilingual requests (English, Hindi, Telugu) across chat threads and spreadsheets—risking miscounted demand, inequitable distribution, double-claimed trips, and stranded loads when volunteers cancel.

Kambal Connect unifies:

1. **Multilingual Request Intake & Human Confirmation Gate** — Editable structured previews in English, Hindi, and Telugu (Bedrock Converse when quota permits, explicitly labeled local rule-based samples or manual entry in fallback mode). Mandatory human confirmation before saving any request.
2. **Explainable Multi-Factor Scoring** — Transparent 0–100 priority score combining shortage, vulnerability (children & elderly), overnight temperature, and wait time.
3. **OR-Tools CP-SAT Multi-Warehouse Optimization** — Optimal allocation across depots respecting stock, volunteer capacity, and trip limits (`≤ 5` sequential trips per volunteer), verified in **697 ms** on Linux Python 3.12 Lambda.
4. **Atomic Volunteer Claim Locking** — DynamoDB `TransactWriteItems` optimistic revision lock prevents double-booking (live test: concurrent claims returned **`200`** and **`409`**).
5. **Event-Driven Cancellation Reassignment** — Durable transactional outbox (`OUT#<rev>`) + custom EventBridge bus (`VolunteerCancelled`) + idempotent Worker Lambda reassigned a cancelled trip in **198 ms** while retaining warehouse reservations. A 5-minute scheduled rule handles recovery.
6. **Cold-Weather Preparedness** — Manual live refresh from [Open-Meteo](https://open-meteo.com/) for overnight lows (18:00–06:00 IST) plus a 3°C cold-wave review-only planner that never silently dispatches supplies.
7. **Honest Impact Analytics** — Only completed blanket deliveries count toward people covered (one blanket per person); planned, reserved, assigned, and in-transit supplies are tracked separately.

## Architecture Overview

![Command Center desktop layout](docs/command-center-desktop.png)

```text
React + TypeScript SPA (AWS Amplify Hosting, HTTPS, ap-south-1)
  ├─ OAuth 2.0 Auth Code + PKCE (S256) ─► Amazon Cognito LITE (coordinator group)
  └─ Bearer access token ─► API Gateway HTTP API v2 (JWT Authorizer, GET/POST/PATCH, CORS 204)
                               └─► Lambda Api (Python 3.12, Mangum + FastAPI + OR-Tools CP-SAT)
                                     ├─ TransactWriteItems ─► DynamoDB (STATE + OUT#<rev> + USAGE#YYYY-MM-DD)
                                     ├─ Converse (fallback) ─► Amazon Bedrock (google.gemma-3-12b-it, 0.0 quota)
                                     ├─ Live refresh ───────► Open-Meteo (simulated until refreshed)
                                     └─ PutEvents ──────────► EventBridge custom bus (VolunteerCancelled)
                                                                └─► Lambda Worker (idempotent replan, 198 ms)
                                                                      ▲
                                                                      └─ 5-min recovery rule (default bus)
CloudWatch Logs (7-day retention, X-Correlation-Id) · S3 artifact bucket (30-day expiry) · AWS Budgets ($70)
```

See the full Mermaid diagram, data contract, and recovery design in [AWS_ARCHITECTURE.md](docs/AWS_ARCHITECTURE.md).

## AWS Services Used

| Service | Purpose | Verified Status |
| --- | --- | --- |
| AWS Amplify Hosting | Static HTTPS hosting (`main` branch, SPA HTTP `200` rewrite) | Live (`SUCCEED`) |
| Amazon Cognito (`LITE`) | Admin-only coordinator user pool, PKCE (`S256`), `coordinator` group | Live (browser login verified) |
| API Gateway HTTP API v2 | JWT authorizer, `GET`/`POST`/`PATCH` routes, `OPTIONS` CORS `204`, throttles | Live (`401` on unauth/spoof) |
| AWS Lambda (Python 3.12) | `Api` (FastAPI + OR-Tools) & `Worker` (EventBridge replanning) | Live (`7–15 ms` warm / `697 ms` solve) |
| Amazon DynamoDB | On-demand `STATE` + `OUT#<rev>` outbox + `USAGE#YYYY-MM-DD` quotas | Live (`200`/`409` concurrency) |
| Amazon EventBridge | Custom `VolunteerCancelled` bus + 5-min recovery schedule | Live (`198 ms` reassignment) |
| CloudWatch Logs | Correlation-ID tracing across API → EventBridge → Worker (7-day TTL) | Live |
| Amazon S3 | Private encrypted Lambda ZIP artifact bucket (30-day expiry) | Live |
| IAM & CloudFormation | 3 scoped stacks (`artifacts`, app, `iam`), `LeadingKeys=demo` runtime policies | Live |
| AWS Budgets | Notification-only `$70` 7-day budget (`>$20/$40/$60/$70` alerts) | Verified `HEALTHY` |
| Amazon Bedrock | `google.gemma-3-12b-it` Converse integration | Fallback (`0.0` RPM/TPM quota) |
| Amazon Transcribe | Optional batch audio transcription | Disabled (`SubscriptionRequiredException`) |

## Three-Minute Demo Flow

See the full timed script and talking points in [HACKATHON_SUBMISSION.md](docs/HACKATHON_SUBMISSION.md#5-three-minute-live-hackathon-demonstration-script):

1. **Command Center** — Live AWS badge, 6 KPIs, synthetic Delhi NCR Leaflet map, critical alerts, dispatch progress strip.
2. **AI Request Intake** — Telugu sample extraction (clearly labeled local rule-based fallback), editable preview, human confirmation checkbox.
3. **Smart Allocation** — Optimal OR-Tools CP-SAT plan (`300` allocated / `90` unmet), explainable 0–100 score breakdown, Telugu/Hindi/English `Calculated facts` summaries.
4. **Volunteer Operations** — EventBridge reassignment banner (`Diya Rao → Kabir Joshi`), one-active-trip-per-volunteer rule, custody-review protection for in-transit cancellations.
5. **Weather Intelligence** — Refresh live Open-Meteo overnight lows or simulate a 3°C cold wave (review-only proposal, zero silent dispatch).
6. **Impact Analytics & Settings** — Honest coverage metrics, charts, semantic green/amber/grey integration status badges, disabled cloud reset.

## Verification & Cost Summary

- **Local suite:** `108` Python backend tests (`pytest`), `8` Vitest unit tests, `9` offline Playwright Chrome workflows, `8` connected SQLite Playwright Chrome workflows, plus TypeScript, Vite production build, Ruff, and `cfn-lint`.
- **Live AWS verification (`ap-south-1`):** HTTPS site & bundle check (zero `127.0.0.1` calls), SPA deep-link `200`, Cognito PKCE browser login & reload persistence, unauth/spoof/forged JWT `401`, cloud reset `403`, CORS `204`, Telugu intake persistence, OR-Tools solve (`697 ms`), competing DynamoDB claims (`200`/`409`), EventBridge cancellation reassignment (`198 ms`), completion analytics, atomic `USAGE#2026-12-19` counters, and Bedrock `503` / `Calculated facts` fallback.
- **Cost & plan:** `FREE` / `ACTIVE` plan through June 19, 2027 (**USD 160.0** remaining at verification; no upgrade). Pre-credit 7-day estimate is **USD 43.63** (`USD 6.23/day`). `$70` notification-only budget active. See [AWS_COST_AND_CLEANUP.md](docs/AWS_COST_AND_CLEANUP.md).

## Run Locally

Use two PowerShell terminals at the project root (Python 3.11+, Node.js 24, npm 11, Chrome):

```powershell
# Terminal 1: FastAPI + SQLite
Set-Location backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000

# Terminal 2: React + Vite dashboard
Set-Location frontend
npm ci
npm run dev
```

Open `http://127.0.0.1:5174/` (**SQLite demo** badge). For browser-only mode without the API, run `npm run dev:offline` on port `5175`. Copy [.env.example](.env.example) to `.env` if customizing local settings. No credentials are required locally; never commit `.env` or `cloud-output/`.

### Run Tests

```powershell
# Backend
Set-Location backend; .\.venv\Scripts\python.exe -m pytest -q

# Frontend unit, build, offline e2e, and connected SQLite e2e
Set-Location frontend
npm test
npm run build
npm run test:e2e
npm run test:live
```

## Project Layout

| Path | Responsibility |
| --- | --- |
| `frontend/src` | Nine React + TypeScript pages, Cognito PKCE client, TanStack Query, Leaflet map, Recharts |
| `frontend/src/data/scenario.json` | Shared synthetic Delhi NCR seed fixture |
| `backend/app/repositories` | `SQLiteStore` and `DynamoStore` (transactional outbox + optimistic locks) |
| `backend/app/routes` & `models` | FastAPI endpoints and Pydantic schemas |
| `backend/app/services` | Priority scoring, OR-Tools CP-SAT solver, replanning, EventBridge, Bedrock, Open-Meteo, rate limits |
| `infrastructure` | Native CloudFormation templates, Linux wheel packager, guarded deploy wrapper, cost calculator, smoke script |
| `docs` | Architecture, IAM review, cost/cleanup, Phase 1–3 handoffs, and hackathon submission pack |

## Known Limitations

- **Synthetic data only:** Fictional Delhi NCR shelters, coordinates, and volunteer records.
- **Bedrock in fallback mode:** `0.0` RPM/TPM quotas in `ap-south-1` (`Adjustable: False` on Gemma 3 and GPT-OSS); requires AWS Support quota review before live LLM extraction.
- **Transcribe disabled:** `SubscriptionRequiredException`; audio files stay local and are not uploaded.
- **Weather defaults to simulated** until manually refreshed via Open-Meteo.
- **Single-item DynamoDB aggregate:** Bounded to 380 KB compressed snapshot; `ResetEnabled=false` in cloud mode.
- **Straight-line distances:** Planning aid only (not road routing or official medical/weather advice).
- **Amplify default domain omits HSTS:** Custom domain + response headers policy recommended before any production pilot.
