# Sentinel Web: 2 Minute Demo Script

**Total runtime:** ~2:00  
**Prep before recording:** Start the server (`npm start`), open `http://localhost:3000`, verify the **Works offline** pill appears in the header, and have **DevTools → Network** open (filtered to `Fetch/XHR`). Keep the server terminal visible if showing `[SERVER RECEIVED]` logs.

---

## 1. The Problem (0:00 to 0:15)
> "Most loan and fintech apps ask for your name, Aadhaar, PAN, phone number, exact salary, and even medical history, and immediately ship all of that raw personal data to a backend server. Even when the server doesn't need it. **Sentinel** flips that: your sensitive data stays on your device, and the server only sees a minimized shadow."

## 2. Fill Demo Data & Live Classification (0:15 to 0:35)
- Click **Fill demo data**.
- Point to the red and amber sensitivity pills above each field:
  > "As soon as data enters the form, `classifier.js` tags every field locally using regex patterns and sensitivity rules. Aadhaar, PAN, phone, income, EMIs, and medical disclosures turn **red** so they never leave the browser, while age and loan amount are flagged **amber** for bucketing."

## 3. Submit & Inspect the Network Tab (0:35 to 1:00)
- Click **Check eligibility**.
- Switch focus to **DevTools → Network → `score` → Payload** (and glance at `[SERVER RECEIVED]` in the server terminal):
  > "When we check eligibility, our Web Worker runs a local device precheck, and `minimizer.js` strips all PII. Look at the actual `POST /api/score` request in the Network tab (`137 B`): there is **no name, no Aadhaar, no PAN, no phone, and no exact salary**, only coarse bands, a salted hash, and a random session token that the browser matches back to Priya Sharma locally."

## 4. "What stays vs what leaves" & Execution Decisions (1:00 to 1:35)
- Highlight the **What stays vs what leaves** centerpiece (white left column vs. soft lavender `#EDE7FF` shadow column on the right) and scroll right below it to **Execution decisions**:
  > "Anyone can understand it in five seconds: real values with lock icons on the left; blacked out redaction bars and inline `82000 → 50K-1L` buckets on the right. Below that, we see `9 → 6` fields shared, `7` withheld, `205 B → 137 B (33% smaller)`, and **Raw sensitive values sent: 0**. And right underneath, **Execution decisions** shows why `DTI` and `BAND` stayed local in red while only `RISK` ran remotely in green using minimized inputs."

## 5. Offline Parity & Resilience (1:35 to 2:00)
- Point to the **Works offline** Service Worker indicator, then click **Simulate offline** (or switch DevTools Network to **Offline** and reload):
  > "Even if we go offline or reload without a server, our Service Worker serves the app from cache and runs the cached copy of the lender's scoring model on device, giving the **exact same `81 / 100` Approved outcome** with zero raw data ever leaving your browser."
