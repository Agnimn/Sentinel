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
const {
  scoreMinimized,
  DTI_WEIGHTS,
  INCOME_WEIGHTS,
  LOAN_WEIGHTS,
  AGE_WEIGHTS,
} = require('./public/scoring.js');

const app = express();
const PORT = process.env.PORT || 3000;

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

// Remote scoring endpoint — accepts minimized bands only
app.post('/api/score', (req, res) => {
  const validationError = validateMinimizedPayload(req.body);
  if (validationError) {
    console.warn('[SERVER REJECTED]', validationError);
    return res.status(400).json({ error: validationError });
  }

  // Log only after strict enum/key validation so raw PII can never hit server logs
  console.log('[SERVER RECEIVED]', req.body);

  const scored = scoreMinimized(req.body);
  return res.json({
    token: req.body.token,
    score: scored.score,
    decision: scored.decision,
    factors: scored.factors,
  });
});

app.listen(PORT, () => {
  console.log(`DataShadow Web server listening on http://localhost:${PORT}`);
});
