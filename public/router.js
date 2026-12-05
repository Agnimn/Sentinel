/**
 * DataShadow Web — Computation Classification & Execution Router (Phase 2)
 *
 * Defines the app's computations and decides whether each runs locally in the
 * browser or remotely on the server based on sensitivity, connectivity, and
 * whether inputs are already minimized.
 */

(function (global) {
  'use strict';

  // Derived (minimized) feature keys that contain no raw PII or exact amounts
  const DERIVED_FIELDS = new Set([
    'dtiBucket',
    'incomeBand',
    'ageBand',
    'loanAmountBand',
  ]);

  // Registry of all computations in the loan eligibility workflow
  const COMPUTATIONS = [
    {
      id: 'dti',
      label: 'Debt-to-income ratio',
      inputs: ['monthlyIncome', 'monthlyEmis'],
      needsServerModel: false,
      cost: 'low',
    },
    {
      id: 'band',
      label: 'Age & income band',
      inputs: ['age', 'monthlyIncome'],
      needsServerModel: false,
      cost: 'low',
    },
    {
      id: 'risk',
      label: 'Final risk score',
      inputs: ['dtiBucket', 'incomeBand', 'ageBand', 'loanAmountBand'],
      needsServerModel: true,
      cost: 'high',
    },
  ];

  /**
   * Check whether all inputs for a computation are already minimized/derived.
   * @param {object} computation
   * @returns {boolean}
   */
  function areInputsMinimized(computation) {
    if (!Array.isArray(computation.inputs) || computation.inputs.length === 0) {
      return false;
    }
    return computation.inputs.every(function (name) {
      return DERIVED_FIELDS.has(name);
    });
  }

  /**
   * Decide whether a computation runs locally or remotely.
   *
   * Priority order:
   * 1. Offline -> local
   * 2. Any input with sensitivity 'high' -> local (naming the field(s))
   * 3. Computation does not need the server model -> local
   * 4. Needs server model and inputs are already minimized (derived) -> remote
   * 5. Otherwise -> local
   *
   * @param {object} computation - Entry from COMPUTATIONS
   * @param {Record<string, { level: string, reason: string }>} fieldLevels - Classifier output per field
   * @param {boolean} isOnline - Effective online state (navigator.onLine && !simulatedOffline)
   * @param {number} [payloadBytes] - Optional estimated payload size in bytes
   * @returns {{ target: 'local' | 'remote', reason: string }}
   */
  function decideExecution(computation, fieldLevels, isOnline, payloadBytes) {
    const levels = fieldLevels || {};

    // 1. Offline always forces local execution
    if (!isOnline) {
      return {
        target: 'local',
        reason: 'Offline: forced local',
      };
    }

    // 2. Any high-sensitivity input must never leave the device
    const highInputs = (computation.inputs || []).filter(function (fieldName) {
      return levels[fieldName] && levels[fieldName].level === 'high';
    });

    if (highInputs.length > 0) {
      return {
        target: 'local',
        reason: 'inputs include high-sensitivity ' + highInputs.join(', '),
      };
    }

    // 3. Local-capable computations stay in the browser
    if (!computation.needsServerModel) {
      return {
        target: 'local',
        reason: 'does not need server model (local-capable, ' + computation.cost + ' cost)',
      };
    }

    // 4. Remote allowed only when server model is needed AND inputs are minimized
    if (computation.needsServerModel && areInputsMinimized(computation)) {
      const sizeNote = typeof payloadBytes === 'number' && payloadBytes > 0
        ? ' (' + payloadBytes + ' B)'
        : '';
      return {
        target: 'remote',
        reason: 'needs server model & inputs are minimized derived features' + sizeNote,
      };
    }

    // 5. Safe fallback
    return {
      target: 'local',
      reason: 'inputs are not minimized — kept local',
    };
  }

  const api = {
    COMPUTATIONS: COMPUTATIONS,
    decideExecution: decideExecution,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    global.DataShadowRouter = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
