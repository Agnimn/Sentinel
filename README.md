# DataShadow Web

A browser-first loan eligibility checker where sensitive personal and financial data stays on the user's device, and the server only receives minimized, derived features.

## Stack
- **Frontend:** Vanilla HTML, CSS, JavaScript (no frameworks)
- **Backend (Phase 5):** Node.js + Express (single service serving `/public` and `POST /api/score`)

## Build Progress
- [x] **Phase 0:** Project structure & baseline setup
- [x] **Phase 1:** Loan eligibility form + live sensitivity classifier (`public/classifier.js`)
- [ ] **Phase 2:** Computation classification + local/remote router (`public/router.js`)
- [ ] **Phase 3:** Web Worker local compute + offline mode (`public/worker.js`)
- [ ] **Phase 4:** Data minimizer (`public/minimizer.js`)
- [ ] **Phase 5:** Express remote scoring (`server.js`)
- [ ] **Phase 6:** Split-screen transparency panel
- [ ] **Phase 7:** Polish & demo data
- [ ] **Phase 8:** Render deploy & submission prep

## Running Locally (Phase 1)
Serve the `public/` folder with any static HTTP server (e.g. `python -m http.server 3000 -d public`) or open `public/index.html` directly in a browser.
