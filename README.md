# VintagEbay

> Curated vintage clothing — powered by eBay, ranked by Claude AI.

A full-stack AI-powered vintage clothing finder built on AWS. Searches eBay in real time, scores every listing with a custom vintage confidence algorithm, expands search queries with Claude Haiku, and re-ranks results for a Y2K/90s audience.

**Live:** https://d1rq9zj6tfb1ti.cloudfront.net  
**API:** https://ifd8bpqmvd.execute-api.us-west-1.amazonaws.com

---

## Table of Contents

1. [Architecture](#architecture)
2. [AI Layer](#ai-layer)
3. [Vintage Confidence Scoring](#vintage-confidence-scoring)
4. [Infrastructure](#infrastructure)
5. [Observability](#observability)
6. [Local Development](#local-development)
7. [Deployment](#deployment)
8. [CI/CD](#cicd)

---

## Architecture

```
Browser (mobile + desktop)
  └─▶ CloudFront (CDN, HTTPS)
        └─▶ S3 (static Next.js export)
              └─▶ API Gateway (HTTP API v2)
                    ├─▶ Lambda: search     → eBay Browse API + Claude Haiku
                    ├─▶ Lambda: taxonomy   → eBay Taxonomy API
                    └─▶ Lambda: parse-search → Claude Haiku (NL → search params)
```

| Layer | Technology |
|---|---|
| Frontend | Next.js 15 (static export), Tailwind CSS, responsive |
| API | AWS API Gateway HTTP API v2 |
| Compute | AWS Lambda (Node.js 22) |
| AI | Claude Haiku (query expansion + re-ranking + NL parsing) |
| Validation | Zod |
| IaC | AWS CDK (TypeScript) |
| Secrets | SSM Parameter Store (encrypted, per-Lambda least-privilege) |
| Observability | Lambda Powertools + X-Ray tracing + CloudWatch dashboard |
| CI/CD | GitLab CI (4-stage pipeline) |

---

## AI Layer

Three Claude Haiku calls power the search pipeline:

### 1. Query Expansion
Before hitting eBay, Claude generates 2 diverse search query variants from the user's keyword. This surfaces results that wouldn't appear with a single query — e.g. "vintage levi jeans" might expand to "90s levi 501 denim" and "vtg levis straight leg usa made".

### 2. Re-Ranking
After eBay returns results, Claude re-ranks them for an 18-25 Y2K/90s audience. It prioritizes authentic era pieces, desirable brands (Levi's, Tommy, Calvin Klein, DKNY, Gap), and interesting silhouettes over generic resell flips.

### 3. Natural Language Parse (parse-search Lambda)
Accepts a plain-English description and returns structured search params. Deployed but not yet wired to the UI — kept as a demo capability.

**Cost controls:**
- Prompt caching (`cache_control: ephemeral`) on all system prompts — ~90% cheaper on repeated calls
- Haiku model throughout — fast and cheap vs Sonnet
- Zod validates every Claude JSON response at the boundary

**Parallelism optimization:**
The eBay OAuth token fetch and Claude query expansion are independent operations — they run in parallel via `Promise.all`, saving ~200–400ms per search.

---

## Vintage Confidence Scoring

Every eBay listing is scored 0–100 by `rankVintageConfidence` in `lib/ebay.ts`. Score starts at 50:

| Signal | Δ Score |
|---|---|
| Brand present | +12 |
| Pre-owned condition | +18 |
| Used condition | +10 |
| Each keyword token found in title | +8 |
| Each keyword token missing from title | −6 |
| Full keyword phrase match | +12 |
| Vintage-positive term (e.g. "single stitch", "Made in USA") | +6 (max +18) |
| Theme signal (Y2K, Grunge, McBling, etc.) | +6 to +15 |
| Vintage-negative term (e.g. "NWT", "replica") | −12 per hit |

Score clamped to 0–100.

**Search pipeline** (`searchEbay` in `lib/ebay.ts`):

1. Claude expands keyword → 2 diverse eBay query variants (in parallel with OAuth token fetch)
2. Fetch raw candidates across 4 pages per query variant from eBay (~192 total raw items)
3. Hard filters: blocked brands, multi-quantity listings, NWT, multi-size offers
4. Smart size matching: exact word match for S/M/L, substring for pants (28x30), multi-select (S,M,L)
5. User-defined exclude terms (comma-separated keywords to block)
6. Staged vintage filtering: `primary` → `fallback` → `backup` (prevents zero results)
7. Claude re-ranks top candidates for Y2K/90s audience appeal
8. Return all ranked results (client-side pagination in the browser)

---

## Infrastructure

All infrastructure is defined as code in `infra/lib/infra-stack.ts` using AWS CDK.

**Secrets** — All credentials live in SSM Parameter Store. Never baked into env vars or Lambda environment. Each Lambda fetches only what it needs on cold start.

**Least-privilege IAM** — Each Lambda has its own execution role scoped to only its required SSM parameters:

| Lambda | SSM access |
|---|---|
| search | ebay-client-id, ebay-client-secret, anthropic-api-key |
| taxonomy | ebay-client-id, ebay-client-secret |
| parse-search | anthropic-api-key |

**Resource tagging** — Every resource tagged `Project: VintageFinder`, `Environment: production`, `Team: engineering`, `CostCenter: demo`.

**Runtime** — Node.js 22 (upgraded from 20 ahead of AWS EOL on April 30, 2026).

---

## Observability

Instrumented with [Lambda Powertools for TypeScript](https://docs.powertools.aws.dev/lambda/typescript/latest/).

**Structured logging** — Every request logs keyword, result count, and latency as JSON. Searchable in CloudWatch Logs Insights.

**X-Ray tracing** — All Lambdas have `tracing: ACTIVE`. eBay and Claude API calls are wrapped in named subsegments. End-to-end latency visible in the X-Ray service map.

**CloudWatch dashboard** (`VintageFinder`) — 8 widgets, 1-minute resolution:

| Widget | What it shows |
|---|---|
| Search Invocations & Errors | Request volume + error rate |
| Search P50 / P99 Duration | Typical vs worst-case latency |
| Search Success / Error Rate | Custom metrics from Powertools |
| Search Avg Results Returned | `ResultCount` metric per search |
| Taxonomy Invocations | Sidebar category load frequency |
| CloudFront Requests | Real user traffic to frontend |
| API Gateway 4xx / 5xx | Bad requests + server errors |
| Search Concurrent Executions | Serverless auto-scaling in action |

**Custom metrics namespace:** `VintageFinder`

---

## Local Development

```bash
# 1. Install dependencies
npm install

# 2. Configure environment
# Edit .env.local — fill in EBAY_CLIENT_ID, EBAY_CLIENT_SECRET, ANTHROPIC_API_KEY
# Leave NEXT_PUBLIC_API_URL commented out to use local Next.js API routes

# 3. Start dev server
npm run dev

# 4. Open
open http://localhost:3000
```

Local dev uses Next.js API routes (`app/api/`). Production uses Lambda functions. Both share `lib/ebay.ts` and `lib/claude.ts`.

**Check eBay quota** (5,000 calls/day):
```bash
bash scripts/check-quota.sh
```

---

## Deployment

```bash
# Lambda + infrastructure changes
cd infra && npx cdk deploy --region us-west-1

# Frontend changes only
cd .. && NEXT_PUBLIC_API_URL=https://ifd8bpqmvd.execute-api.us-west-1.amazonaws.com bash scripts/build-aws.sh
aws s3 sync out/ s3://vintagefinderstack-sitebucket397a1860-o5sh3lcsr7qg --delete --region us-west-1
aws cloudfront create-invalidation --distribution-id E3HX2C8UO6OIQQ --paths "/*" --region us-west-1
```

> **Note:** CDK only detects Lambda changes if the entry file (`src/lambdas/*.ts`) is modified. Changes to shared libs (`lib/ebay.ts`, `lib/claude.ts`) require bumping `DEPLOY_VERSION` in the entry file to force a re-bundle.

---

## CI/CD

Defined in `.gitlab-ci.yml`. Pipeline runs on every push to `main`:

| Stage | Job | What it does |
|---|---|---|
| `test` | `type-check` + `npm audit` | TypeScript check + dependency vulnerability scan |
| `build` | `build-frontend` | Static export build |
| `deploy-infra` | `cdk-deploy` | CDK deploy with `--require-approval never` |
| `deploy-frontend` | `s3-sync` | Sync `out/` to S3 + CloudFront invalidation |

`npm audit` failure blocks the pipeline — bad dependencies can't reach production.
