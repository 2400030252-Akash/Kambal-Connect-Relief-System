# Kambal Connect · Hackathon Submission Package

**Right Supplies. Right People. Right Time.**

- **Live HTTPS Website:** https://main.d2uy84v4t97sx1.amplifyapp.com *(AWS Amplify Hosting, `ap-south-1`, operational independently of developer workstation)*
- **Authenticated API Endpoint:** `https://a8jlamud6j.execute-api.ap-south-1.amazonaws.com` *(API Gateway HTTP API v2, Cognito JWT)*
- **AWS Region:** Mumbai (`ap-south-1`)
- **Repository Docs:** [README](../README.md) · [Architecture](AWS_ARCHITECTURE.md) · [Phase 3 Handoff](PHASE_3_HANDOFF.md) · [Costs & Cleanup](AWS_COST_AND_CLEANUP.md) · [AI Integration](AI_INTEGRATION.md)

> **Mandatory Disclosures:** All shelter, warehouse, resident, and volunteer records in this demonstration are **synthetic Delhi NCR data**. **Amazon Bedrock** is configured and authorized (`google.gemma-3-12b-it`), but **operates in fallback mode** because all 32 checked model-specific inference quotas in `ap-south-1` are `0.0` (`Adjustable: False` on Gemma 3 and GPT-OSS). **Amazon Transcribe** is disabled (`SubscriptionRequiredException`). **Weather data** defaults to a simulated three-day forecast until manually refreshed via Open-Meteo. No real-world relief impact is claimed; all figures reflect synthetic demonstration scenarios.

---

## 1. Problem Statement

During severe North Indian winters, local relief networks coordinating shelters, donation depots, and volunteers rely on fragmented WhatsApp messages, phone calls, and spreadsheets across multiple languages (English, Hindi, Telugu). Coordinators face four compounding failures:

1. **Delayed & error-prone intake:** Unstructured multilingual requests mix resident counts, blankets on hand, and urgent needs, risking misallocation or double-counting.
2. **Unfair or infeasible manual distribution:** Without transparent scoring and multi-warehouse optimization, nearby shelters receive excess supplies while vulnerable, colder shelters go short, or trips exceed volunteer carrying capacity.
3. **Race conditions & silent double-booking:** Two volunteers claiming the same trip—or a volunteer cancelling before pickup—can strand supplies or deduct warehouse stock twice.
4. **Lack of auditable, cost-safe cloud operations:** Grassroots NGOs need an always-on, authenticated web tool that runs at near-zero idle cost on serverless infrastructure rather than expensive 24/7 servers.

## 2. Solution Overview

**Kambal Connect** is a serverless, human-in-the-loop winter relief operations platform built on AWS (`ap-south-1`) with a React + TypeScript coordinator dashboard and a Python FastAPI + OR-Tools CP-SAT backend. It connects **multilingual request intake**, **explainable priority scoring**, **multi-warehouse constrained allocation**, **atomic volunteer claim locking**, **event-driven cancellation reassignment**, **cold-weather preparedness planning**, and **honest impact analytics** into a single authenticated web application.

## 3. Innovation Highlights

- **Deterministic Optimization + Human-in-the-Loop AI:** AI (Bedrock Converse when quota permits, labeled rule-based fallback otherwise) *never* dispatches supplies or modifies inventory directly. Every extracted request passes Pydantic schema validation, source-number grounding, and mandatory coordinator confirmation. Allocation uses **Google OR-Tools CP-SAT**, guaranteeing optimal multi-stage assignments respecting warehouse stock, volunteer capacity, and trip limits (`≤ 5` sequential trips per volunteer).
- **Explainable Multi-Factor Scoring:** Every shelter receives a transparent 0–100 priority score combining shortage, vulnerability (children & elderly), overnight temperature, and waiting time—with per-factor point breakdowns visible inside the UI.
- **Transactional Outbox & Async EventBridge Reassignment:** Using a single `DynamoDB TransactWriteItems` call, each operational commit atomically updates `STATE` under an optimistic revision lock (`rev = :old`) and writes a durable `OUT#<rev>` event batch. A custom EventBridge bus routes only `VolunteerCancelled` events to an idempotent Worker Lambda—re-ranking eligible replacements in **~198 ms** while retaining warehouse reservations. A 5-minute scheduled recovery rule flushes any delayed outbox entries.
- **Honest Zero-Trust AI Grounding:** Read-only *Ask Kambal* and allocation summaries restrict the model strictly to selecting verified integer indices from server-calculated facts—making numeric hallucination structurally impossible. When Bedrock quotas are zero, the exact same server-calculated facts serve cleanly as the fallback.
- **Defense-in-Depth Security & Cost Guardrails:** Cognito LITE OAuth 2.0 Authorization Code + PKCE (`S256`), API Gateway JWT validation, Lambda `token_use == "access"` + `coordinator` group checks, explicit `GET`/`POST`/`PATCH` routes (CORS preflight `204` without JWT bypass), least-privilege IAM roles scoped with `dynamodb:LeadingKeys`, disabled cloud reset, per-UTC-day atomic DynamoDB usage quotas (`USAGE#YYYY-MM-DD`), API Gateway throttling (`3 rps` default, `1 rps` AI), 7-day log retention, and a `$70` notification-only AWS Budget.

## 4. AWS Services Explained

| AWS Service | Role in Kambal Connect | Verified Live Status |
| --- | --- | --- |
| **AWS Amplify Hosting** | Serves the compiled React/Vite SPA over HTTPS with SPA deep-link rewrite (`200`), independent of the developer laptop. | **Live** (`main` branch, job `1`, `SUCCEED`) |
| **Amazon Cognito (`LITE`)** | Admin-only coordinator user pool (self-registration disabled), `coordinator` group, Hosted UI with OAuth 2.0 Authorization Code + PKCE (`S256`). | **Live** (end-to-end browser login verified) |
| **API Gateway HTTP API v2** | Public HTTPS ingress, Cognito JWT authorizer, explicit `GET`/`POST`/`PATCH` routes, native `OPTIONS` CORS (`204`), throttling (`3/8`, AI `1/3`). | **Live** (unauth/spoof/forged JWT → `401`) |
| **AWS Lambda (Python 3.12)** | Two functions: `Api` (FastAPI + Mangum + OR-Tools CP-SAT, 1536 MB, 28s) and `Worker` (idempotent EventBridge replanning handler). | **Live** (`Api` warm `7–15 ms`, OR-Tools `697 ms`, `Worker` `62 ms`) |
| **Amazon DynamoDB** | On-demand (`PAY_PER_REQUEST`) single-table namespace storing versioned `STATE`, durable `OUT#<rev>` outbox batches, and `USAGE#YYYY-MM-DD` counters with `TransactWriteItems` optimistic locking. | **Live** (competing claims verified `200`/`409`) |
| **Amazon EventBridge** | Custom bus `kambal-connect-hackathon-operations` routing `VolunteerCancelled` to Worker Lambda + 5-minute default-bus recovery rule. | **Live** (`198 ms` Worker reassignment verified) |
| **Amazon CloudWatch Logs** | Structured request/replan logging with `X-Correlation-Id` tracing across API Gateway → Lambda → EventBridge → Worker, 7-day retention. | **Live** (matching correlation IDs verified) |
| **Amazon S3** | Private encrypted artifact bucket storing the 57.4 MB Linux x86_64 Lambda deployment package with 30-day lifecycle expiry. | **Live** (`CREATE_COMPLETE`) |
| **AWS IAM & CloudFormation** | Three dedicated stacks (`artifacts`, app, `iam`) with scoped execution roles (`LeadingKeys=demo`, single bus, single model ARN). | **Live** (`CREATE_COMPLETE` / `UPDATE_COMPLETE`) |
| **AWS Budgets** | Notification-only `$70` 7-day custom cost budget with 4 absolute thresholds (`>$20/$40/$60/$70`), credits excluded. | **Verified `HEALTHY`** (`$0.00` spent at check) |
| **Amazon Bedrock** | Configured via Converse API (`google.gemma-3-12b-it`, Mumbai) for structured intake and fact-index selection. | **Fallback mode** (`0.0` model RPM/TPM quota in `ap-south-1`; API returns honest `503` / `Calculated facts`) |
| **Amazon Transcribe** | Optional batch audio transcription (`en-IN`/`hi-IN`/`te-IN`). | **Disabled** (`SubscriptionRequiredException`) |

---

## 5. Three-Minute Live Hackathon Demonstration Script

> **Pre-demo check (30 seconds before presenting):** Open `https://main.d2uy84v4t97sx1.amplifyapp.com` in an incognito window, sign in once via Cognito Hosted UI, and verify `AWS demo` badge appears in the top bar. Mention upfront that **all records are synthetic Delhi NCR data** and **Bedrock is running in disclosed fallback mode due to `0.0` account inference quotas**.

| Time | Screen | Actions & Talking Points |
| --- | --- | --- |
| **0:00–0:25** | **Command Center** | Introduce **Kambal Connect**: *"Right Supplies. Right People. Right Time."* Show the live AWS badge, **6 KPI cards** (need, available, shortage, active shelters, volunteers, critical shelters), interactive **Leaflet shelter map** (synthetic Delhi NCR markers), **Critical alerts**, **Delhi weather**, and **Dispatch strip**. Point out: *"This runs 100% serverless on AWS Mumbai—zero servers, live when my laptop is off, protected by Cognito PKCE + API Gateway JWT."* |
| **0:25–0:55** | **AI Request Intake** | Switch language to **Telugu** → click **Telugu** sample. Point out the honest banner: *Amazon Bedrock is configured in fallback mode because this account's Mumbai model quota is `0.0`, and Transcribe is disabled.* Click **Extract request** (explicitly labeled *Local sample · Rule-based extraction*) → show structured preview, edit any field, note the **mandatory confirmation checkbox** (*"AI never dispatches supplies without human sign-off"*). |
| **0:55–1:30** | **Smart Allocation** | Open the confirmed **OR-Tools CP-SAT** plan (`300` blankets allocated, `90` unmet, `12` trips, *"All optimization stages reached an optimum"*). Open **Details** on a shelter row to show the **explainable 0–100 priority score breakdown**, straight-line depot distance, and **Summary language** selector (**Telugu / Hindi / English**) demonstrating server-grounded **`Calculated facts`** summaries that cannot hallucinate numbers. |
| **1:30–2:15** | **Volunteer Operations** | Point to the blue **Last replanning event · Reassigned** banner (*`Diya Rao → Kabir Joshi`*, triggered asynchronously via **EventBridge** custom bus + **Worker Lambda** in under 200 ms, retaining all 300 reserved blankets!). Optionally note: *"Our live cloud test fired two simultaneous volunteer claims against DynamoDB `TransactWriteItems`—exactly one got HTTP `200`, the other got HTTP `409`."* Show an available assignment row and explain one-active-trip-per-volunteer enforcement. |
| **2:15–2:40** | **Weather Intelligence** | Show **Simulated** forecast source, click **Refresh weather** (if internet is open) to pull live **Open-Meteo** overnight lows—or toggle **Simulate 3°C cold wave → Generate preparedness plan**. Highlight: *"Review-only proposal—never silently reserves or dispatches stock."* |
| **2:40–3:00** | **Impact Analytics + Settings** | Show **Impact Analytics** (*only completed deliveries count toward people covered*: `50` covered, `295` confirmed reserved, `90` shortfall, `100%` reassignment success, `Allocation vs. demand` bar chart, donuts). Open **Settings → Integrations** showing live green verified badges (`DynamoDB`, `EventBridge`, `Lambda`), amber (`Bedrock`, `Weather`), grey (`Transcribe`), and disabled cloud reset. Close on **cost & security**: Free Plan unchanged (`$160` credits remaining), `$43.63` 7-day pre-credit estimate, `$70` budget alerts, scoped IAM roles. |

---

## 6. Presentation Slide Outline (10 Slides)

1. **Title:** Kambal Connect — *Right Supplies. Right People. Right Time.* (Live URL + AWS Winter Hackathon)
2. **The Problem:** Multilingual intake chaos, unfair manual distribution, double-claimed trips, silent cancellations, high ops cost.
3. **Our Solution:** End-to-end human-in-the-loop winter relief command center (9 responsive pages on AWS Mumbai).
4. **Architecture Diagram:** Embed the Mermaid diagram from [AWS_ARCHITECTURE.md](AWS_ARCHITECTURE.md) (Amplify → Cognito PKCE → API Gateway HTTP API → Lambda/OR-Tools → DynamoDB transactional outbox → EventBridge → Worker Lambda → CloudWatch).
5. **Explainable Priority & OR-Tools CP-SAT:** 4-factor 0–100 score + multi-warehouse capacity-constrained optimization (optimal in `697 ms` on Lambda).
6. **Concurrency & Event-Driven Resilience:** `TransactWriteItems` (`200`/`409` verified) + durable `OUT#<rev>` outbox + EventBridge `VolunteerCancelled` reassignment (`198 ms` Worker execution) + 5-min recovery rule.
7. **Responsible AI & Honest Fallbacks:** Strict Pydantic + source grounding + mandatory human confirmation + index-only *Ask Kambal* / summaries. Transparent disclosure of `0.0` Bedrock quotas & disabled Transcribe.
8. **Security & Cost Engineering:** Cognito LITE PKCE, JWT + group guard, explicit `GET`/`POST`/`PATCH` routes (CORS `204`), `LeadingKeys=demo` IAM scoping, daily DynamoDB rate limits, `$43.63` 7-day pre-credit estimate, `$70` budget alerts.
9. **Live Verification Scorecard:** Actual numbers from Phase 3 & 4 (132+ local checks + all live AWS checks, response latencies, mobile/desktop a11y audit).
10. **What's Next (Post-Hackathon):** AWS Support Bedrock quota activation, HSTS response headers, DynamoDB entity partitioning for multi-city scale, Transcribe voice intake once enabled, NGO field pilot with privacy review.

---

## 7. Twenty Potential Hackathon Judge Questions & Answers

1. **What real-world problem does Kambal Connect solve?**
   Fragmented winter relief coordination across shelters, depots, and volunteers—preventing miscounted multilingual requests, unfair manual dispatch, double-claimed trips, and stranded loads when volunteers cancel.
2. **Why did you use AWS instead of a single VM or local script?**
   Relief spikes happen overnight during cold waves, while budgets are tiny. Serverless AWS (`Amplify`, `API Gateway`, `Lambda`, `DynamoDB PAY_PER_REQUEST`, `EventBridge`) scales to zero when idle, stays live 24/7 independent of any laptop, and estimates **$43.63** pre-credits for a 7-day run.
3. **Is Amazon Bedrock actually generating responses in your live demo?**
   No—we disclose this honestly. `google.gemma-3-12b-it` is authorized in `ap-south-1`, and IAM allows `bedrock:InvokeModel`, **but AWS Service Quotas show `0.0` RPM/TPM (`Adjustable: False`)** across all 32 checked model-specific quotas in this Free Plan account. Our API cleanly returns HTTP `503` on `/api/ai/extract` and deterministic `Calculated facts` on `/api/ai/ask` and `/api/ai/explain`.
4. **How do you prevent AI hallucinations from dispatching the wrong supplies?**
   Three layers: (1) Pydantic schema validation + regex checks verifying extracted integers appear verbatim in the source message; (2) mandatory coordinator review and confirmation checkbox before any write; (3) *Ask Kambal* and summaries only let the model choose integer indices from server-calculated facts—it can never invent numbers or call tools.
5. **Why OR-Tools CP-SAT instead of letting an LLM assign blankets?**
   Resource allocation under scarcity is a constrained mathematical optimization problem, not text generation. OR-Tools CP-SAT guarantees reproducible, globally optimal assignments across warehouses, shelter priority scores, volunteer capacities, and trip limits (`≤ 5` trips/volunteer)—verified in **697 ms** on Lambda.
6. **How do you prevent two volunteers from claiming the same delivery?**
   `DynamoStore.edit()` executes a `TransactWriteItems` conditional put requiring `rev = :old` and inserts the outbox record with `attribute_not_exists(pk)`. In our live AWS concurrency test (`VOL-01` vs `VOL-02` simultaneously), **one succeeded (`200`) and the other received HTTP `409`**.
7. **What happens if EventBridge fails right after DynamoDB commits a cancellation?**
   We use the **transactional outbox pattern**: the cancellation and `OUT#<rev>` event batch commit atomically in one DynamoDB transaction. If `PutEvents` fails afterward, the write is never rolled back and the **5-minute EventBridge scheduled recovery rule** invokes the Worker Lambda to flush pending `OUT#` items and retry unacknowledged cancellations.
8. **What happens if an event is delivered twice?**
   The Worker Lambda checks `processed` event IDs, scenario `epoch`, `pending` map, and delivery `version` before committing—making event handling idempotent so duplicate or stale events cannot double-reassign or overwrite a completed delivery.
9. **How fast was your real EventBridge cancellation reassignment on AWS?**
   In our live trace (`IpNFHg8shcwEPMg=`), the API committed cancellation at `17:42:56.369Z`, and EventBridge invoked the Worker Lambda which logged `Reassigned` at `17:42:56.567Z`—**198 ms** end-to-end (`62 ms` execution, `224 MB` memory).
10. **What if a volunteer cancels *after* pickup (in transit)?**
    It does **not** automatically reassign or release stock. It marks the trip `Review required` so a coordinator explicitly verifies custody (`delivered` or `returned`) with a recorded reason.
11. **Why is your DynamoDB table designed as a single compressed snapshot?**
    For a bounded hackathon scenario (under 380 KB compressed), one strongly consistent `GetItem` + conditional `TransactWriteItems` gives exact serializability across all shelters, depots, and volunteers with zero table scans or GSIs. We explicitly document that multi-city production scale would require entity-partitioned items, GSIs, and archival.
12. **How did you secure authentication and authorization?**
    Cognito `LITE` with `AllowAdminCreateUserOnly: true` (no self-signup), `coordinator` group, Hosted UI with **OAuth 2.0 Authorization Code + PKCE (`S256`)**, in-memory access tokens (never localStorage), API Gateway JWT validation, and FastAPI middleware verifying `token_use == "access"` and `coordinator` group membership. Local `X-Demo-Role` headers are rejected with **HTTP `401`**.
13. **What security issue did you catch during deployment, and how did you fix it?**
    Originally `ANY /{proxy+}` with JWT auth caught browser `OPTIONS` CORS preflights and returned `401`, blocking Chrome. We replaced it with explicit JWT-protected `GET /{proxy+}`, `POST /{proxy+}`, and `PATCH /{proxy+}` routes so HTTP API v2 handles preflights natively with HTTP `204`—tightening allowed methods while eliminating unnecessary Lambda calls.
14. **How do you keep AWS costs under control during a 7-day hackathon run?**
    Multi-layered: `PAY_PER_REQUEST` DynamoDB, zero NAT/EC2/RDS, 7-day CloudWatch retention, 30-day S3 expiry, API Gateway throttling (`3 rps` default, `1 rps` AI), **atomic DynamoDB daily quotas** (`USAGE#YYYY-MM-DD`: 10,000 requests, 100 AI, 400 writes, 60 plans, 48 weather refreshes/day), and a `$70` notification-only AWS Budget with 4 alert thresholds (`>$20/$40/$60/$70`).
15. **What does the 7-day deployment cost?**
    Pre-credit planning estimate is **$6.23/day ($43.63 total for 7 days)**; actual spend checked before final IAM update was **$0.00**, with **$160.0 in Free Tier credits remaining** (plan expires June 19, 2027).
16. **Why did you skip Step Functions, SNS, and S3 audio?**
    A single EventBridge custom rule + idempotent Worker Lambda + in-app event log satisfied cancellation reassignment in 198 ms without Step Functions overhead. Transcribe returned `SubscriptionRequiredException` on this account, so we omitted audio buckets and jobs rather than upgrading or adding dead infrastructure.
17. **Does your weather feature work live or is it fake?**
    It defaults to an explicitly labeled **Simulated** forecast until manually refreshed; clicking **Refresh weather** calls the live **Open-Meteo** API for the eight synthetic Delhi coordinates, caches results for 60 minutes, computes overnight lows (18:00–06:00 IST), and feeds those into priority scores. Preparedness reviews never silently dispatch supplies.
18. **How is the Amplify frontend hosted and does it survive your laptop shutting down?**
    Compiled static assets (`frontend/dist`) are deployed directly to AWS Amplify Hosting (`main` branch) over HTTPS, calling API Gateway + Cognito Hosted UI directly. Zero `127.0.0.1` calls exist, verified by headless Chrome (`noLocalTraffic: true`).
19. **Why does `KambalGateway` include `apigateway:TagResource` when Access Analyzer flags it?**
    A documented AWS discrepancy: API Gateway's Service Authorization Reference omits `TagResource`/`UntagResource`, so Access Analyzer returns `INVALID_ACTION` and `cfn-lint` emits `W3037`, yet Mumbai's CloudFormation registry schema and live `CreateStage` runtime explicitly require `apigateway:TagResource` (even without resource-level `Tags`, due to `aws:cloudformation:*` system tags). We scoped it strictly to this single API's stages (`apis/a8jlamud6j/stages*`) after administrator review.
20. **What would you build next before piloting with a real NGO?**
    (1) AWS Support quota increase for Bedrock in `ap-south-1` and multilingual accuracy benchmarking with human reviewers; (2) partition DynamoDB by entity/history for multi-city scale; (3) enable HSTS / security response headers and a custom domain on Amplify; (4) complete a privacy/data-protection review for real shelter coordinates and personal data; (5) add road-network routing instead of straight-line distances.

---

## 8. Final Hackathon Submission Checklist

- [x] **Live public HTTPS URL operational independently of laptop:** `https://main.d2uy84v4t97sx1.amplifyapp.com` (Amplify job `3`, `SUCCEED`, bundle `index-CXiJey3C.js`)
- [x] **Authentication & access control verified:** Cognito PKCE (`S256`), unauth/spoof/forged JWT → `401`, cloud reset → `403`, CORS preflight → `204`
- [x] **SPA deep-link routing verified:** `/`, `/allocation`, `/intake`, `/weather`, `/settings` return HTTP `200`, and `/weather` → Cognito SSO → `/weather` (`Weather Intelligence`) renders directly via `popstate` sync
- [x] **Core cloud workflows verified live:** Telugu intake persistence, OR-Tools CP-SAT optimal plan (`697 ms`), competing DynamoDB claims (`200`/`409`), EventBridge Worker reassignment (`198 ms`), completion persistence across reload, atomic `USAGE#YYYY-MM-DD` counters, and live **Open-Meteo** weather refresh (`13.2°C`, overnight low `8.4°C`, `Open-Meteo · Cached`, dynamically re-scoring shelter priorities on the map)
- [x] **Local regression suite passed:** `133` tests (`108` pytest, `8` Vitest, `9` offline Playwright, `8` connected SQLite Playwright), TypeScript, and Vite build
- [x] **UI/UX, responsiveness & accessibility audited:** All 9 pages verified on desktop (`1440×900`) and mobile (`390×844`) — zero horizontal overflow, `1` `<h1>` per page, `0` missing `alt`, `0` unlabeled controls, polished semantic integration badges, clean weather credits
- [x] **Honest disclosures in UI & docs:** Synthetic data, Bedrock fallback mode (`0.0` quotas), Transcribe disabled, Weather defaults to simulated until refreshed
- [x] **Cost & budget controls active:** Free Plan unchanged (`USD 160.0` remaining), `$70` budget verified `HEALTHY`, 7-day pre-credit estimate `$43.63`, cleanup plan documented
- [x] **No secrets in repo or chat:** `cloud-output/` gitignored, `coordinator.local.json` user-only ACL, zero AWS keys or tokens committed
- [ ] **Organizer submission form fields (manual by team):** Paste live URL, repo link, demo video/screenshots, team member names, and note demo coordinator access privately per hackathon rules (do **not** post passwords publicly).
- [ ] **Post-event cleanup (`≥ 2026-12-26T17:42:58Z`):** Delete `kambal-connect-hackathon`, then `kambal-connect-hackathon-artifacts`, then `kambal-connect-hackathon-iam` last with owner approval.
