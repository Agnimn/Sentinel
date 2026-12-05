/**
 * DataShadow Web — Main App Wiring (Phase 1)
 *
 * Connects form input events to DataShadowClassifier and updates live
 * sensitivity badges and summary counts in the UI.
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
   * Render the badge for a single field.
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
   * Classify all fields and refresh badges + summary counters.
   */
  function refreshClassifications() {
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
  }

  // Live classification as the user types
  for (const name of FIELD_NAMES) {
    const input = document.getElementById(name);
    if (!input) continue;
    input.addEventListener('input', refreshClassifications);
    input.addEventListener('change', refreshClassifications);
  }

  // Prevent accidental page reload if user hits Enter inside an input
  if (form) {
    form.addEventListener('submit', function (event) {
      event.preventDefault();
    });
  }

  // Initial pass on load
  refreshClassifications();
})();
