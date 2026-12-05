# DataShadow Web

**Your data stays on your device. The server only sees a shadow.**

> **Live Demo:** `https://datashadow-web.onrender.com` *(replace with your deployed Render URL)*

## The Problem

Everyday financial and eligibility web apps collect full names, phone numbers, national IDs, health disclosures, and exact income figures—and immediately transmit all of it to remote servers. Most of that raw data is unnecessary for scoring, yet shipping it over the wire exposes users to data leaks, unnecessary retention, and failure whenever network connectivity drops.

**DataShadow Web** flips that default: sensitive inputs are classified in the browser, financial ratios are computed locally in a Web Worker, and only coarse, minimized bands with an ephemeral session token ever leave the device.

## Architecture

```mermaid
flowchart LR
  U["User Form (Raw PII + Financials)"] --> C["classifier.js (Sensitivity Tagging)"]
  C --> R["router.js (Local vs Remote Policy)"]
  R --> W["worker.js (Web Worker Local Compute)"]
  W --> M["minimizer.js (Banding + Salted SHA-256 + Token)"]
  M -- "Minimized payload only (no raw PII)" --> S["Express POST /api/score"]
  S -- "{ token, score, decision, factors }" --> B["Browser matches token -> local user name"]
  R -. "Offline / Server unreachable" .-> W
```

## Hackathon Requirement Coverage

| Requirement | Implementation | Where |
|---|---|---|
| Sensitive-data classification | Field-name rules + regex detection (`12-digit Aadhaar`, `ABCDE1234F PAN`, `10-digit phone`) with live colored badges | [public/classifier.js](public/classifier.js), [public/app.js](public/app.js) |
| Local computation | Background Web Worker computes DTI, DTI bucket, weighted local risk score, and eligibility | [public/worker.js](public/worker.js), [public/app.js](public/app.js) |
| Remote computation | Express `POST /api/score` scores strictly validated bands (`incomeBand`, `ageBand`, `loanBand`, `dtiBucket`) | [server.js](server.js) |
| Automatic execution decisions | Priority-based router checks offline status, high-sensitivity inputs, model need, and minimized inputs | [public/router.js](public/router.js) |
| Data minimization | Buckets raw amounts/age, strips PII/health fields, hashes Aadhaar with per-session salt, runs `assertNoRawLeak()` | [public/minimizer.js](public/minimizer.js) |
| Functional results without raw-data transmission | Server returns `{ token, score, decision }`; browser resolves user's name locally via in-memory token map + split-screen Transparency Panel | [public/app.js](public/app.js), [public/index.html](public/index.html) |
| Restricted connectivity | Live `online`/`offline` listeners, **Simulate offline** toggle, 5s `AbortController` timeout, and automatic local fallback | [public/app.js](public/app.js), [public/router.js](public/router.js) |

## What Gets Sent vs What Never Leaves Your Device

| Data Field | Stays on Device (Browser Only) | Sent to Server (`POST /api/score`) |
|---|---|---|
| Full Name | Yes (`sessionTokenNames` in memory) | Never |
| Phone Number | Yes | Never |
| Aadhaar Number | Yes | Never (optional 12-char salted SHA-256 `pseudonymousId`; salt stays in browser) |
| PAN Number | Yes | Never |
| Medical Condition | Yes | Never |
| Monthly Income | Yes (exact amount) | Coarse `incomeBand` (`<25K` .. `5L+`) |
| Monthly EMIs | Yes (exact amount) | Coarse `dtiBucket` (`low` / `mid` / `high`) |
| Age | Yes (exact age) | Coarse `ageBand` (`18-24` .. `51+`) |
| Loan Amount | Yes (exact amount) | Coarse `loanBand` (`<1L` .. `20L+`) |
| Session Token | Mapped locally to user name | Random 16-hex-char `token` |

## Tech Stack & Folder Structure

- **Frontend:** Vanilla HTML5, CSS3, JavaScript (Web Workers, Web Crypto `crypto.subtle` & `crypto.getRandomValues`, `AbortController`)
- **Backend:** Node.js (`>=18`) + Express (`server.js` serves `/public` and `POST /api/score`)
- **Hosting:** Single Render Web Service (`render.yaml`)

```text
datashadow/
├── package.json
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
    └── worker.js
```

## Run Locally

```bash
npm install
npm start
```

Open `http://localhost:3000` in your browser.

## How to Verify (Zero Raw Data Transmitted)

1. Start the app (`npm start`) and open `http://localhost:3000`.
2. Open **DevTools → Network** (filter by `score` or Fetch/XHR).
3. Click **Fill demo data**, then click **Check Eligibility**.
4. Inspect the `POST /api/score` request payload: it contains only `{ token, incomeBand, ageBand, loanBand, dtiBucket, pseudonymousId }`—none of the raw name, phone, Aadhaar, PAN, medical condition, or exact financial numbers appear on the wire.
5. Check the server terminal (`[SERVER RECEIVED]`) and the on-page **What stays vs what leaves** split panel to confirm identical minimized JSON.

## Limitations & Future Work

- **Differential privacy:** Current minimization uses coarse bucketing and salted hashing; adding calibrated differential privacy noise for aggregate telemetry would strengthen statistical guarantees.
- **WebAssembly (WASM) compute:** Moving local risk scoring and cryptographic primitives to a compiled WASM module would improve throughput and isolation for heavier financial models.
- **On-device ML:** Replacing rule-based local fallback scoring with a quantized browser ML model (e.g., ONNX Runtime Web / WebGPU) would enable richer offline predictions without server dependence.
