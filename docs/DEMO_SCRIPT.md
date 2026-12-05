# DataShadow Web — 2-Minute Demo Script

**Total runtime:** ~2:00  
**Prep before recording:** Start the server (`npm start`), open `http://localhost:3000`, and have **DevTools → Network** open (filtered to `Fetch/XHR`). Keep the server terminal visible if showing `[SERVER RECEIVED]` logs.

---

## 1. The Problem (0:00 – 0:15)
> "Most loan and fintech apps ask for your name, Aadhaar, PAN, phone number, exact salary, and even medical history—and immediately ship all of that raw personal data to a backend server. Even when the server doesn't need it. **DataShadow Web** flips that: your sensitive data stays on your device, and the server only sees a minimized shadow."

## 2. Fill Demo Data & Live Classification (0:15 – 0:35)
- Click **Fill demo data**.
- Point to the colored sensitivity badges next to each field:
  > "As soon as data enters the form, `classifier.js` tags every field locally using regex patterns and sensitivity rules—Aadhaar, PAN, phone, income, EMIs, and medical disclosures turn **red (HIGH)** so the app knows they must never leave the browser."

## 3. Router Decisions (0:35 – 0:55)
- Scroll briefly to **Execution Decisions**:
  > "Next, `router.js` decides where each step runs. Debt-to-income and banding are forced **LOCAL** in red because they touch high-sensitivity income. Only the final risk model is routed **REMOTE** in green—and only because its inputs are already minimized derived bands."

## 4. Submit & Inspect the Network Tab (0:55 – 1:20)
- Click **Check Eligibility**.
- Switch focus to **DevTools → Network → `score` → Payload** (and optionally glance at `[SERVER RECEIVED]` in the server terminal):
  > "When we submit, our Web Worker computes DTI locally, and `minimizer.js` strips all PII. Look at the actual `POST /api/score` request in the Network tab: there is **no name, no Aadhaar, no PAN, no phone, and no exact salary**—only coarse bands, a salted hash, and an ephemeral session token that the browser matches back to Priya Sharma locally."

## 5. Split-Screen Transparency Panel & Bytes Saved (1:20 – 1:40)
- Highlight **What stays vs what leaves**:
  > "Our split-screen transparency panel makes this visible in one glance: raw values with lock icons on the left, exact bucketing arrows in the middle, the exact JSON sent on the right, **0 raw sensitive values leaked**, and the exact byte reduction plus stepped local-to-remote timeline underneath."

## 6. Offline Resilience (1:40 – 2:00)
- Click **Simulate offline** in the header (badge turns red: `Simulated offline`).
- Show **Execution Decisions** flipping `RISK` to `LOCAL`, then click **Check Eligibility** again:
  > "Now let's go offline. All computations route locally, the remote call is skipped, and our Web Worker still produces a complete eligibility decision on-device—zero raw data leaked, and full functionality even without a connection."
