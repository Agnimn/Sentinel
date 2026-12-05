/**
 * DataShadow Web — Main App Wiring (Phases 1 & 2)
 *
 * Connects form input events and network state to DataShadowClassifier and
 * DataShadowRouter, updating live sensitivity badges and execution decisions.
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

  const form = document.getElementById('loan-form');
  const countHighEl = document.getElementById('count-high');
  const countMediumEl = document.getElementById('count-medium');
  const countLowEl = document.getElementById('count-low');
  const decisionLogEl = document.getElementById('decision-log');
  const networkBadgeEl = document.getElementById('network-badge');
  const toggleOfflineBtn = document.getElementById('toggle-offline-btn');

  // Local override for testing offline routing without disabling OS network
  let simulatedOffline = false;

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
      const decision = window.DataShadowRouter.decideExecution(comp, fieldLevels, isOnline);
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

  // Live classification + routing as the user types
  for (const name of FIELD_NAMES) {
    const input = document.getElementById(name);
    if (!input) continue;
    input.addEventListener('input', refreshApp);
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

  // Prevent accidental page reload if user hits Enter inside an input
  if (form) {
    form.addEventListener('submit', function (event) {
      event.preventDefault();
    });
  }

  // Initial pass on load
  refreshApp();
})();
