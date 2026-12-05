/**
 * DataShadow Web — Express Backend & Remote Scoring (Phase 5)
 *
 * Serves /public static files and exposes:
 *   GET  /api/health  -> { ok: true }
 *   POST /api/score   -> scores strictly minimized, derived bands only
 */

'use strict';

const path = require('path');
const express = require('express');

const app = express();
const PORT = process.env.PORT || 3000;

// Allowed enum values and weights for the minimized-feature scoring model.
// Total max score = 100 (higher = stronger eligibility profile).

// Weight 1: Debt-to-Income bucket (max 40 pts) — strongest indicator of monthly repayment headroom
const DTI_WEIGHTS = {
  low: { points: 40, label: 'Low DTI (< 30%) gives strong repayment headroom (+40)' },
  mid: { points: 22, label: 'Moderate DTI (30%–50%) requires balanced debt load (+22)' },
  high: { points: 5, label: 'High DTI (> 50%) indicates tight monthly cashflow (+5)' },
};

// Weight 2: Monthly Income band (max 25 pts) — measures overall earning capacity
const INCOME_WEIGHTS = {
  '<25K': { points: 6, label: 'Income band <25K limits loan capacity (+6)' },
  '25-50K': { points: 12, label: 'Income band 25-50K supports modest credit (+12)' },
  '50K-1L': { points: 18, label: 'Income band 50K-1L provides solid repayment capacity (+18)' },
  '1-2L': { points: 22, label: 'Income band 1-2L indicates strong earning capacity (+22)' },
  '2-5L': { points: 24, label: 'Income band 2-5L provides high repayment buffer (+24)' },
  '5L+': { points: 25, label: 'Income band 5L+ provides maximum earning buffer (+25)' },
};

// Weight 3: Requested Loan band (max 20 pts) — smaller credit exposure carries lower default risk
const LOAN_WEIGHTS = {
  '<1L': { points: 20, label: 'Loan band <1L represents low principal exposure (+20)' },
  '1-5L': { points: 16, label: 'Loan band 1-5L represents moderate principal exposure (+16)' },
  '5-20L': { points: 10, label: 'Loan band 5-20L carries elevated principal exposure (+10)' },
  '20L+': { points: 5, label: 'Loan band 20L+ carries high principal exposure (+5)' },
};

// Weight 4: Age band (max 15 pts) — proxy for career stability and remaining earning horizon
const AGE_WEIGHTS = {
  '18-24': { points: 8, label: 'Age band 18-24 reflects early career stage (+8)' },
  '25-30': { points: 13, label: 'Age band 25-30 reflects growing career stability (+13)' },
  '31-40': { points: 15, label: 'Age band 31-40 is peak career stability window (+15)' },
  '41-50': { points: 14, label: 'Age band 41-50 reflects established earning stability (+14)' },
  '51+': { points: 10, label: 'Age band 51+ reflects shorter remaining earning horizon (+10)' },
};

const REQUIRED_KEYS = ['token', 'incomeBand', 'ageBand', 'loanBand', 'dtiBucket'];
const ALLOWED_KEYS = new Set([...REQUIRED_KEYS, 'pseudonymousId']);

const TOKEN_REGEX = /^[a-f0-9]{16}$/i;
const PSEUDONYM_REGEX = /^[a-f0-9]{12}$/i;

// Parse JSON requests with a strict 10kb body limit
app.use(express.json({ limit: '10kb' }));

// Handle malformed JSON or oversized bodies cleanly without leaking internals
app.use((err, req, res, next) => {
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Payload exceeds 10kb limit' });
  }
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({ error: 'Invalid JSON body' });
  }
  return next(err);
});

// Serve frontend static assets from /public
app.use(express.static(path.join(__dirname, 'public')));

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({ ok: true });
});

/**
 * Validate minimized payload strictly: reject missing fields, invalid enum
 * values, or any unexpected extra keys (defense against raw PII leakage).
 */
function validateMinimizedPayload(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return 'Request body must be a JSON object';
  }

  const keys = Object.keys(body);
  const extraKeys = keys.filter((k) => !ALLOWED_KEYS.has(k));
  if (extraKeys.length > 0) {
    return `Unexpected field(s) rejected: ${extraKeys.join(', ')}`;
  }

  for (const key of REQUIRED_KEYS) {
    if (typeof body[key] !== 'string' || !body[key].trim()) {
      return `Missing or invalid required field: ${key}`;
    }
  }

  if (!TOKEN_REGEX.test(body.token)) {
    return 'Invalid token format (expected 16 hex characters)';
  }

  if (!Object.prototype.hasOwnProperty.call(INCOME_WEIGHTS, body.incomeBand)) {
    return 'Invalid incomeBand value';
  }

  if (!Object.prototype.hasOwnProperty.call(AGE_WEIGHTS, body.ageBand)) {
    return 'Invalid ageBand value';
  }

  if (!Object.prototype.hasOwnProperty.call(LOAN_WEIGHTS, body.loanBand)) {
    return 'Invalid loanBand value';
  }

  if (!Object.prototype.hasOwnProperty.call(DTI_WEIGHTS, body.dtiBucket)) {
    return 'Invalid dtiBucket value';
  }

  if (body.pseudonymousId !== undefined) {
    if (typeof body.pseudonymousId !== 'string' || !PSEUDONYM_REGEX.test(body.pseudonymousId)) {
      return 'Invalid pseudonymousId format (expected 12 hex characters)';
    }
  }

  return null;
}

/**
 * Score a validated minimized payload using weighted band lookups.
 */
function scoreMinimizedProfile(payload) {
  const dtiEntry = DTI_WEIGHTS[payload.dtiBucket];
  const incomeEntry = INCOME_WEIGHTS[payload.incomeBand];
  const loanEntry = LOAN_WEIGHTS[payload.loanBand];
  const ageEntry = AGE_WEIGHTS[payload.ageBand];

  const score =
    dtiEntry.points +
    incomeEntry.points +
    loanEntry.points +
    ageEntry.points;

  let decision;
  if (score >= 70) {
    decision = 'approved';
  } else if (score >= 45) {
    decision = 'review';
  } else {
    decision = 'declined';
  }

  return {
    token: payload.token,
    score: score,
    decision: decision,
    factors: [
      dtiEntry.label,
      incomeEntry.label,
      loanEntry.label,
      ageEntry.label,
    ],
  };
}

// Remote scoring endpoint — accepts minimized bands only
app.post('/api/score', (req, res) => {
  const validationError = validateMinimizedPayload(req.body);
  if (validationError) {
    console.warn('[SERVER REJECTED]', validationError);
    return res.status(400).json({ error: validationError });
  }

  // Log only after strict enum/key validation so raw PII can never hit server logs
  console.log('[SERVER RECEIVED]', req.body);

  const scored = scoreMinimizedProfile(req.body);
  return res.json(scored);
});

app.listen(PORT, () => {
  console.log(`DataShadow Web server listening on http://localhost:${PORT}`);
});
