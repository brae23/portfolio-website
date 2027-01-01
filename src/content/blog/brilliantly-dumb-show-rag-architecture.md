---
title: "Building a Near-Zero-Cost Serverless RAG Archive for The Brilliantly Dumb Show"
description: "How I architected a hardened, speaker-attributed podcast search and streaming AI Q&A system on Cloudflare Pages, AWS Lambda, Neon pgvector, and local GPU ingestion—engineered to run for ~$0–$2/month in cloud compute."
pubDate: 2026-12-23
updatedDate: 2027-01-01
tags:
  - AWS
  - Cloudflare
  - RAG
  - Serverless
  - Terraform
  - pgvector
  - AI Engineering
readTime: "9 min read"
repoUrl: "https://github.com/brae23/brilliantly-dumb-show-tracker"
liveUrl: "https://bdshowarchive.com"
status: "Live in Production"
draft: false
---

<div class="tldr-box">
  <div class="tldr-label">Executive Summary</div>
  <p style="margin-bottom: 0.75rem;">
    I built an end-to-end Retrieval-Augmented Generation (RAG) archive for <em>The Brilliantly Dumb Show</em> podcast—now live at <a href="https://bdshowarchive.com" target="_blank" rel="noopener noreferrer">bdshowarchive.com</a>—so listeners, hosts, and producers can ask natural-language questions across years of episodes and get real-time, cited answers linked to the exact YouTube timestamp.
  </p>
  <p style="margin-bottom: 0;">
    The stack pairs an <strong>offline local GPU ingestion pipeline</strong> (WhisperX + Pyannote + hybrid semantic chunking) with a <strong>serverless serving layer</strong> (Cloudflare Pages + Pages Functions + Terraform-provisioned AWS Lambda Container with native SSE streaming) backed by <strong>Neon PostgreSQL (<code>pgvector</code>)</strong>—designed for near-zero monthly cloud compute costs and production-grade security guardrails.
  </p>
</div>

<div class="stats-grid">
  <div class="stat-card">
    <span class="stat-value">~$0–$2/mo</span>
    <span class="stat-label">Projected cloud compute (vs. ~$26–$30/mo ALB + Fargate)</span>
  </div>
  <div class="stat-card">
    <span class="stat-value">$0 GPU</span>
    <span class="stat-label">Cloud GPU spend via resumable local RTX 4060 ingestion</span>
  </div>
  <div class="stat-card">
    <span class="stat-value">Zero Re-Embed</span>
    <span class="stat-label">Speaker fixes update Neon via SQL without touching vectors</span>
  </div>
  <div class="stat-card">
    <span class="stat-value">79.0%</span>
    <span class="stat-label">Semantic split ratio (~192 avg tokens/chunk) from sweep tuning</span>
  </div>
</div>

## Why I Built This

If you listen to long-form, unscripted podcasts, you know the exact moment that inspired this project. Halfway through an episode of *The Brilliantly Dumb Show*, one of the hosts will pause and say something like: *"Wait—didn't Joe say the exact opposite a couple years ago?"*

Hundreds of hours of running jokes, sports and golf picks, recurring stories, and guest interviews live inside hour-plus YouTube videos—and they're effectively unsearchable:

- **YouTube search only indexes titles and descriptions**, not an offhand take 47 minutes into an episode from three years ago.
- **Auto-generated captions** lack speaker attribution, break awkwardly across thoughts, and can't synthesize context across multiple episodes.
- **Naive RAG prototypes** either bake speaker labels directly into embedded text (forcing expensive re-embedding every time diarization gets corrected) or run always-on cloud containers and GPUs that make no economic sense for a community archive.

I originally started this as a side project to get hands-on with RAG beyond toy notebooks, but I wanted to build something real enough that listeners—and even the hosts and producers themselves—could actually use it to pull receipts from podcast history in seconds.

At the same time, I am working toward my **AWS Certified Solutions Architect – Associate (SAA-C03)** and **AI Developer Professional** certifications (with formal exam studying paused until after the new year). Rather than letting those cloud and AI concepts sit in flashcard decks, I used this project to apply them end-to-end—and to push agentic AI coding tools (**Gemini Neon** and **Helium**, using the **Antigravity** harness) to see what it takes to ship a genuinely secure, scalable, low-cost cloud RAG system.

> **Live Update:** The archive is now live in production at **[bdshowarchive.com](https://bdshowarchive.com)**! I plan to follow up with real AWS billing, OpenAI spend, and latency telemetry after a few months of live traffic.

<!--
SCREENSHOT SLOT — Live Search UI & Example Q&A:
Once screenshots of real Q&A queries (e.g., a classic Joe contradiction or Mikey V Masters pick) are ready, drop them in `/public/blog/` and uncomment below:

![Search UI showing a streamed AI answer with inline citations and timestamped YouTube clips](/blog/bds-search-demo.webp)
-->

---

## System Architecture

The core architectural choice was splitting the system into **two completely decoupled halves** bridged by **Neon PostgreSQL with `pgvector`**:

1. **Offline Local GPU Ingestion (`services/ingestion`):** Runs asynchronously on a local RTX 4060 to transcribe, diarize, semantically chunk, embed, and resolve speakers across the YouTube catalog with zero cloud GPU costs.
2. **Serverless Serving Stack (`apps/web`, `services/query_api`, `infrastructure/`):** A **Cloudflare Pages** edge frontend hosting the static Astro site and an `/api/*` Pages Function proxy in front of a Terraform-managed **AWS Lambda** streaming FastAPI backend—all under one HTTPS origin that scales cleanly to zero when idle.

<div class="diagram-card">
<svg viewBox="0 0 820 448" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Architecture diagram showing offline local GPU ingestion feeding Neon pgvector and a serverless Cloudflare Pages and AWS Lambda serving stack">
  <defs>
    <linearGradient id="accentGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#6366f1" />
      <stop offset="50%" stop-color="#8b5cf6" />
      <stop offset="100%" stop-color="#ec4899" />
    </linearGradient>
    <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#8b5cf6" />
    </marker>
    <marker id="arrowMuted" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="currentColor" opacity="0.55" />
    </marker>
  </defs>
  <rect x="14" y="14" width="580" height="178" rx="14" fill="var(--secondary-accent)" fill-opacity="0.45" stroke="var(--card-border)" stroke-width="1.5" />
  <text x="30" y="38" fill="var(--text-muted)" font-family="Outfit, sans-serif" font-size="11.5" font-weight="700" letter-spacing="0.06em">OFFLINE LOCAL GPU INGESTION · $0 CLOUD GPU</text>
  <rect x="30" y="56" width="150" height="62" rx="10" fill="var(--background-color)" stroke="var(--card-border)" stroke-width="1.5" />
  <text x="105" y="82" text-anchor="middle" fill="var(--text-color)" font-family="Outfit, sans-serif" font-size="13" font-weight="700">YouTube Catalog</text>
  <text x="105" y="101" text-anchor="middle" fill="var(--text-muted)" font-family="Inter, sans-serif" font-size="11">yt-dlp · 376 eps</text>
  <line x1="180" y1="87" x2="210" y2="87" stroke="#8b5cf6" stroke-width="1.8" marker-end="url(#arrow)" />
  <rect x="214" y="56" width="174" height="62" rx="10" fill="var(--background-color)" stroke="var(--card-border)" stroke-width="1.5" />
  <text x="301" y="82" text-anchor="middle" fill="var(--text-color)" font-family="Outfit, sans-serif" font-size="13" font-weight="700">WhisperX + Pyannote</text>
  <text x="301" y="101" text-anchor="middle" fill="var(--text-muted)" font-family="Inter, sans-serif" font-size="11">RTX 4060 · CUDA fp16</text>
  <line x1="388" y1="87" x2="418" y2="87" stroke="#8b5cf6" stroke-width="1.8" marker-end="url(#arrow)" />
  <rect x="422" y="56" width="156" height="62" rx="10" fill="var(--background-color)" stroke="var(--card-border)" stroke-width="1.5" />
  <text x="500" y="82" text-anchor="middle" fill="var(--text-color)" font-family="Outfit, sans-serif" font-size="13" font-weight="700">Hybrid Chunker</text>
  <text x="500" y="101" text-anchor="middle" fill="var(--text-muted)" font-family="Inter, sans-serif" font-size="11">p95 · 400-tok cap</text>
  <path d="M 301 118 L 301 158 L 636 158" fill="none" stroke="var(--text-muted)" stroke-width="1.5" stroke-dasharray="5 4" marker-end="url(#arrowMuted)" />
  <rect x="334" y="144" width="248" height="24" rx="6" fill="var(--background-color)" stroke="var(--card-border)" stroke-width="1" />
  <text x="458" y="160" text-anchor="middle" fill="var(--text-muted)" font-family="Inter, sans-serif" font-size="10.5" font-weight="500">Async gpt-4o Speaker SQL UPDATE</text>
  <rect x="14" y="214" width="580" height="220" rx="14" fill="var(--secondary-accent)" fill-opacity="0.45" stroke="var(--card-border)" stroke-width="1.5" />
  <text x="30" y="238" fill="var(--text-muted)" font-family="Outfit, sans-serif" font-size="11.5" font-weight="700" letter-spacing="0.06em">SERVERLESS SERVING STACK · CLOUDFLARE PAGES + AWS LAMBDA · ~$0–$2/MO</text>
  <rect x="30" y="292" width="100" height="66" rx="10" fill="var(--background-color)" stroke="var(--card-border)" stroke-width="1.5" />
  <text x="80" y="321" text-anchor="middle" fill="var(--text-color)" font-family="Outfit, sans-serif" font-size="13" font-weight="700">Browser</text>
  <text x="80" y="339" text-anchor="middle" fill="var(--text-muted)" font-family="Inter, sans-serif" font-size="11">HTTPS + SSE</text>
  <line x1="130" y1="325" x2="158" y2="325" stroke="#8b5cf6" stroke-width="1.8" marker-end="url(#arrow)" />
  <rect x="162" y="280" width="152" height="90" rx="10" fill="var(--background-color)" stroke="url(#accentGrad)" stroke-width="1.8" />
  <text x="238" y="308" text-anchor="middle" fill="var(--text-color)" font-family="Outfit, sans-serif" font-size="13" font-weight="700">Cloudflare Pages</text>
  <text x="238" y="327" text-anchor="middle" fill="var(--text-muted)" font-family="Inter, sans-serif" font-size="10.4">CSP/HSTS · Edge WAF</text>
  <text x="238" y="344" text-anchor="middle" fill="var(--text-muted)" font-family="Inter, sans-serif" font-size="10.2">Pages Fn · X-Origin-Verify</text>
  <path d="M 314 304 L 344 304 L 344 282 L 372 282" fill="none" stroke="#8b5cf6" stroke-width="1.8" marker-end="url(#arrow)" />
  <text x="344" y="274" text-anchor="middle" fill="var(--text-muted)" font-family="monospace" font-size="10.5">/*</text>
  <rect x="376" y="252" width="202" height="60" rx="10" fill="var(--background-color)" stroke="var(--card-border)" stroke-width="1.5" />
  <text x="477" y="278" text-anchor="middle" fill="var(--text-color)" font-family="Outfit, sans-serif" font-size="13" font-weight="700">Astro SSG Assets</text>
  <text x="477" y="297" text-anchor="middle" fill="var(--text-muted)" font-family="Inter, sans-serif" font-size="11">$0/mo · / &amp; /admin</text>
  <path d="M 314 346 L 344 346 L 344 374 L 372 374" fill="none" stroke="#8b5cf6" stroke-width="1.8" marker-end="url(#arrow)" />
  <text x="343" y="392" text-anchor="middle" fill="var(--text-muted)" font-family="monospace" font-size="10.5">/api/*</text>
  <text x="343" y="406" text-anchor="middle" fill="var(--text-muted)" font-family="Inter, sans-serif" font-size="9.5">Pages Fn</text>
  <rect x="376" y="330" width="202" height="88" rx="10" fill="var(--background-color)" stroke="url(#accentGrad)" stroke-width="1.8" />
  <text x="477" y="356" text-anchor="middle" fill="var(--text-color)" font-family="Outfit, sans-serif" font-size="13" font-weight="700">AWS Lambda Container</text>
  <text x="477" y="375" text-anchor="middle" fill="var(--text-muted)" font-family="Inter, sans-serif" font-size="11">FastAPI + Web Adapter</text>
  <text x="477" y="393" text-anchor="middle" fill="var(--text-muted)" font-family="Inter, sans-serif" font-size="10.8">RESPONSE_STREAM · 512 MB</text>
  <rect x="626" y="14" width="180" height="420" rx="14" fill="var(--secondary-accent)" fill-opacity="0.45" stroke="var(--card-border)" stroke-width="1.5" />
  <text x="716" y="38" text-anchor="middle" fill="var(--text-muted)" font-family="Outfit, sans-serif" font-size="11.5" font-weight="700" letter-spacing="0.06em">DATA · AI · SECRETS</text>
  <rect x="640" y="56" width="152" height="122" rx="10" fill="var(--background-color)" stroke="url(#accentGrad)" stroke-width="2" />
  <text x="716" y="84" text-anchor="middle" fill="var(--text-color)" font-family="Outfit, sans-serif" font-size="13.5" font-weight="700">Neon PostgreSQL</text>
  <text x="716" y="104" text-anchor="middle" fill="var(--text-muted)" font-family="Inter, sans-serif" font-size="11">pgvector + HNSW</text>
  <text x="716" y="123" text-anchor="middle" fill="var(--text-muted)" font-family="Inter, sans-serif" font-size="10.5">Vectors &amp; Metadata</text>
  <text x="716" y="141" text-anchor="middle" fill="var(--text-muted)" font-family="Inter, sans-serif" font-size="10.5">Rate Limits &amp; Logs</text>
  <text x="716" y="160" text-anchor="middle" fill="var(--text-muted)" font-family="Inter, sans-serif" font-size="10.5">Scale-to-Zero</text>
  <rect x="640" y="256" width="152" height="84" rx="10" fill="var(--background-color)" stroke="var(--card-border)" stroke-width="1.5" />
  <text x="716" y="283" text-anchor="middle" fill="var(--text-color)" font-family="Outfit, sans-serif" font-size="13" font-weight="700">OpenAI API</text>
  <text x="716" y="302" text-anchor="middle" fill="var(--text-muted)" font-family="Inter, sans-serif" font-size="10.8">text-embedding-3-small</text>
  <text x="716" y="320" text-anchor="middle" fill="var(--text-muted)" font-family="Inter, sans-serif" font-size="10.8">gpt-4o-mini (SSE)</text>
  <rect x="640" y="362" width="152" height="56" rx="10" fill="var(--background-color)" stroke="var(--card-border)" stroke-width="1.5" />
  <text x="716" y="387" text-anchor="middle" fill="var(--text-color)" font-family="Outfit, sans-serif" font-size="12.5" font-weight="700">AWS SSM ($0/mo)</text>
  <text x="716" y="405" text-anchor="middle" fill="var(--text-muted)" font-family="Inter, sans-serif" font-size="10.5">SecureString Cold Start</text>
  <line x1="578" y1="87" x2="636" y2="87" stroke="#8b5cf6" stroke-width="1.8" marker-end="url(#arrow)" />
  <path d="M 578 348 L 610 348 L 610 126 L 636 126" fill="none" stroke="#8b5cf6" stroke-width="1.8" marker-start="url(#arrow)" marker-end="url(#arrow)" />
  <path d="M 578 370 L 618 370 L 618 298 L 636 298" fill="none" stroke="#8b5cf6" stroke-width="1.8" marker-start="url(#arrow)" marker-end="url(#arrow)" />
  <line x1="640" y1="396" x2="582" y2="396" stroke="var(--text-muted)" stroke-width="1.5" stroke-dasharray="4 3" marker-end="url(#arrowMuted)" />
</svg>
<p class="diagram-caption">Decoupled two-half architecture: offline RTX 4060 ingestion populates Neon <code>pgvector</code>, while Cloudflare Pages, Pages Functions, and AWS Lambda Web Adapter serve streaming RAG queries at near-zero idle cost.</p>
</div>

---

## How It Achieves Near-Zero Cloud Compute Cost

One of my primary goals was proving that an AI-powered search experience doesn't need a $30–$100/month cloud bill just to stay online. Every infrastructure choice—splitting edge hosting onto Cloudflare Pages and backend compute onto Terraform-provisioned AWS Lambda—was made with idle cost and operational simplicity in mind:

### 1. AWS Lambda Container + Web Adapter Instead of ALB + ECS Fargate
The textbook way to deploy a FastAPI service with Server-Sent Events (SSE) token streaming on AWS is an Application Load Balancer in front of an ECS Fargate task. Even at minimal sizing, an always-on ALB + Fargate pair runs roughly **~$26–$30/month** before a single user submits a query.

Instead, I packaged `services/query_api/` as a multi-stage `uv` Docker image (running as a non-root `appuser` in ECR with `scan_on_push` and a 5-image lifecycle policy) and dropped in the **AWS Lambda Web Adapter** extension paired with a **Lambda Function URL** configured for `invoke_mode = "RESPONSE_STREAM"`:

```dockerfile
# Multi-stage runtime excerpt (services/query_api/Dockerfile)
COPY --from=public.ecr.aws/awsguru/aws-lambda-adapter:0.8.4 /lambda-adapter /opt/extensions/lambda-adapter

ENV AWS_LWA_PORT="8000" \
    AWS_LWA_INVOKE_MODE="response_stream" \
    AWS_LWA_READINESS_CHECK_PATH="/health"

USER appuser
CMD ["uvicorn", "query_api.main:app", "--host", "0.0.0.0", "--port", "8000"]
```

That gives me **native FastAPI + Uvicorn SSE streaming** (`POST /query/stream`) with zero Lambda-specific handler rewrites, a `512 MB` memory footprint, a `60s` timeout, and `reserved_concurrent_executions = 10` as a hard concurrency ceiling. Under expected community traffic (<150k requests/month), Lambda compute stays inside or barely above the free tier (**~$0–$2/month**).

### 2. Single-Origin Cloudflare Pages + Pages Functions Proxy ($0/mo)
The frontend (`apps/web/`) is built with **Astro Static Site Generation (SSG)** and deployed directly to **Cloudflare Pages**—giving me **$0/month** hosting with Git-integrated auto-deploys, unlimited static bandwidth, custom domain TLS, and a free edge WAF.

Edge routing and security headers live right alongside the frontend repo:
- **`public/_headers`:** Enforces HSTS, a strict CSP, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and `Referrer-Policy` across all static routes (`/` and `/admin`).
- **`functions/api/[[path]].ts`:** A lightweight Cloudflare Pages Function that streams `/api/*` requests straight to the AWS Lambda Function URL without buffering SSE tokens—stripping the `/api` prefix (`/api/query/stream` → `/query/stream`), injecting `X-Origin-Verify`, and forwarding the edge-verified `CF-Connecting-IP` header.

Serving both the static frontend and the streaming backend through one Cloudflare Pages HTTPS origin eliminates CORS preflight overhead in production, avoids mixed-content issues, and removes the operational boilerplate of managing S3 buckets, CloudFront distributions, OAC policies, and CloudFront Functions in Terraform.

### 3. Zero-Cost Secrets via AWS SSM Parameter Store
Rather than paying per-secret monthly fees in AWS Secrets Manager—or worse, leaking credentials into Terraform state—all five runtime secrets (`database-url`, `openai-api-key`, `admin-api-key`, `origin-verify-secret`, and `ip-hash-secret`) live in **AWS SSM Parameter Store as `SecureString` parameters (Standard tier = $0/month)**.

Lambda reads them once on cold start using a least-privilege IAM policy scoped strictly to `/bds-rag/prod/*`.

---

## Core RAG & Data Engineering Decisions

Cost optimization only matters if the search quality is actually good. Long-form conversational audio introduces failure modes that standard document RAG tutorials rarely address.

### Decoupled Relational Metadata (Zero Re-Embedding on Speaker Fixes)
Speaker diarization via Pyannote outputs anonymous cluster labels like `SPEAKER_00` and `SPEAKER_01`. Even with strong models, diarization occasionally misattributes a quick interjection or gets a guest's name wrong.

If you format embedded text as `SPEAKER_02: I love the Eagles to cover this weekend`, then every time you resolve `SPEAKER_02` to `Mikey V`—or fix a misattributed clip—your embedded text is stale and you have to pay to re-embed it.

To avoid that completely, the Neon schema enforces **Decoupled Relational Metadata**:
- `chunks.text_content` stores **pure spoken dialogue** with zero speaker prefixes, embedded into `vector(1536)` (`text-embedding-3-small`) and indexed post-load with `pgvector` HNSW (`m = 16, ef_construction = 64`).
- `chunks.speaker_name` stores the dominant speaker by word count in a standard indexed `VARCHAR` column.

That unlocks two clean workflows without ever touching a vector embedding:
1. **Async LLM Speaker Resolution (`uv run resolve-speakers`):** After transcription, `gpt-4o` analyzes full-episode speaker turn/word volume stats alongside the opening 60 turns and top samples per speaker. The prompt explicitly enforces conversational logic—for example, distinguishing *who is speaking* from *who is being addressed* (if `[SPEAKER_03]` says *"Can I say this, Joe?"*, they are talking *to* Joey Coldcuts, not speaking *as* him). Accepted mappings update Neon in place via plain SQL `UPDATE`.
2. **Community Corrections & `/admin` Review Queue:** Every retrieved clip in the UI includes an inline **"Wrong speaker?"** button. Listeners can flag a misattribution (rate-limited and protected by a partial unique index against duplicate pending reports), and an admin-authenticated `/admin` dashboard lets me approve or reject fixes atomically—updating `chunks.speaker_name` instantaneously.

<!--
SCREENSHOT SLOT — Admin Dashboard & Speaker Correction Queue:
![Admin dashboard showing the speaker correction queue and query analytics](/blog/bds-admin-dashboard.webp)
-->

### "Sample & Lock" Hybrid Semantic Chunking
Fixed-size character chunkers slice right through the middle of a story or joke. Pure semantic chunkers, on the other hand, can balloon into 1,000+ token monoliths when a host goes on an uninterrupted five-minute rant.

I built `HybridSemanticChunker` and validated it using a **"Sample & Lock"** workflow:
1. Stage raw WhisperX + Pyannote JSON transcripts locally for three "Golden Sample" episodes (~4.2 hours of audio, 4,944 utterances), decoupling expensive GPU transcription from chunking iterations.
2. Run parameter sweeps (`sweep_results_v2.json`) across sliding window sizes (`1`, `2`, `3`) and cosine-distance breakpoint percentiles (`90` through `97`) with a hard `400`-token `tiktoken` (`cl100k_base`) guardrail.
3. Lock the winning configuration before running the full backfill: `window_size = 2`, `breakpoint_percentile = 95.0`, `max_tokens = 400`.

Across the Golden Samples, that yielded a **79.0% semantic split ratio** and an average of **192.2 tokens per chunk**—keeping stories intact while staying tight enough for accurate cosine retrieval and crisp YouTube `?t=...s` jump links.

### Resilient, Pausable Local GPU Backfill
Running WhisperX (`large-v2`, CUDA `float16`) + Pyannote locally on an RTX 4060 gives two major advantages over cloud batch GPUs: **$0 compute cost** and a residential IP that avoids datacenter YouTube bot blocks.

Because indexing a 376-episode catalog on a laptop spans multiple sessions, I treated `uv run backfill` like a real batch orchestrator rather than a fragile throwaway script:
- **Atomic checkpointing:** Tracks per-episode progress (`transcribed` → `loaded` → `completed`) in `backfill_state.json` via atomic temp-file swaps.
- **Graceful pausing & hardware ergonomics:** A single `Ctrl+C` finishes the current step and saves state cleanly; built-in thermal cooldowns, a Windows Win32 **battery guard** (`--min-battery 20`, resumes at `50%`), and a **network outage guard** keep unattended runs safe.
- **Scale-to-zero DB hygiene:** Opens a fresh Neon connection per episode after GPU transcription finishes so Neon's scale-to-zero never drops an idle connection mid-episode, and auto-deletes temporary MP3s once transcribed.

---

## Defense-in-Depth Security & Spend Guardrails

When you expose an OpenAI-backed RAG endpoint to the public internet, security and cost control are the same problem. An unprotected endpoint can turn a `$0` side project into a painful API invoice overnight.

| Layer | Control Implemented | Why It Matters |
| :--- | :--- | :--- |
| **Origin Protection** | The Cloudflare Pages Function (`functions/api/[[path]].ts`) injects a high-entropy `X-Origin-Verify` header; FastAPI middleware validates it with `hmac.compare_digest` (rejecting direct Lambda URL hits with `403`). | Prevents attackers from bypassing Cloudflare's edge WAF, security headers, and viewer IP injection by hitting the Lambda Function URL directly. |
| **Edge Security Headers** | Cloudflare Pages `public/_headers` (plus Pages Function response headers and free Edge WAF) enforcing HSTS, strict CSP, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and `Referrer-Policy`. | Hardens the static Astro app and API responses against XSS, clickjacking, and MIME sniffing; prod also disables FastAPI `/docs` and `/openapi.json`. |
| **Non-Spoofable Rate Limiting** | Extracts viewer IP strictly from `CF-Connecting-IP` forwarded by the Cloudflare Pages Function (never spoofable `X-Forwarded-For`) and hashes it with an HMAC-SHA256 pepper (`ip-hash-secret`). | Enforces per-client limits without storing raw PII IP addresses in Postgres. |
| **TOCTOU-Safe Circuit Breakers** | Atomic Postgres `INSERT ... ON CONFLICT DO UPDATE` fixed-window counters (`rate_limit_windows`) + Lambda `reserved_concurrent_executions = 10`. | Eliminates race conditions across stateless Lambda invocations; enforces per-user caps (`10/hr`, `30/day` RAG; `60/hr` search) and global daily circuit breakers (`1,000` RAG/day, `5,000` search/day). |
| **Admin Hardening** | Constant-time `X-Admin-Key` verification plus a 15-minute lockout after 5 failed attempts per client hash. | Protects the `/admin` correction queue and analytics endpoints from brute-force attempts. |
| **Prompt Injection Defense** | Wraps `<user_question>` and `<transcript_excerpts>` in explicit XML delimiters with system rules treating both strictly as untrusted data + inline `[1]`, `[2]` grounding. | Prevents malicious queries—or weird podcast transcripts—from hijacking the system prompt, while frontend HTML escaping and YouTube URL validation guard rendering. |

---

## Testing the Limits of Agentic AI Tooling

Part of my motivation here was seeing how far modern AI coding workflows can go on a realistic, multi-service cloud project. I built this project using **Gemini Neon** and **Helium** inside the **Antigravity** harness, maintaining a living `.github/PROJECT_CONTEXT.md` spec so architectural invariants stayed locked across sessions.

Here is where the tooling genuinely accelerated me—and where Senior Engineering judgment still had to lead:

- **Where AI tooling shone:** Moving fluidly across a polyglot monorepo (Python `uv` pipelines, FastAPI SSE streaming, SQL migrations, Astro SSG TypeScript, and Terraform HCL). Tasks that normally drain weekend momentum—like writing atomic state checkpointing, Win32 battery guards, SSE parsers, and thorough security hardening passes—went from hours to minutes.
- **Where human architecture judgment mattered most:** Every major cost and correctness breakthrough came from holding the line on system design up front. Left unguided, AI tools happily reach for default patterns like ECS Fargate + ALB, inline speaker prefixes in vector text, or in-memory rate limiters that break across stateless Lambda containers. Defining the constraints—*near-zero idle compute, zero re-embedding on speaker edits, empirical chunking sweeps before backfill, and defense-in-depth origin verification*—is what turned generated code into a cohesive architecture.

---

## Tech Stack at a Glance

| Layer | Stack |
| :--- | :--- |
| **ASR & Diarization** | Python 3.11/3.12 (`uv`), `yt-dlp`, WhisperX (`large-v2`, CUDA `float16`), Pyannote (`pyannote-audio`) |
| **Chunking & Embeddings** | `HybridSemanticChunker`, `tiktoken` (`cl100k_base`), OpenAI `text-embedding-3-small` (1536-dim) |
| **LLM Inference** | OpenAI `gpt-4o-mini` (SSE RAG answers), `gpt-4o` (async speaker identity resolution) |
| **Database** | Neon PostgreSQL + `pgvector` (HNSW cosine index), `psycopg_pool` |
| **Backend API** | FastAPI, Pydantic, Uvicorn, AWS Lambda Web Adapter (`RESPONSE_STREAM`) |
| **Frontend** | Astro SSG, vanilla TypeScript & CSS (Light/Dark themes, `/admin` dashboard) |
| **Infrastructure** | Cloudflare Pages (+ Pages Functions & WAF), Terraform, AWS ECR, AWS Lambda, SSM Parameter Store, CloudWatch |

---

## What's Next

Now that the archive is live at **[bdshowarchive.com](https://bdshowarchive.com)** (and hardened against prompt injection and token abuse—covered in [Part 2: Security Deep Dive](/blog/hardening-rag-against-prompt-injection-and-token-abuse)), the next focus areas are:
- **Real production telemetry:** Publishing actual AWS monthly bills, OpenAI embedding/inference spend, and cold-start vs. warm SSE latency from CloudWatch and `query_logs` after a few months of live traffic.
- **Live screenshots & favorite receipts:** Highlighting real-world queries showing the archive catching years-old podcast takes in action.
- **Automated incremental ingestion:** Picking up newly published weekly episodes automatically so the archive stays up to date with minimal manual intervention.

You can try the live archive at [bdshowarchive.com](https://bdshowarchive.com) or browse the entire codebase and Terraform configuration on [GitHub](https://github.com/brae23/brilliantly-dumb-show-tracker).
