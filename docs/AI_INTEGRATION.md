# AI integration and human review

**Verification status** · The regional catalog is reachable. AWS authorized the regional model and IAM simulation allowed invocation. The direct Telugu request and an eight-token retry both returned HTTP 429. Small checks on Gemma 3 4B and GPT-OSS 20B also returned HTTP 429 in Mumbai. CloudWatch recorded throttling. Verify the account’s applied quota before further tests. No generated answer has been verified. English, Hindi and Telugu tests use controlled responses. Voice uses synthetic test clips and service doubles. All AI paths remain optional in the local app.

## Intake

[The service](../backend/app/services/intelligence.py) sends the shelter message to Bedrock Runtime Converse only when `KAMBAL_MODEL_ID` is configured and a coordinator requests extraction. The proposed regional model is `google.gemma-3-12b-it`. The stack supplies the model as a parameter. Its presence in the catalog does not prove this account has invocation access or that accuracy meets the demonstration requirement. Validate all three samples with authorized inference before presenting it as working in the cloud.

`POST /api/ai/extract` accepts `message` and `language`. The language can be English, Hindi, Telugu or Auto Detect. The result includes the original text, a validated form, missing fields, confirmation flag and actual model ID. Token counts appear only if supplied by the provider. Requests are limited to 1,000 characters. In the frontend, select **AI Request Intake**, choose a sample or enter text and click **Extract with Amazon Bedrock**. If disabled, use **Extract request** for the three local samples, or **Enter manually**. Sample extraction is labeled explicitly.

| Model form field | Interpretation |
| --- | --- |
| `language` | Detected language checked against a manual selection |
| `shelterName`, `location` | Nullable text. Names and locations absent from the source are discarded. A coordinator selects a registered shelter. |
| `people`, `existing` | Optional whole resident and on-site blanket counts |
| `items` | Requested item category and positive quantity, at most one row per category |
| `urgency`, `notes` | Nullable. Unsupported urgency and text without source evidence are cleared. |

The extractor accepts only the Pydantic schema. It checks explicit numeric evidence, blanket arithmetic and duplicate items. Messages are treated as untrusted data. There are no model tools or write capabilities. A prompt can still mislead an extractor about the meaning of a number, and quantities expressed in words may need manual entry. A coordinator reviews and edits the fields, chooses urgency if absent, and explicitly confirms. Only **Submit request** sends the normal operational command. An original message is retained with the confirmed report. Only fictional demonstration data is permitted.

Bedrock uses a single SDK attempt per request, bounded connection and read timeouts, temperature zero and explicit output caps of 550 tokens for forms and 100 for fact selection. A model can reserve quota based on input plus the requested maximum output. Applied limits and peak usage were unavailable with this profile. Access denial, throttling, validation errors, timeouts, missing access and malformed outputs lead to an honest error or a labeled fallback. No model credentials enter the browser.

## Explanations and questions

`POST /api/ai/explain` accepts an allocation ID and language. The backend loads the saved decision including score, factors, demand, units, source stock, volunteer, distance and capacity. The model can select and order verified sentences in English, Hindi or Telugu. It cannot supply new numerical claims. This deliberately constrained summarization preserves the solver's facts. The detailed deterministic rationale remains visible. At most 128 summaries are cached per warm process using the decision inputs, model and language.

`POST /api/ai/ask` takes a read-only question. It retrieves current operational facts on the server and gives the model a numbered list. Only valid list indices are accepted. The model cannot issue SQL, initiate a dispatch, change a priority or invoke tools. If inference is disabled, a small intent matcher answers supported questions from the same facts. Ask about inventory, urgent needs, pending deliveries, cancellations, completed relief, colder conditions or a named shelter. Unsupported questions return an unavailable response where no matching fact is found. Coverage assumes one person per delivered blanket.

## Optional audio

The current account returned `SubscriptionRequiredException`. No bucket, external recording, job or transcript was created. Audio is excluded from the proposed deployment and price. The local form can still validate a file without uploading it.

With separate approval and verified access, the optional template condition adds private S3 storage, public access blocking, server-side encryption and a one-day expiration policy. Lifecycle expiration is asynchronous. The browser requests microphone permission only on **Record** or accepts a local file, decodes and converts it to mono 16 kHz PCM WAV, and requires synthetic-audio confirmation. The backend checks WAV structure, size, frames and a duration of 1–60 seconds before upload. The coordinator's authenticated request goes through FastAPI. No public upload URL or AWS credentials are needed.

`POST /api/voice` stores a randomly named clip and starts an asynchronous batch job. `GET /api/voice/{job}` checks ownership of the S3 input path before reading the result. The frontend polls at three-second intervals, up to 60 checks, and places a completed transcript into the editable message area. Extraction and approval remain separate actions. Failed jobs and unsupported recordings fall back to text. The code uses `en-IN`, `hi-IN` and `te-IN`. Recheck the [language table](https://docs.aws.amazon.com/transcribe/latest/dg/supported-languages.html) and [regional endpoint list](https://docs.aws.amazon.com/general/latest/gr/transcribe.html) before enabling audio.
