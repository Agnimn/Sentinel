# DataShadow Web

**Your data stays on your device. The server only sees a shadow.**

> **Live Demo:** `https://datashadow-web.onrender.com` *(replace with your deployed Render URL)*

## The Problem

Everyday financial and eligibility web apps collect full names, phone numbers, national IDs, health disclosures, and exact income figures—and immediately transmit all of it to remote servers. Most of that raw data is unnecessary for scoring, yet shipping it over the wire exposes users to data leaks, unnecessary retention, and failure whenever network connectivity drops.

**DataShadow Web** flips that default: sensitive inputs are classified in the browser, financial ratios are computed locally in a Web Worker, and only coarse, minimized bands with an ephemeral session token ever leave the device.

## Why the Risk Score Is Computed on the Server

The lender's scoring model and underwriting policy live server-side so weights and approval thresholds can change without shipping a frontend app update, while the browser only ever sends minimized derived bands (`incomeBand`, `ageBand`, `loanBand`, `dtiBucket`) and an ephemeral token. When offline or when the server is unreachable, the browser falls back to a cached snapshot of that exact same shared model (`public/scoring.js`), guaranteeing identical final scores and decisions (`81 / 100`, `Approved` on demo data) without network access.

## Architecture

```mermaid
flowchart LR
  U["User Form (Raw PII + Financials)"] --> C["classifier.js (Sensitivity Tagging)"]
  C --> R["router.js (Local vs Remote Policy)"]
  R --> W["worker.js (Web Worker Pre-Check)"]
  W --> M["minimizer.js (Banding + Salted SHA-256 + Token)"]
  M -- "Minimized payload only (no raw PII)" --> S["Express POST /api/score -> scoring.js"]
  S -- "{ token, score, decision, factors }" --> B["Browser matches token -> local user name"]
  R -. "Offline / Server unreachable" .-> CS["Cached scoring.js + sw.js static shell"]
```

## Hackathon Requirement Coverage

| Requirement | Implementation | Where |
|---|---|---|
| Sensitive-data classification | Field-name rules + regex detection (`12-digit Aadhaar`, `ABCDE1234F PAN`, `10-digit phone`) with live red/amber/green pills | [public/classifier.js](public/classifier.js), [public/app.js](public/app.js) |
| Local computation | Background Web Worker computes DTI, DTI bucket, and an on-device pre-check risk score (`35 / 100` on demo data) with `performance.now()` timing | [public/worker.js](public/worker.js), [public/app.js](public/app.js) |
| Remote computation | Express `POST /api/score` validates and scores minimized bands via the shared UMD model (`scoreMinimized`) | [server.js](server.js), [public/scoring.js](public/scoring.js) |
| Automatic execution decisions | Priority-based router inspects `COMPUTATIONS` (`inputs`, `cost`, `needsServerModel`), sensitivity, and connectivity, rendering **Execution decisions** right below the shadow panel | [public/router.js](public/router.js), [public/app.js](public/app.js) |
| Data minimization | Buckets raw amounts/age, strips PII/health fields, hashes Aadhaar with per-session salt, runs `assertNoRawLeak()` | [public/minimizer.js](public/minimizer.js) |
| Functional results without raw-data transmission | Server returns `{ token, score, decision, factors }`; browser resolves user's name locally via in-memory token map and visualizes redaction + `205 B → 137 B (33% smaller)` in **What stays vs what leaves** | [public/app.js](public/app.js), [public/index.html](public/index.html) |
| Restricted connectivity | Minimal Service Worker caches static assets (`Works offline` badge, never caching `/api/*`), paired with `online`/`offline` listeners, **Simulate offline** toggle, 5s `AbortController` timeout, and cached `scoring.js` fallback | [public/sw.js](public/sw.js), [public/scoring.js](public/scoring.js), [public/app.js](public/app.js) |

## What Gets Sent vs What Never Leaves Your Device

| Data Field | Stays on Device (Browser Only) | Sent to Server (`POST /api/score`) |
|---|---|---|
| Full Name | Yes (`sessionTokenNames` in memory) | Never (shown as redaction bar in UI) |
| Phone Number | Yes | Never (shown as redaction bar in UI) |
| Aadhaar Number | Yes | Never (optional 12-char salted SHA-256 `pseudonymousId`; salt stays in browser) |
| PAN Number | Yes | Never (shown as redaction bar in UI) |
| Medical Condition | Yes | Never (shown as redaction bar in UI) |
| Monthly Income | Yes (exact amount) | Coarse `incomeBand` (`<25K` .. `5L+`) |
| Monthly EMIs | Yes (exact amount) | Coarse `dtiBucket` (`low` / `mid` / `high`) |
| Age | Yes (exact age) | Coarse `ageBand` (`18-24` .. `51+`) |
| Loan Amount | Yes (exact amount) | Coarse `loanBand` (`<1L` .. `20L+`) |
| Session Token | Mapped locally to user name | Random 16-hex-char `token` |

## Visual Design

DataShadow uses a calm, high-whitespace light theme (`#FFFFFF` background, `#1C1058` deep indigo typography, `#6D4AFF` pill actions, and a soft `#EDE7FF` lavender shadow pane). Withheld personal fields appear as dark ink redaction bars alongside inline `value → band` transformations (`82000 → 50K-1L`), with red indicating sensitive/local items, amber indicating bucketed/fallback states, and green indicating safe/remote steps.

## Tech Stack & Folder Structure

- **Frontend:** Vanilla HTML5, CSS3, JavaScript (Web Workers, Service Worker, Web Crypto `crypto.subtle` & `crypto.getRandomValues`, `AbortController`)
- **Shared Model:** UMD scoring module (`public/scoring.js`) shared by Express and browser offline fallback
- **Backend:** Node.js (`>=18`) + Express (`server.js` serves `/public` and `POST /api/score`)
- **Hosting:** Single Render Web Service (`render.yaml`)

```text
datashadow/
├── package.json
├── package-lock.json
├── render.yaml
├── server.js
├── README.md
├── docs/
│   └── DEMO_SCRIPT.md
└── public/
    ├── index.html
    ├── style.css
    ├── app.js
    ├── classifier.js
    ├── router.js
    ├── minimizer.js
    ├── scoring.js
    ├── worker.js
    └── sw.js
```

## Run Locally

```bash
npm install
npm start
```

Open `http://localhost:3000` in your browser.

## How to Verify (Zero Raw Data Transmitted)

1. Start the app (`npm start`) and open `http://localhost:3000` (wait for **Works offline** to appear in the header).
2. Open **DevTools → Network** (filter by `score` or Fetch/XHR).
3. Click **Fill demo data**, then click **Check eligibility**.
4. Inspect the `POST /api/score` request payload (`137 B` vs `205 B` raw): it contains only `{ token, incomeBand, ageBand, loanBand, dtiBucket, pseudonymousId }`—none of the raw name, phone, Aadhaar, PAN, medical condition, or exact financial numbers appear on the wire.
5. Check the server terminal (`[SERVER RECEIVED]`) and the on-page **What stays vs what leaves** panel (`9 → 6` fields shared, `7` withheld, `33% smaller`, `Raw sensitive values sent: 0`) to confirm identical minimized JSON.
6. Switch **DevTools → Network** to **Offline** (or click **Simulate offline**) and reload/re-run **Check eligibility**: the Service Worker loads the static shell and the cached `scoring.js` model produces the exact same `81 / 100` `Approved` outcome.

## Limitations & Future Work

- **Differential privacy:** Current minimization uses coarse bucketing and salted hashing; adding calibrated differential privacy noise for aggregate telemetry would strengthen statistical guarantees.
- **WebAssembly (WASM) compute:** Moving local risk scoring and cryptographic primitives to a compiled WASM module would improve throughput and isolation for heavier financial models.
- **On-device ML:** Replacing rule-based local pre-check scoring with a quantized browser ML model (e.g., ONNX Runtime Web / WebGPU) would enable richer offline predictions without server dependence.
