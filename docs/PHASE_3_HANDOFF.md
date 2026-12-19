# Phase 3 handoff · Kambal Connect

**Status · Phase 3 deployed and verified (with documented Bedrock zero-quota limitation).** The application stack, API Gateway JWT routes, Cognito coordinator auth, Amplify static hosting, DynamoDB persistence, EventBridge cancellation reassignment, and daily rate-limit controls are all live and verified in Mumbai (`ap-south-1`). The AWS Free Plan is unchanged (`FREE` / `ACTIVE`, expiring June 19, 2027, USD 160.0 remaining at verification). Phase 4 has not started.

[Local startup](../README.md) · [Architecture and event flow](AWS_ARCHITECTURE.md) · [AWS deployment](AWS_DEPLOYMENT.md) · [Costs and cleanup](AWS_COST_AND_CLEANUP.md) · [AI and voice](AI_INTEGRATION.md)

## Live endpoints

| Component | Status |
| --- | --- |
| Public HTTPS website (Amplify `main`) | [https://main.d2uy84v4t97sx1.amplifyapp.com](https://main.d2uy84v4t97sx1.amplifyapp.com) (job `1`, `SUCCEED`, runs independently of workstation) |
| Authenticated HTTP API (API Gateway v2) | `https://a8jlamud6j.execute-api.ap-south-1.amazonaws.com` (`$default` stage, `AutoDeploy: true`, JWT-protected `GET`/`POST`/`PATCH /{proxy+}` + `POST /api/ai/{method}`) |
| Region | Mumbai, `ap-south-1` |
| CloudFormation stacks | `kambal-connect-hackathon-artifacts` (`CREATE_COMPLETE`), `kambal-connect-hackathon` (`UPDATE_COMPLETE`), `kambal-connect-hackathon-iam` (`UPDATE_COMPLETE`) |
| Cognito coordinator pool | `LITE` tier, self-registration disabled, `coordinator` group, OAuth 2.0 Authorization Code + PKCE (`S256`). Synthetic demo coordinator enrolled; credentials kept privately outside Git. |
| Candidate Bedrock model | `google.gemma-3-12b-it` authorized in `ap-south-1`, **applied RPM/TPM quotas are `0.0` (`Adjustable: False`)** — returns HTTP 429 upstream / HTTP 503 throttled from API. Existing fallback retained. |
| Live DynamoDB state (post-verification) | `pk=demo`, `sk=STATE`, `rev=8`: 1 confirmed 300-blanket plan (`90` unmet), Telugu intake persisted, EventBridge cancellation reassigned (`1` replan), 1 five-blanket trip delivered (`demand=385`, `available=0`, `blanketReserved=295`, `covered=50`, `gap=90`). Zero pending outbox items. |
| Local React / FastAPI | Local SQLite mode remains available per [README](../README.md). |

## Key fixes applied during Phase 3 completion

1. **IAM policy updates (administrator-applied via CloudFormation):**
   - `Kambal-IAM-2.json`: Added `KambalCreateTags`, `KambalGateway`, `PublishAccess`, and `DemoChecks`.
   - `Kambal-IAM-3a-amplify.json`: Added `.../branches/main/deployments/*` to `PublishAccess` (Amplify's runtime `CreateDeployment` check diverges from SAR's `branches` resource definition).
   - `Kambal-IAM-3b-apigateway-tag.json`: Added `TagApiStage` (`apigateway:TagResource`, `apigateway:UntagResource` strictly on `apis/a8jlamud6j/stages` and `.../stages/*`) to `CloudFormationRole`'s `KambalGateway` inline policy after empirical testing confirmed CloudFormation propagates `aws:cloudformation:*` system tags onto `AWS::ApiGatewayV2::Stage` even when resource-level `Tags` is omitted. Disclosed SAR/Access Analyzer `INVALID_ACTION` and `cfn-lint` `W3037` discrepancy.
2. **HTTP API v2 CORS preflight fix ([template.yaml](../infrastructure/template.yaml)):** Replaced `ANY /{proxy+}` with explicit JWT-protected `GET /{proxy+}`, `POST /{proxy+}`, and `PATCH /{proxy+}` routes so unauthenticated browser `OPTIONS` preflights are handled natively by HTTP API v2 with HTTP `204` instead of returning HTTP `401`.
3. **Amplify SPA deep-link rewrite ([template.yaml](../infrastructure/template.yaml)):** Updated `CustomRules` to Amplify's official SPA regex returning HTTP `200` for `/allocation`, `/intake`, `/weather`, and other extensionless routes (replacing the `404-200` rule that produced `301` → `404`).

## Live AWS verification results (December 19, 2026)

| Cloud check | Observed outcome |
| --- | --- |
| Public HTTPS bundle | `GET /` HTTP `200` (`Kambal Connect`); `/assets/index-sJ8vs1mS.js` embeds exact `ApiUrl`, `AuthDomain`, and `ClientId`, zero `127.0.0.1` references. *(Two `localhost` literals appear only in React Router's internal `new URL(f, "http://localhost")` fallback helper.)* |
| SPA deep-link routing | `/`, `/allocation`, `/intake`, `/weather` all returned HTTP `200` with `index.html` and no redirect. |
| Cognito PKCE browser flow | Live headless Chrome opened the Amplify URL, redirected to Cognito Hosted UI (`S256`, `openid`), signed in, exchanged code (`POST /oauth2/token` HTTP `200`), stripped `?code=`, loaded real DynamoDB data (`mode: "AWS"`), navigated to Smart Allocation, and made **zero `localhost` / `127.0.0.1` requests**. |
| JWT & reset security | Unauthenticated `GET /api/state`, `POST /api/requests`, `PATCH /api/volunteers/VOL-01`, `POST /api/ai/extract`, `X-Demo-Role` header without JWT, and forged Bearer token all returned **HTTP `401`**. Authenticated `POST /api/demo/reset` returned **HTTP `403`** (`Cloud reset disabled.`). |
| CORS preflight | `OPTIONS` for allowed Amplify origin returned **HTTP `204`** with exact `Access-Control-Allow-Origin`; unauthorized origin returned HTTP `204` with no `Access-Control-Allow-Origin` header. |
| Daily rate-limit counters | DynamoDB `USAGE#2026-12-19` atomically recorded `requests`, `changes`, `inference`, and `plans` without mutating `STATE`. |
| Multilingual intake (Telugu) | Confirmed Telugu request for Muskaan Centre (`SH-006`, 60 residents, 25 held, 35 requested, High) persisted in DynamoDB. |
| OR-Tools on Linux Lambda | `PL-c67c37b5117a`: *"All optimization stages reached an optimum."*, `300` blankets allocated, `90` unmet, `8` trips, confirmed (`blanketReserved=300`). |
| Competing DynamoDB claims | Concurrent `VOL-01` vs `VOL-02` claims returned **`200` (`VOL-02`) and `409` (`VOL-01`)** via optimistic locking transaction. |
| EventBridge cancellation reassignment | Cancel returned `Replanning pending` (`EV-6b00ccb2ba52`); custom bus → Worker Lambda asynchronously reassigned `AL-f1ab2de8cbae` (`VOL-02` → `VOL-01`) in **1.72 s** with `blanketReserved=300` preserved and outbox item deleted. |
| Completion & reload persistence | Started and completed `AL-f1ab2de8cbae` (5 blankets): `covered=50`, `demand=385`, `blanketReserved=295`. Full browser reload confirmed `385`/`0`/`90`/`8`/`5`/`3` and `planCount=1`. |
| Bedrock HTTP 429 & fallback | Service Quotas confirmed only `L-E3F10727` (`Cross-Model Max Tokens Per Day` = `150M`) is non-zero; all 32 checked model-specific inference quotas in `ap-south-1` are `0.0` (non-adjustable for Gemma 3 4B/12B/27B and GPT-OSS 20B/120B). Live `POST /api/ai/extract` returned **HTTP `503`** (`Model throttled. Use manual entry or retry later.`). Live `POST /api/ai/ask` and Telugu `POST /api/ai/explain` fell back cleanly to **`Calculated facts`**. |

### Prior local verification suite (retained)

107 Python backend tests, 8 frontend Vitest tests, 9 offline Chrome workflows, and 8 connected SQLite Chrome workflows (132 total) passed prior to cloud deployment, alongside TypeScript, Vite build, Ruff, and `cfn-lint` checks.

## Cost, budget & cleanup

- **Seven-day estimate:** USD 43.63 pre-credits (see [cost and cleanup](AWS_COST_AND_CLEANUP.md)).
- **Account plan:** `FREE` / `ACTIVE` until `2027-06-19`, **USD 160.0 remaining** at final verification (unchanged; no upgrade performed).
- **Budget:** `kambal-connect-hackathon-seven-days` (`USD 70` limit, `2026-12-19 00:00 UTC` – `2026-12-27 00:00 UTC` exclusive, 4 notification thresholds `>20/40/60/70` USD) verified `HEALTHY` at `USD 0.00` spent prior to final IAM update (`budgets:ViewBudget` was intentionally omitted in `Kambal-IAM-2.json`).
- **Seven-day window start:** `2026-12-19T17:42:58Z` (UTC acceptance completion). Earliest scheduled cleanup: **168 hours later** (`2026-12-26T17:42:58Z`) with explicit owner approval, deleting `kambal-connect-hackathon`, then `kambal-connect-hackathon-artifacts`, then `kambal-connect-hackathon-iam` last.

## Remaining disclosed limitations

- **Amazon Bedrock inference unavailable on this account in `ap-south-1`:** All checked model-specific on-demand/cross-region quotas are `0.0` (`Adjustable: False` on Gemma 3 and GPT-OSS). Manual entry, labeled sample extraction, and deterministic `Calculated facts` explanations/Q&A remain active; live LLM extraction/summarization requires an AWS Support quota review (not upgrading the plan).
- **Amazon Transcribe disabled:** Returned `SubscriptionRequiredException`; audio bucket and voice jobs remain omitted.
- **Weather feed defaults to simulated:** Open-Meteo live refresh is manual on demand (`Weather: Simulated` by default until refreshed).
- **No HSTS header on default Amplify domain:** Standard Amplify Hosting default; custom domain / response headers policy would be a Phase 4 hardening item.
- **Single-item DynamoDB aggregate & demo state:** Bounded to 380 KB compressed snapshot; `ResetEnabled=false`, so the live table currently reflects the completed verification run (`rev=8`, 1 confirmed plan).
- **SAR vs. runtime `apigateway:TagResource` discrepancy:** `KambalGateway` includes `apigateway:TagResource` / `UntagResource` scoped strictly to `apis/a8jlamud6j/stages*`, manually approved despite Access Analyzer `INVALID_ACTION`.
- **Budget read access omitted from operator profile:** Re-check budget spend from the administrator billing console daily during the seven-day window.

Phase 3 deployment and verification are complete. Phase 4 has not started.
