/**
 * DataShadow Web — Sensitivity Classifier (Phase 1)
 *
 * Classifies each form field into { level: 'low' | 'medium' | 'high', reason }
 * using a combination of regex pattern detection (Aadhaar, PAN, phone) and
 * field-name sensitivity rules.
 */

(function (global) {
  'use strict';

  // Regex patterns for high-sensitivity Indian PII formats
  const PATTERNS = {
    // 12 digits, optionally grouped with spaces or hyphens (e.g. 1234 5678 9012)
    aadhaarExact: /^\d{4}[\s-]?\d{4}[\s-]?\d{4}$/,
    aadhaarEmbedded: /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/,

    // Standard PAN format: 5 letters, 4 digits, 1 letter (e.g. ABCDE1234F)
    panExact: /^[A-Z]{5}[0-9]{4}[A-Z]$/i,
    panEmbedded: /\b[A-Z]{5}[0-9]{4}[A-Z]\b/i,

    // 10-digit phone number, optional +91 prefix and spaces/hyphens
    phoneExact: /^(?:\+?91[\s-]?)?(?:\d[\s-]?){9}\d$/,
    phoneEmbedded: /\b(?:\+?91[\s-]?)?[6-9]\d{9}\b/,
  };

  // Baseline sensitivity rules by field name (used when field has input)
  const FIELD_RULES = {
    aadhaar: {
      level: 'high',
      reason: 'Aadhaar is a national ID number — must stay on device',
    },
    pan: {
      level: 'high',
      reason: 'PAN is a tax ID number — must stay on device',
    },
    phone: {
      level: 'high',
      reason: 'Phone number is direct contact PII — must stay on device',
    },
    name: {
      level: 'high',
      reason: 'Full name is a direct personal identifier — stays on device',
    },
    monthlyIncome: {
      level: 'high',
      reason: 'Exact monthly income is sensitive financial data — compute locally',
    },
    monthlyEmis: {
      level: 'high',
      reason: 'Exact EMI obligation is sensitive financial data — compute locally',
    },
    medicalCondition: {
      level: 'high',
      reason: 'Medical disclosure is sensitive health data — stays on device',
    },
    age: {
      level: 'medium',
      reason: 'Exact age is demographic PII — safe once bucketed into a band',
    },
    loanAmount: {
      level: 'medium',
      reason: 'Loan amount reflects financial intent — moderate sensitivity',
    },
  };

  /**
   * Detect high-sensitivity PII patterns inside any string value.
   * @param {string} trimmed
   * @param {boolean} allowEmbedded - true for free-text fields like name/medicalCondition
   * @returns {{ level: 'high', reason: string } | null}
   */
  function detectRegexMatch(trimmed, allowEmbedded) {
    if (PATTERNS.aadhaarExact.test(trimmed) || (allowEmbedded && PATTERNS.aadhaarEmbedded.test(trimmed))) {
      return {
        level: 'high',
        reason: 'Matches 12-digit Aadhaar ID pattern (high-sensitivity PII)',
      };
    }

    if (PATTERNS.panExact.test(trimmed) || (allowEmbedded && PATTERNS.panEmbedded.test(trimmed))) {
      return {
        level: 'high',
        reason: 'Matches PAN ID format ABCDE1234F (high-sensitivity PII)',
      };
    }

    if (PATTERNS.phoneExact.test(trimmed) || (allowEmbedded && PATTERNS.phoneEmbedded.test(trimmed))) {
      return {
        level: 'high',
        reason: 'Matches 10-digit phone number pattern (high-sensitivity PII)',
      };
    }

    return null;
  }

  /**
   * Classify a single form field.
   * @param {string} fieldName
   * @param {string|number|null|undefined} value
   * @returns {{ level: 'low' | 'medium' | 'high', reason: string }}
   */
  function classifyField(fieldName, value) {
    const raw = value === null || value === undefined ? '' : String(value);
    const trimmed = raw.trim();

    if (!trimmed) {
      if (fieldName === 'medicalCondition') {
        return { level: 'low', reason: 'Optional field (not provided)' };
      }
      return { level: 'low', reason: 'Empty — type a value to classify' };
    }

    // Check regex patterns first (works both on dedicated ID fields and free text)
    const allowEmbedded = fieldName === 'name' || fieldName === 'medicalCondition';
    const regexMatch = detectRegexMatch(trimmed, allowEmbedded);
    if (regexMatch) {
      return regexMatch;
    }

    // Fall back to field-name classification rules
    if (FIELD_RULES[fieldName]) {
      return { ...FIELD_RULES[fieldName] };
    }

    return {
      level: 'low',
      reason: 'General non-sensitive input',
    };
  }

  /**
   * Classify all fields in a form values object.
   * @param {Record<string, string|number>} formValues
   * @returns {Record<string, { level: 'low' | 'medium' | 'high', reason: string }>}
   */
  function classifyForm(formValues) {
    const result = {};
    for (const [fieldName, value] of Object.entries(formValues)) {
      result[fieldName] = classifyField(fieldName, value);
    }
    return result;
  }

  const api = { classifyField, classifyForm };

  // Support both browser globals and Node/CommonJS tests
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    global.DataShadowClassifier = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
