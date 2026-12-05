/**
 * Sentinel Web: Main App Wiring (Phases 1 to 8)
 *
 * Connects form inputs, sensitivity classifier, execution router, and local
 * Web Worker compute so full eligibility results run in browser even offline.
 */

(function () {
  'use strict';

  const FIELD_NAMES = [
    'name',
    'phone',
    'aadhaar',
    'pan',
    'monthlyIncome',
    'monthlyEmis',
    'age',
    'loanAmount',
    'medicalCondition',
  ];

  const REQUIRED_FIELDS = [
    { name: 'name', label: 'Full Name' },
    { name: 'phone', label: 'Phone Number' },
    { name: 'aadhaar', label: 'Aadhaar Number' },
    { name: 'pan', label: 'PAN Number' },
    { name: 'monthlyIncome', label: 'Monthly Income' },
    { name: 'monthlyEmis', label: 'Monthly EMIs' },
    { name: 'age', label: 'Age' },
    { name: 'loanAmount', label: 'Loan Amount' },
  ];

  const FIELD_LABELS = {
    name: 'Full name',
    phone: 'Phone number',
    aadhaar: 'Aadhaar number',
    pan: 'PAN',
    monthlyIncome: 'Monthly income',
    monthlyEmis: 'Monthly EMIs',
    age: 'Age',
    loanAmount: 'Loan amount',
    medicalCondition: 'Medical condition',
  };

  const DEMO_DATA = {
    name: 'Priya Sharma',
    phone: '9876543210',
    aadhaar: '234567890123',
    pan: 'ABCDE1234F',
    monthlyIncome: '82000',
    monthlyEmis: '18000',
    age: '29',
    loanAmount: '1500000',
    medicalCondition: 'Type 2 diabetes',
  };

  const form = document.getElementById('loan-form');
  const countHighEl = document.getElementById('count-high');
  const countMediumEl = document.getElementById('count-medium');
  const countLowEl = document.getElementById('count-low');
  const decisionLogEl = document.getElementById('decision-log');
  const networkBadgeEl = document.getElementById('network-badge');
  const offlineReadyBadgeEl = document.getElementById('offline-ready-badge');
  const toggleOfflineBtn = document.getElementById('toggle-offline-btn');
  const formErrorEl = document.getElementById('form-error');
  const fillDemoBtn = document.getElementById('fill-demo-btn');
  const resetBtn = document.getElementById('reset-btn');
  const checkBtn = document.getElementById('check-btn');
  const checkSpinnerEl = document.getElementById('check-spinner');
  const checkBtnLabelEl = document.getElementById('check-btn-label');

  const resultPanelEl = document.getElementById('result-panel');
  const computeTimeEl = document.getElementById('compute-time');
  const resultStatusBadgeEl = document.getElementById('result-status-badge');
  const resultEligibleEl = document.getElementById('result-eligible');
  const resultDtiEl = document.getElementById('result-dti');
  const resultScoreEl = document.getElementById('result-score');
  const resultReasonsEl = document.getElementById('result-reasons');

  const finalResultPanelEl = document.getElementById('final-result-panel');
  const finalSourceLabelEl = document.getElementById('final-source-label');
  const finalDecisionBadgeEl = document.getElementById('final-decision-badge');
  const finalFallbackNoteEl = document.getElementById('final-fallback-note');
  const finalApplicantNameEl = document.getElementById('final-applicant-name');
  const finalScoreEl = document.getElementById('final-score');
  const finalTokenEl = document.getElementById('final-token');
  const finalFactorsEl = document.getElementById('final-factors');

  const transparencyPanelEl = document.getElementById('transparency-panel');
  const localFieldsListEl = document.getElementById('local-fields-list');
  const transformArrowsListEl = document.getElementById('transform-arrows-list');
  const sentPayloadTagEl = document.getElementById('sent-payload-tag');
  const sentPayloadJsonEl = document.getElementById('sent-payload-json');
  const statFieldsEl = document.getElementById('stat-fields');
  const statWithheldEl = document.getElementById('stat-withheld');
  const statBytesEl = document.getElementById('stat-bytes');
  const statLeaksEl = document.getElementById('stat-leaks');
  const executionTimelineEl = document.getElementById('execution-timeline');

  // Local override for testing offline routing without disabling OS network
  let simulatedOffline = false;

  // Singleton Web Worker instance + pending promise map keyed by job id
  let computeWorker = null;
  let nextJobId = 1;
  const pendingJobs = new Map();

  // Local-only in-memory map of session token -> applicant name (never sent)
  const sessionTokenNames = new Map();
  let lastPayloadBytes = 0;

  /**
   * Effective connectivity seen by the execution router.
   * @returns {boolean}
   */
  function getEffectiveOnline() {
    return navigator.onLine && !simulatedOffline;
  }

  /**
   * Read current values for all form fields.
   * @returns {Record<string, string>}
   */
  function getFormValues() {
    const values = {};
    for (const name of FIELD_NAMES) {
      const input = document.getElementById(name);
      values[name] = input ? input.value : '';
    }
    return values;
  }

  /**
   * Display or clear a visible form/worker error message.
   * @param {string} message
   */
  function showFormError(message) {
    if (!formErrorEl) return;
    if (!message) {
      formErrorEl.textContent = '';
      formErrorEl.classList.add('hidden');
      return;
    }
    formErrorEl.textContent = message;
    formErrorEl.classList.remove('hidden');
  }

  /**
   * Set or clear an inline error message for a specific field.
   * @param {string} fieldName
   * @param {string} message
   */
  function setFieldError(fieldName, message) {
    const input = document.getElementById(fieldName);
    const errorEl = document.getElementById(`error-${fieldName}`);

    if (input) {
      input.classList.toggle('input-invalid', Boolean(message));
      input.setAttribute('aria-invalid', message ? 'true' : 'false');
    }

    if (errorEl) {
      errorEl.textContent = message || '';
      errorEl.classList.toggle('hidden', !message);
    }
  }

  /**
   * Clear invalid highlight borders and inline errors from all inputs.
   */
  function clearInvalidHighlights() {
    for (const name of FIELD_NAMES) {
      setFieldError(name, '');
    }
  }

  /**
   * Validate all required fields and formats inline before running compute.
   * @param {Record<string, string>} values
   * @returns {string | null} Summary error message, or null when valid
   */
  function validateForm(values) {
    clearInvalidHighlights();
    let firstInvalidEl = null;
    let errorCount = 0;

    function flagError(fieldName, message) {
      setFieldError(fieldName, message);
      errorCount += 1;
      if (!firstInvalidEl) {
        firstInvalidEl = document.getElementById(fieldName);
      }
    }

    // 1. Required non-empty checks
    for (const field of REQUIRED_FIELDS) {
      const raw = String(values[field.name] || '').trim();
      if (!raw) {
        flagError(field.name, `Enter ${field.label.toLowerCase()}.`);
      }
    }

    // 2. Format checks (only when non-empty so we don't overwrite required message)
    const phoneDigits = String(values.phone || '').replace(/[\s-]/g, '').trim();
    if (String(values.phone || '').trim() && !/^\d{10}$/.test(phoneDigits)) {
      flagError('phone', 'Phone must be 10 digits.');
    }

    const aadhaarDigits = String(values.aadhaar || '').replace(/[\s-]/g, '').trim();
    if (String(values.aadhaar || '').trim() && !/^\d{12}$/.test(aadhaarDigits)) {
      flagError('aadhaar', 'Aadhaar must be 12 digits.');
    }

    const panVal = String(values.pan || '').trim();
    if (panVal && !/^[A-Z]{5}[0-9]{4}[A-Z]$/i.test(panVal)) {
      flagError('pan', 'PAN must look like ABCDE1234F.');
    }

    // 3. Numeric range checks (no empty or negative numbers)
    if (String(values.monthlyIncome || '').trim()) {
      const income = Number(values.monthlyIncome);
      if (Number.isNaN(income) || income <= 0) {
        flagError('monthlyIncome', 'Monthly income must be greater than 0.');
      }
    }

    if (String(values.monthlyEmis || '').trim()) {
      const emis = Number(values.monthlyEmis);
      if (Number.isNaN(emis) || emis < 0) {
        flagError('monthlyEmis', 'Monthly EMIs must be 0 or greater.');
      }
    }

    if (String(values.age || '').trim()) {
      const age = Number(values.age);
      if (Number.isNaN(age) || age < 18 || age > 100) {
        flagError('age', 'Age must be 18 to 100.');
      }
    }

    if (String(values.loanAmount || '').trim()) {
      const loan = Number(values.loanAmount);
      if (Number.isNaN(loan) || loan <= 0) {
        flagError('loanAmount', 'Loan amount must be greater than 0.');
      }
    }

    if (errorCount > 0) {
      if (firstInvalidEl) firstInvalidEl.focus();
      return 'Fix the highlighted fields below.';
    }

    return null;
  }

  /**
   * Lazily create and wire the singleton local compute Web Worker.
   * @returns {Worker}
   */
  function getComputeWorker() {
    if (computeWorker) return computeWorker;

    if (typeof Worker === 'undefined') {
      throw new Error('Web Workers are not supported in this browser.');
    }

    computeWorker = new Worker('worker.js');

    computeWorker.onmessage = function (event) {
      const msg = event.data || {};
      const pending = pendingJobs.get(msg.id);
      if (!pending) return;

      pendingJobs.delete(msg.id);
      if (msg.error) {
        pending.reject(new Error(msg.error));
      } else {
        pending.resolve(msg.result);
      }
    };

    computeWorker.onerror = function (event) {
      const errMsg =
        event && event.message
          ? `Local worker error: ${event.message}`
          : 'Local Web Worker failed to execute.';
      for (const [, pending] of pendingJobs) {
        pending.reject(new Error(errMsg));
      }
      pendingJobs.clear();
      computeWorker = null;
    };

    computeWorker.onmessageerror = function () {
      const errMsg = 'Failed to deserialize response from local Web Worker.';
      for (const [, pending] of pendingJobs) {
        pending.reject(new Error(errMsg));
      }
      pendingJobs.clear();
    };

    return computeWorker;
  }

  /**
   * Run local DTI, risk score, and eligibility calculation in the Web Worker.
   * @param {Record<string, string|number>} formValues
   * @returns {Promise<{ dti: number, dtiBucket: string, localRiskScore: number, localEligible: boolean, reasons: string[] }>}
   */
  function runLocalCompute(formValues) {
    return new Promise(function (resolve, reject) {
      let worker;
      try {
        worker = getComputeWorker();
      } catch (err) {
        reject(err);
        return;
      }

      const id = nextJobId++;
      pendingJobs.set(id, { resolve: resolve, reject: reject });

      worker.postMessage({
        type: 'compute',
        id: id,
        data: {
          monthlyIncome: Number(formValues.monthlyIncome),
          monthlyEmis: Number(formValues.monthlyEmis),
          age: Number(formValues.age),
          loanAmount: Number(formValues.loanAmount),
        },
      });
    });
  }

  /**
   * Render the local eligibility computation result card.
   * @param {{ dti: number, dtiBucket: string, localRiskScore: number, localEligible: boolean, reasons: string[] }} result
   * @param {number} elapsedMs
   */
  function renderResultCard(result, elapsedMs) {
    if (!resultPanelEl) return;

    const isOnline = getEffectiveOnline();
    const modeSuffix = isOnline ? '' : ' (offline mode)';

    computeTimeEl.textContent = `computed on your device in ${elapsedMs.toFixed(2)} ms${modeSuffix}`;

    resultStatusBadgeEl.classList.remove('result-badge-eligible', 'result-badge-ineligible');
    if (result.localEligible) {
      resultStatusBadgeEl.classList.add('result-badge-eligible');
      resultStatusBadgeEl.textContent = 'Eligible';
      resultEligibleEl.textContent = 'Eligible';
    } else {
      resultStatusBadgeEl.classList.add('result-badge-ineligible');
      resultStatusBadgeEl.textContent = 'Not eligible';
      resultEligibleEl.textContent = 'Not eligible';
    }

    const dtiPercent = (result.dti * 100).toFixed(1);
    resultDtiEl.textContent = `${dtiPercent}% (${result.dtiBucket})`;
    resultScoreEl.textContent = `${result.localRiskScore} / 100`;

    resultReasonsEl.textContent = '';
    for (const reason of result.reasons || []) {
      const li = document.createElement('li');
      li.textContent = reason;
      resultReasonsEl.appendChild(li);
    }

    resultPanelEl.classList.remove('hidden');
  }

  /**
   * Render the sensitivity badge for a single field.
   * @param {string} fieldName
   * @param {string} value
   * @param {{ level: 'low' | 'medium' | 'high', reason: string }} classification
   */
  function updateBadge(fieldName, value, classification) {
    const badge = document.getElementById(`badge-${fieldName}`);
    if (!badge) return;

    const isEmpty = !String(value || '').trim();
    const levelTitles = {
      high: 'Kept local',
      medium: 'Bucketed',
      low: 'Safe',
    };
    const prefix = levelTitles[classification.level] || 'Safe';

    badge.textContent = isEmpty ? classification.reason : `${prefix}: ${classification.reason}`;
    badge.dataset.level = classification.level;

    badge.classList.remove('badge-high', 'badge-medium', 'badge-low', 'badge-empty');
    if (isEmpty) {
      badge.classList.add('badge-empty');
    } else {
      badge.classList.add(`badge-${classification.level}`);
    }
  }

  /**
   * Update the network/offline badge and toggle button UI.
   */
  function updateNetworkUI() {
    const isOnline = getEffectiveOnline();

    if (networkBadgeEl) {
      networkBadgeEl.classList.remove('status-online', 'status-offline');
      if (isOnline) {
        networkBadgeEl.classList.add('status-online');
        networkBadgeEl.textContent = 'Online';
      } else {
        networkBadgeEl.classList.add('status-offline');
        networkBadgeEl.textContent = simulatedOffline ? 'Simulated offline' : 'Offline';
      }
    }

    if (toggleOfflineBtn) {
      toggleOfflineBtn.classList.toggle('active', simulatedOffline);
      toggleOfflineBtn.setAttribute('aria-pressed', String(simulatedOffline));
      toggleOfflineBtn.textContent = simulatedOffline ? 'Simulate offline: ON' : 'Simulate offline';
    }
  }

  /**
   * Run decideExecution for every computation and render the Execution Decisions log.
   * @param {Record<string, { level: string, reason: string }>} fieldLevels
   */
  function renderExecutionDecisions(fieldLevels) {
    if (!decisionLogEl || !window.SentinelRouter) return;

    const isOnline = getEffectiveOnline();
    const computations = window.SentinelRouter.COMPUTATIONS;
    decisionLogEl.textContent = '';

    for (const comp of computations) {
      const decision = window.SentinelRouter.decideExecution(
        comp,
        fieldLevels,
        isOnline,
        lastPayloadBytes
      );
      const isRemote = decision.target === 'remote';
      const targetUpper = decision.target.toUpperCase();

      const item = document.createElement('li');
      item.className = `decision-item ${isRemote ? 'decision-remote' : 'decision-local'}`;

      const pill = document.createElement('span');
      pill.className = 'decision-pill';
      pill.textContent = targetUpper;

      const body = document.createElement('div');
      body.className = 'decision-body';

      const text = document.createElement('span');
      text.className = 'decision-line';
      text.textContent = `${comp.id.toUpperCase()} (${comp.label}): ${targetUpper}, ${decision.reason}`;

      const meta = document.createElement('div');
      meta.className = 'decision-meta';

      const inputsChip = document.createElement('span');
      inputsChip.className = 'decision-chip';
      inputsChip.textContent = `inputs: ${(comp.inputs || []).join(', ')}`;

      const costChip = document.createElement('span');
      costChip.className = 'decision-chip';
      costChip.textContent = `cost: ${comp.cost}`;

      const modelChip = document.createElement('span');
      modelChip.className = 'decision-chip';
      modelChip.textContent = `server model: ${comp.needsServerModel ? 'yes' : 'no'}`;

      meta.appendChild(inputsChip);
      meta.appendChild(costChip);
      meta.appendChild(modelChip);

      body.appendChild(text);
      body.appendChild(meta);

      item.appendChild(pill);
      item.appendChild(body);
      decisionLogEl.appendChild(item);
    }
  }

  /**
   * Classify all fields, update summary counters, and refresh router decisions.
   */
  function refreshApp() {
    const values = getFormValues();
    const results = window.SentinelClassifier.classifyForm(values);

    const counts = { high: 0, medium: 0, low: 0 };

    for (const name of FIELD_NAMES) {
      const res = results[name];
      updateBadge(name, values[name], res);
      counts[res.level] += 1;
    }

    countHighEl.textContent = String(counts.high);
    countMediumEl.textContent = String(counts.medium);
    countLowEl.textContent = String(counts.low);

    updateNetworkUI();
    renderExecutionDecisions(results);
  }

  /**
   * Send minimized payload to POST /api/score with a 5-second AbortController timeout.
   * @param {object} payload
   * @returns {Promise<{ token: string, score: number, decision: string, factors: string[] }>}
   */
  async function postRemoteScore(payload) {
    const controller = new AbortController();
    const timerId = setTimeout(function () {
      controller.abort();
    }, 5000);

    try {
      const response = await fetch('/api/score', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errBody = await response.json().catch(function () {
          return {};
        });
        throw new Error(errBody.error || `Server error (${response.status})`);
      }

      return await response.json();
    } finally {
      clearTimeout(timerId);
    }
  }

  /**
   * Render the Phase 5 "Final result" card showing remote or local fallback outcome.
   */
  function renderFinalResultCard(options) {
    if (!finalResultPanelEl) return;

    finalSourceLabelEl.textContent = options.sourceText;
    finalSourceLabelEl.classList.toggle('final-source-local', !options.isRemote);

    if (options.fallbackMessage) {
      finalFallbackNoteEl.textContent = options.fallbackMessage;
      finalFallbackNoteEl.classList.remove('hidden');
    } else {
      finalFallbackNoteEl.textContent = '';
      finalFallbackNoteEl.classList.add('hidden');
    }

    finalDecisionBadgeEl.classList.remove(
      'result-badge-eligible',
      'result-badge-review',
      'result-badge-ineligible'
    );
    const decisionText = String(options.decision || 'review');
    finalDecisionBadgeEl.textContent = decisionText.charAt(0).toUpperCase() + decisionText.slice(1);

    if (options.decision === 'approved') {
      finalDecisionBadgeEl.classList.add('result-badge-eligible');
    } else if (options.decision === 'review') {
      finalDecisionBadgeEl.classList.add('result-badge-review');
    } else {
      finalDecisionBadgeEl.classList.add('result-badge-ineligible');
    }

    finalApplicantNameEl.textContent = options.applicantName || 'Applicant';
    finalScoreEl.textContent = `${options.score} / 100`;
    finalTokenEl.textContent = options.token || 'Pending';

    finalFactorsEl.textContent = '';
    for (const factor of options.factors || []) {
      const li = document.createElement('li');
      li.textContent = factor;
      finalFactorsEl.appendChild(li);
    }

    finalResultPanelEl.classList.remove('hidden');
  }

  /**
   * Format current local clock time with milliseconds for timeline entries.
   * @returns {string}
   */
  function formatStepTimestamp() {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    const ms = String(now.getMilliseconds()).padStart(3, '0');
    return `${hh}:${mm}:${ss}.${ms}`;
  }

  /**
   * Create a small SVG lock icon for withheld raw fields.
   * @returns {SVGElement}
   */
  function createLockIcon() {
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('width', '12');
    svg.setAttribute('height', '12');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2.2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-label', 'Withheld on device');

    const rect = document.createElementNS(svgNS, 'rect');
    rect.setAttribute('x', '3');
    rect.setAttribute('y', '11');
    rect.setAttribute('width', '18');
    rect.setAttribute('height', '11');
    rect.setAttribute('rx', '2');

    const path = document.createElementNS(svgNS, 'path');
    path.setAttribute('d', 'M7 11V7a5 5 0 0 1 10 0v4');

    svg.appendChild(rect);
    svg.appendChild(path);
    return svg;
  }

  /**
   * Render pretty-printed JSON with safe DOM-based syntax highlighting.
   * @param {HTMLElement} container
   * @param {object} payload
   */
  function renderSyntaxHighlightedJson(container, payload) {
    container.textContent = '';
    const jsonText = JSON.stringify(payload, null, 2);
    const tokenPattern = /("(\\u[a-zA-Z0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+\-]?\d+)?)/g;

    let lastIndex = 0;
    let match;
    while ((match = tokenPattern.exec(jsonText)) !== null) {
      if (match.index > lastIndex) {
        const punct = document.createElement('span');
        punct.className = 'json-punct';
        punct.textContent = jsonText.slice(lastIndex, match.index);
        container.appendChild(punct);
      }

      const token = match[0];
      const span = document.createElement('span');
      if (token.startsWith('"')) {
        span.className = token.endsWith(':') ? 'json-key' : 'json-string';
      } else {
        span.className = 'json-number';
      }
      span.textContent = token;
      container.appendChild(span);

      lastIndex = tokenPattern.lastIndex;
    }

    if (lastIndex < jsonText.length) {
      const tail = document.createElement('span');
      tail.className = 'json-punct';
      tail.textContent = jsonText.slice(lastIndex);
      container.appendChild(tail);
    }
  }

  /**
   * Compute raw sensitive leak count using assertNoRawLeak.
   * @param {object} payload
   * @param {Record<string, string>} rawValues
   * @returns {number}
   */
  function computeRawLeakCount(payload, rawValues) {
    try {
      window.SentinelMinimizer.assertNoRawLeak(payload, rawValues);
      return 0;
    } catch (err) {
      return 1;
    }
  }

  /**
   * Render the hero "What stays vs what leaves" shadow dossier.
   */
  function renderTransparencyPanel(info) {
    if (!transparencyPanelEl) return;

    const values = info.values;
    const fieldLevels = info.fieldLevels;
    const minimized = info.minimized;
    const withheldSet = new Set(minimized.withheldFields || []);
    const levelNames = { high: 'Sensitive', medium: 'Minimized', low: 'Safe' };
    const methodLabels = {
      bucketing: 'bucketed',
      'derived-dti-bucket': 'derived ratio',
      'salted-sha256': 'salted hash',
    };

    const transformByField = new Map();
    for (const t of minimized.transformations || []) {
      transformByField.set(t.field, t);
    }

    // 1. Left column: real values kept on the user's device
    localFieldsListEl.textContent = '';
    for (const fieldName of FIELD_NAMES) {
      const classification = fieldLevels[fieldName] || { level: 'low', reason: '' };
      const rawVal = String(values[fieldName] || '').trim();
      const isWithheld = withheldSet.has(fieldName);
      const labelText = FIELD_LABELS[fieldName] || fieldName;

      const li = document.createElement('li');
      li.className = 'dossier-row';

      const meta = document.createElement('div');
      meta.className = 'dossier-row-meta';

      const nameRow = document.createElement('span');
      nameRow.className = 'dossier-key';
      if (isWithheld) {
        const lockWrap = document.createElement('span');
        lockWrap.className = 'lock-icon';
        lockWrap.title = 'Kept on your device';
        lockWrap.appendChild(createLockIcon());
        nameRow.appendChild(lockWrap);
      }
      const nameText = document.createElement('span');
      nameText.textContent = labelText;
      nameRow.appendChild(nameText);

      const valueSpan = document.createElement('span');
      valueSpan.className = 'dossier-val';
      valueSpan.textContent = rawVal || 'Not provided';

      meta.appendChild(nameRow);
      meta.appendChild(valueSpan);

      const badge = document.createElement('span');
      badge.className = `badge badge-${classification.level}`;
      badge.textContent = levelNames[classification.level] || 'Safe';

      li.appendChild(meta);
      li.appendChild(badge);
      localFieldsListEl.appendChild(li);
    }

    // 2. Right column: the same record as a redacted / transformed shadow
    transformArrowsListEl.textContent = '';
    for (const fieldName of FIELD_NAMES) {
      const labelText = FIELD_LABELS[fieldName] || fieldName;
      const rawVal = String(values[fieldName] || '').trim();
      const transform = transformByField.get(fieldName);

      const li = document.createElement('li');
      li.className = 'dossier-row';

      const meta = document.createElement('div');
      meta.className = 'dossier-row-meta';

      const keyRow = document.createElement('span');
      keyRow.className = 'dossier-key';
      keyRow.textContent = labelText;
      meta.appendChild(keyRow);

      if (transform) {
        const row = document.createElement('div');
        row.className = 'shadow-transform';

        const fromSpan = document.createElement('span');
        fromSpan.className = 'shadow-from';
        fromSpan.textContent = fieldName === 'aadhaar' ? '12 digit ID' : String(transform.from);

        const arrowSpan = document.createElement('span');
        arrowSpan.className = 'shadow-arrow';
        arrowSpan.textContent = '→';

        const toSpan = document.createElement('span');
        toSpan.className = 'shadow-to';
        toSpan.textContent = String(transform.to);

        const methodSpan = document.createElement('span');
        methodSpan.className = 'shadow-method';
        methodSpan.textContent = methodLabels[transform.method] || transform.method;

        row.appendChild(fromSpan);
        row.appendChild(arrowSpan);
        row.appendChild(toSpan);
        row.appendChild(methodSpan);
        meta.appendChild(row);
      } else {
        const redactWrap = document.createElement('div');
        redactWrap.className = 'shadow-redacted-wrap';

        const bar = document.createElement('span');
        bar.className = 'redaction-bar';
        bar.setAttribute('aria-label', 'Redacted on device');
        const barWidth = Math.max(56, Math.min(148, (rawVal.length || 6) * 9));
        bar.style.width = `${barWidth}px`;

        const label = document.createElement('span');
        label.className = 'redacted-label';
        label.textContent = rawVal ? 'Withheld on device' : 'Not sent';

        redactWrap.appendChild(bar);
        redactWrap.appendChild(label);
        meta.appendChild(redactWrap);
      }

      li.appendChild(meta);
      transformArrowsListEl.appendChild(li);
    }

    // 3. Exact JSON payload sent (or held offline)
    sentPayloadTagEl.classList.remove('badge-low', 'badge-medium');
    if (info.remoteSent) {
      sentPayloadTagEl.classList.add('badge-low');
      sentPayloadTagEl.textContent = 'Sent to server';
    } else {
      sentPayloadTagEl.classList.add('badge-medium');
      sentPayloadTagEl.textContent = 'Held on device (offline)';
    }
    renderSyntaxHighlightedJson(sentPayloadJsonEl, minimized.payload);

    // 4. Stats bar
    const collectedCount = FIELD_NAMES.length;
    const sentCount = Object.keys(minimized.payload || {}).length;
    const reductionPct = minimized.bytesRaw > 0
      ? Math.max(0, Math.round(((minimized.bytesRaw - minimized.bytesSent) / minimized.bytesRaw) * 100))
      : 0;
    const leakCount = computeRawLeakCount(minimized.payload, values);

    statFieldsEl.textContent = `${collectedCount} → ${sentCount}`;
    statWithheldEl.textContent = String((minimized.withheldFields || []).length);
    statBytesEl.textContent = `${minimized.bytesRaw} B → ${minimized.bytesSent} B (${reductionPct}% smaller)`;
    statLeaksEl.textContent = String(leakCount);
    statLeaksEl.classList.toggle('stat-safe', leakCount === 0);
    statLeaksEl.classList.toggle('stat-danger', leakCount > 0);

    // 5. Execution timeline
    executionTimelineEl.textContent = '';
    for (const step of info.timelineSteps || []) {
      const li = document.createElement('li');
      const modeClass = step.status === 'remote'
        ? 'timeline-remote'
        : step.status === 'skipped'
          ? 'timeline-skipped'
          : 'timeline-local';
      li.className = `timeline-step ${modeClass}`;

      const title = document.createElement('span');
      title.className = 'timeline-step-title';
      title.textContent = step.label;

      const time = document.createElement('span');
      time.className = 'timeline-step-time';
      time.textContent = step.timestamp;

      li.appendChild(title);
      li.appendChild(time);
      executionTimelineEl.appendChild(li);
    }

    transparencyPanelEl.classList.remove('hidden');
  }

  /**
   * Toggle loading spinner and disabled button state during compute/fetch.
   * @param {boolean} isLoading
   */
  function setCheckLoading(isLoading) {
    if (checkBtn) checkBtn.disabled = isLoading;
    if (fillDemoBtn) fillDemoBtn.disabled = isLoading;
    if (resetBtn) resetBtn.disabled = isLoading;
    if (checkSpinnerEl) checkSpinnerEl.classList.toggle('hidden', !isLoading);
    if (checkBtnLabelEl) {
      checkBtnLabelEl.textContent = isLoading ? 'Checking eligibility...' : 'Check eligibility';
    }
  }

  /**
   * Fill the form with realistic fake demo data and trigger live classification.
   */
  function fillDemoData() {
    clearInvalidHighlights();
    showFormError('');

    for (const name of FIELD_NAMES) {
      const input = document.getElementById(name);
      if (input && Object.prototype.hasOwnProperty.call(DEMO_DATA, name)) {
        input.value = DEMO_DATA[name];
      }
    }

    refreshApp();
  }

  /**
   * Clear form inputs, error states, and all result/transparency panels.
   */
  function resetApp() {
    if (form) form.reset();
    clearInvalidHighlights();
    showFormError('');
    lastPayloadBytes = 0;

    if (resultPanelEl) resultPanelEl.classList.add('hidden');
    if (finalResultPanelEl) finalResultPanelEl.classList.add('hidden');
    if (transparencyPanelEl) transparencyPanelEl.classList.add('hidden');

    refreshApp();
  }

  /**
   * Handle "Check Eligibility" form submission.
   * @param {SubmitEvent} event
   */
  async function handleEligibilityCheck(event) {
    event.preventDefault();

    const values = getFormValues();
    const validationError = validateForm(values);
    if (validationError) {
      showFormError(validationError);
      return;
    }

    showFormError('');
    setCheckLoading(true);

    try {
      const timelineSteps = [];

      const fieldLevels = window.SentinelClassifier.classifyForm(values);
      timelineSteps.push({
        label: 'Classified',
        status: 'local',
        timestamp: formatStepTimestamp(),
      });

      const startTime = performance.now();
      const result = await runLocalCompute(values);
      const elapsedMs = performance.now() - startTime;
      renderResultCard(result, elapsedMs);

      if (window.SentinelMinimizer) {
        const minimized = await window.SentinelMinimizer.minimize(
          values,
          result,
          fieldLevels
        );
        window.SentinelMinimizer.assertNoRawLeak(minimized.payload, values);

        // Keep token -> name mapping strictly in browser memory
        sessionTokenNames.set(minimized.payload.token, values.name);
        lastPayloadBytes = minimized.bytesSent;

        // Log only the minimized payload (never raw inputs or transformations)
        console.log('[Sentinel] Minimized payload:', minimized.payload);
        renderExecutionDecisions(fieldLevels);

        // Route the final risk score computation (remote if online & minimized)
        const riskComp = window.SentinelRouter.COMPUTATIONS.find(function (c) {
          return c.id === 'risk';
        });
        const riskDecision = riskComp
          ? window.SentinelRouter.decideExecution(
              riskComp,
              fieldLevels,
              getEffectiveOnline(),
              minimized.bytesSent
            )
          : { target: 'local', reason: 'Risk computation missing' };

        timelineSteps.push({
          label: 'Routed',
          status: 'local',
          timestamp: formatStepTimestamp(),
        });
        timelineSteps.push({
          label: `Local compute (${elapsedMs.toFixed(1)} ms)`,
          status: 'local',
          timestamp: formatStepTimestamp(),
        });
        timelineSteps.push({
          label: 'Minimized',
          status: 'local',
          timestamp: formatStepTimestamp(),
        });

        let remoteSent = false;

        if (riskDecision.target === 'remote') {
          const remoteStart = performance.now();
          try {
            const remoteData = await postRemoteScore(minimized.payload);
            const remoteMs = performance.now() - remoteStart;
            if (
              !remoteData ||
              remoteData.token !== minimized.payload.token ||
              !sessionTokenNames.has(remoteData.token)
            ) {
              throw new Error('Session token mismatch from server');
            }

            remoteSent = true;
            timelineSteps.push({
              label: `Remote score (${remoteMs.toFixed(1)} ms)`,
              status: 'remote',
              timestamp: formatStepTimestamp(),
            });
            timelineSteps.push({
              label: 'Result (remote)',
              status: 'remote',
              timestamp: formatStepTimestamp(),
            });

            // Match returned token back to the user's name stored only in browser memory
            const matchedName = sessionTokenNames.get(remoteData.token);
            renderFinalResultCard({
              applicantName: matchedName,
              score: remoteData.score,
              decision: remoteData.decision,
              factors: remoteData.factors,
              token: remoteData.token,
              sourceText: 'Scored remotely on minimized data',
              isRemote: true,
              fallbackMessage: '',
            });
          } catch (remoteErr) {
            const cachedScore = window.SentinelScoring.scoreMinimized(minimized.payload);
            timelineSteps.push({
              label: 'Remote score (skipped, unreachable)',
              status: 'skipped',
              timestamp: formatStepTimestamp(),
            });
            timelineSteps.push({
              label: 'Result (cached model)',
              status: 'local',
              timestamp: formatStepTimestamp(),
            });

            const matchedName = sessionTokenNames.get(minimized.payload.token);
            renderFinalResultCard({
              applicantName: matchedName,
              score: cachedScore.score,
              decision: cachedScore.decision,
              factors: cachedScore.factors,
              token: minimized.payload.token,
              sourceText: 'Scored on your device using the cached model',
              isRemote: false,
              fallbackMessage: 'Server unreachable, used local result',
            });
          }
        } else {
          const cachedScore = window.SentinelScoring.scoreMinimized(minimized.payload);
          timelineSteps.push({
            label: 'Remote score (skipped, offline)',
            status: 'skipped',
            timestamp: formatStepTimestamp(),
          });
          timelineSteps.push({
            label: 'Result (cached model)',
            status: 'local',
            timestamp: formatStepTimestamp(),
          });

          const matchedName = sessionTokenNames.get(minimized.payload.token);
          renderFinalResultCard({
            applicantName: matchedName,
            score: cachedScore.score,
            decision: cachedScore.decision,
            factors: cachedScore.factors,
            token: minimized.payload.token,
            sourceText: 'Scored on your device using the cached model',
            isRemote: false,
            fallbackMessage: 'Server unreachable, used local result',
          });
        }

        renderTransparencyPanel({
          values: values,
          fieldLevels: fieldLevels,
          minimized: minimized,
          remoteSent: remoteSent,
          timelineSteps: timelineSteps,
        });
      }
    } catch (err) {
      showFormError(err && err.message ? err.message : 'Unable to run local computation.');
    } finally {
      setCheckLoading(false);
    }
  }

  // Live classification + routing as the user types
  for (const name of FIELD_NAMES) {
    const input = document.getElementById(name);
    if (!input) continue;
    input.addEventListener('input', function () {
      setFieldError(name, '');
      refreshApp();
    });
    input.addEventListener('change', refreshApp);
  }

  // Demo & Reset action buttons
  if (fillDemoBtn) {
    fillDemoBtn.addEventListener('click', fillDemoData);
  }
  if (resetBtn) {
    resetBtn.addEventListener('click', resetApp);
  }

  // Re-route when browser connectivity changes
  window.addEventListener('online', refreshApp);
  window.addEventListener('offline', refreshApp);

  // Toggle simulated offline mode
  if (toggleOfflineBtn) {
    toggleOfflineBtn.addEventListener('click', function () {
      simulatedOffline = !simulatedOffline;
      refreshApp();
    });
  }

  // Run validation + local Web Worker computation on submit
  if (form) {
    form.addEventListener('submit', handleEligibilityCheck);
  }

  /**
   * Register the offline static-asset Service Worker silently and reveal the
   * "Works offline" badge once the cache is ready.
   */
  function registerOfflineServiceWorker() {
    if (!('serviceWorker' in navigator)) return;

    const hadController = Boolean(navigator.serviceWorker.controller);
    let refreshing = false;

    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (!hadController || refreshing) return;
      refreshing = true;
      window.location.reload();
    });

    navigator.serviceWorker
      .register('/sw.js')
      .then(function () {
        return navigator.serviceWorker.ready;
      })
      .then(function () {
        if (offlineReadyBadgeEl) {
          offlineReadyBadgeEl.classList.remove('hidden');
        }
      })
      .catch(function () {
        // Service Worker unavailable (e.g. insecure origin or blocked); fail silently
      });
  }

  // Initial pass on load
  refreshApp();
  window.addEventListener('load', registerOfflineServiceWorker);
})();
