/**
 * DataShadow Web — Main App Wiring (Phases 1–3)
 *
 * Connects form inputs, sensitivity classifier, execution router, and local
 * Web Worker compute so full eligibility results run in-browser even offline.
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

  const form = document.getElementById('loan-form');
  const countHighEl = document.getElementById('count-high');
  const countMediumEl = document.getElementById('count-medium');
  const countLowEl = document.getElementById('count-low');
  const decisionLogEl = document.getElementById('decision-log');
  const networkBadgeEl = document.getElementById('network-badge');
  const toggleOfflineBtn = document.getElementById('toggle-offline-btn');
  const formErrorEl = document.getElementById('form-error');
  const checkBtn = document.getElementById('check-btn');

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
   * Clear invalid highlight borders from all inputs.
   */
  function clearInvalidHighlights() {
    for (const name of FIELD_NAMES) {
      const input = document.getElementById(name);
      if (input) input.classList.remove('input-invalid');
    }
  }

  /**
   * Validate required fields before running local computation.
   * @param {Record<string, string>} values
   * @returns {string | null} Error message, or null when valid
   */
  function validateForm(values) {
    clearInvalidHighlights();
    const missingLabels = [];
    let firstInvalidEl = null;

    for (const field of REQUIRED_FIELDS) {
      const raw = String(values[field.name] || '').trim();
      if (!raw) {
        missingLabels.push(field.label);
        const input = document.getElementById(field.name);
        if (input) {
          input.classList.add('input-invalid');
          if (!firstInvalidEl) firstInvalidEl = input;
        }
      }
    }

    if (missingLabels.length > 0) {
      if (firstInvalidEl) firstInvalidEl.focus();
      return `Please fill in required fields: ${missingLabels.join(', ')}.`;
    }

    const numericChecks = [
      {
        name: 'monthlyIncome',
        valid: Number(values.monthlyIncome) > 0,
        message: 'Monthly Income must be greater than 0.',
      },
      {
        name: 'monthlyEmis',
        valid: Number(values.monthlyEmis) >= 0 && !Number.isNaN(Number(values.monthlyEmis)),
        message: 'Monthly EMIs must be 0 or greater.',
      },
      {
        name: 'age',
        valid: Number(values.age) >= 18 && Number(values.age) <= 100,
        message: 'Age must be between 18 and 100.',
      },
      {
        name: 'loanAmount',
        valid: Number(values.loanAmount) > 0,
        message: 'Loan Amount must be greater than 0.',
      },
    ];

    for (const check of numericChecks) {
      if (!check.valid) {
        const input = document.getElementById(check.name);
        if (input) {
          input.classList.add('input-invalid');
          input.focus();
        }
        return check.message;
      }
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

    computeTimeEl.textContent = `computed locally in ${elapsedMs.toFixed(2)} ms${modeSuffix}`;

    resultStatusBadgeEl.classList.remove('result-badge-eligible', 'result-badge-ineligible');
    if (result.localEligible) {
      resultStatusBadgeEl.classList.add('result-badge-eligible');
      resultStatusBadgeEl.textContent = 'ELIGIBLE';
      resultEligibleEl.textContent = 'Eligible (Local)';
    } else {
      resultStatusBadgeEl.classList.add('result-badge-ineligible');
      resultStatusBadgeEl.textContent = 'NOT ELIGIBLE';
      resultEligibleEl.textContent = 'Not Eligible (Local)';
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
    const levelLabel = classification.level.toUpperCase();

    badge.textContent = `${levelLabel} · ${classification.reason}`;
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
        networkBadgeEl.textContent = 'ONLINE';
      } else {
        networkBadgeEl.classList.add('status-offline');
        networkBadgeEl.textContent = simulatedOffline ? 'OFFLINE (Simulated)' : 'OFFLINE';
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
    if (!decisionLogEl || !window.DataShadowRouter) return;

    const isOnline = getEffectiveOnline();
    const computations = window.DataShadowRouter.COMPUTATIONS;
    decisionLogEl.textContent = '';

    for (const comp of computations) {
      const decision = window.DataShadowRouter.decideExecution(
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

      const text = document.createElement('span');
      text.className = 'decision-line';
      text.textContent = `${comp.id.toUpperCase()} (${comp.label}) -> ${targetUpper}: ${decision.reason}`;

      item.appendChild(pill);
      item.appendChild(text);
      decisionLogEl.appendChild(item);
    }
  }

  /**
   * Classify all fields, update summary counters, and refresh router decisions.
   */
  function refreshApp() {
    const values = getFormValues();
    const results = window.DataShadowClassifier.classifyForm(values);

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
    const decisionUpper = String(options.decision || 'review').toUpperCase();
    finalDecisionBadgeEl.textContent = decisionUpper;

    if (options.decision === 'approved') {
      finalDecisionBadgeEl.classList.add('result-badge-eligible');
    } else if (options.decision === 'review') {
      finalDecisionBadgeEl.classList.add('result-badge-review');
    } else {
      finalDecisionBadgeEl.classList.add('result-badge-ineligible');
    }

    finalApplicantNameEl.textContent = options.applicantName || 'Applicant';
    finalScoreEl.textContent = `${options.score} / 100`;
    finalTokenEl.textContent = options.token || '—';

    finalFactorsEl.textContent = '';
    for (const factor of options.factors || []) {
      const li = document.createElement('li');
      li.textContent = factor;
      finalFactorsEl.appendChild(li);
    }

    finalResultPanelEl.classList.remove('hidden');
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
    if (checkBtn) checkBtn.disabled = true;

    try {
      const fieldLevels = window.DataShadowClassifier.classifyForm(values);
      const startTime = performance.now();
      const result = await runLocalCompute(values);
      const elapsedMs = performance.now() - startTime;
      renderResultCard(result, elapsedMs);

      if (window.DataShadowMinimizer) {
        const minimized = await window.DataShadowMinimizer.minimize(
          values,
          result,
          fieldLevels
        );
        window.DataShadowMinimizer.assertNoRawLeak(minimized.payload, values);

        // Keep token -> name mapping strictly in browser memory
        sessionTokenNames.set(minimized.payload.token, values.name);
        lastPayloadBytes = minimized.bytesSent;

        // Log only the minimized payload (never raw inputs or transformations)
        console.log('[DataShadow] Minimized payload:', minimized.payload);
        renderExecutionDecisions(fieldLevels);

        // Route the final risk score computation (remote if online & minimized)
        const riskComp = window.DataShadowRouter.COMPUTATIONS.find(function (c) {
          return c.id === 'risk';
        });
        const riskDecision = riskComp
          ? window.DataShadowRouter.decideExecution(
              riskComp,
              fieldLevels,
              getEffectiveOnline(),
              minimized.bytesSent
            )
          : { target: 'local', reason: 'Risk computation missing' };

        const localFallbackScore = Math.max(0, Math.min(100, 100 - result.localRiskScore));
        const localFallbackDecision = result.localEligible ? 'approved' : 'declined';

        if (riskDecision.target === 'remote') {
          try {
            const remoteData = await postRemoteScore(minimized.payload);
            if (
              !remoteData ||
              remoteData.token !== minimized.payload.token ||
              !sessionTokenNames.has(remoteData.token)
            ) {
              throw new Error('Session token mismatch from server');
            }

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
            const matchedName = sessionTokenNames.get(minimized.payload.token);
            renderFinalResultCard({
              applicantName: matchedName,
              score: localFallbackScore,
              decision: localFallbackDecision,
              factors: result.reasons,
              token: minimized.payload.token,
              sourceText: 'Scored locally',
              isRemote: false,
              fallbackMessage: 'Server unreachable - used local result',
            });
          }
        } else {
          const matchedName = sessionTokenNames.get(minimized.payload.token);
          renderFinalResultCard({
            applicantName: matchedName,
            score: localFallbackScore,
            decision: localFallbackDecision,
            factors: result.reasons,
            token: minimized.payload.token,
            sourceText: 'Scored locally',
            isRemote: false,
            fallbackMessage: 'Server unreachable - used local result',
          });
        }
      }
    } catch (err) {
      showFormError(err && err.message ? err.message : 'Unable to run local computation.');
    } finally {
      if (checkBtn) checkBtn.disabled = false;
    }
  }

  // Live classification + routing as the user types
  for (const name of FIELD_NAMES) {
    const input = document.getElementById(name);
    if (!input) continue;
    input.addEventListener('input', function () {
      input.classList.remove('input-invalid');
      refreshApp();
    });
    input.addEventListener('change', refreshApp);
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

  // Initial pass on load
  refreshApp();
})();
