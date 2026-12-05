/**
 * DataShadow Web — Data Minimization Layer (Phase 4)
 *
 * Converts raw applicant inputs into derived bands, a salted pseudonymous ID,
 * and an ephemeral session token so no raw PII or exact financial amounts
 * ever appear in the outbound payload.
 */

(function (global) {
  'use strict';

  // Sensitive personal/health fields that must never be transmitted
  const NEVER_SEND_FIELDS = [
    'name',
    'phone',
    'aadhaar',
    'pan',
    'medicalCondition',
  ];

  /**
   * Generate cryptographically random lowercase hex characters.
   * @param {number} hexLength - Desired number of hex characters (must be even)
   * @returns {string}
   */
  function generateRandomHex(hexLength) {
    const byteCount = Math.ceil(hexLength / 2);
    const bytes = new Uint8Array(byteCount);
    global.crypto.getRandomValues(bytes);

    let hex = '';
    for (let i = 0; i < bytes.length; i += 1) {
      hex += bytes[i].toString(16).padStart(2, '0');
    }
    return hex.slice(0, hexLength);
  }

  // Per-session salt kept strictly in browser memory (never logged or sent)
  const SESSION_SALT = generateRandomHex(32);

  /**
   * Bucket monthly income (INR) into coarse ranges.
   * @param {number} income
   * @returns {string}
   */
  function toIncomeBand(income) {
    const val = Number(income) || 0;
    if (val < 25000) return '<25K';
    if (val < 50000) return '25-50K';
    if (val < 100000) return '50K-1L';
    if (val < 200000) return '1-2L';
    if (val < 500000) return '2-5L';
    return '5L+';
  }

  /**
   * Bucket applicant age into demographic ranges.
   * @param {number} age
   * @returns {string}
   */
  function toAgeBand(age) {
    const val = Number(age) || 0;
    if (val <= 24) return '18-24';
    if (val <= 30) return '25-30';
    if (val <= 40) return '31-40';
    if (val <= 50) return '41-50';
    return '51+';
  }

  /**
   * Bucket requested loan amount (INR) into coarse ranges.
   * @param {number} loanAmount
   * @returns {string}
   */
  function toLoanBand(loanAmount) {
    const val = Number(loanAmount) || 0;
    if (val < 100000) return '<1L';
    if (val < 500000) return '1-5L';
    if (val < 2000000) return '5-20L';
    return '20L+';
  }

  /**
   * Compute UTF-8 byte length of a string using Blob.
   * @param {string} str
   * @returns {number}
   */
  function byteSize(str) {
    if (typeof Blob !== 'undefined') {
      return new Blob([str]).size;
    }
    return new TextEncoder().encode(str).length;
  }

  /**
   * Compute a salted SHA-256 pseudonymous ID from Aadhaar (12 hex chars).
   * Returns null if Aadhaar is empty or Web Crypto SubtleCrypto is unavailable.
   * @param {string} aadhaar
   * @returns {Promise<string | null>}
   */
  async function createPseudonymousId(aadhaar) {
    const normalized = String(aadhaar || '').replace(/[\s-]/g, '').trim();
    if (!normalized) return null;

    if (!global.crypto || !global.crypto.subtle) {
      return null;
    }

    const input = new TextEncoder().encode(normalized + ':' + SESSION_SALT);
    const digest = await global.crypto.subtle.digest('SHA-256', input);
    const bytes = new Uint8Array(digest);

    let hex = '';
    for (let i = 0; i < bytes.length; i += 1) {
      hex += bytes[i].toString(16).padStart(2, '0');
    }
    return hex.slice(0, 12);
  }

  /**
   * Safety check: throws if any raw PII string (aadhaar, pan, phone, name)
   * appears anywhere in JSON.stringify(payload).
   *
   * @param {object} payload
   * @param {Record<string, string|number>} rawValues
   */
  function assertNoRawLeak(payload, rawValues) {
    const payloadJson = JSON.stringify(payload);
    const payloadLower = payloadJson.toLowerCase();
    const valuesJsonLower = JSON.stringify(Object.values(payload || {})).toLowerCase();

    const piiFields = ['aadhaar', 'pan', 'phone', 'name'];
    for (const field of piiFields) {
      const raw = String((rawValues && rawValues[field]) || '').trim();
      if (!raw) continue;

      const candidates = [raw];
      if (field === 'aadhaar' || field === 'phone') {
        const digitsOnly = raw.replace(/\D/g, '');
        if (digitsOnly && digitsOnly !== raw) {
          candidates.push(digitsOnly);
        }
      }

      for (const candidate of candidates) {
        const needle = candidate.toLowerCase();
        // Check full JSON for normal-length identifiers and values JSON for short strings
        const leaked = needle.length >= 3
          ? payloadLower.includes(needle)
          : valuesJsonLower.includes(needle);

        if (leaked) {
          throw new Error(`Safety check failed: raw ${field} leaked into payload`);
        }
      }
    }
  }

  /**
   * Minimize raw form values and local worker result into a safe outbound payload.
   *
   * @param {Record<string, string|number>} rawValues
   * @param {{ dti: number, dtiBucket: string }} localResult
   * @param {Record<string, { level: string, reason: string }>} [fieldLevels]
   * @returns {Promise<{ payload: object, withheldFields: string[], bytesRaw: number, bytesSent: number, transformations: Array<object> }>}
   */
  async function minimize(rawValues, localResult, fieldLevels) {
    const raw = rawValues || {};
    const levels = fieldLevels || {};

    const incomeBand = toIncomeBand(raw.monthlyIncome);
    const ageBand = toAgeBand(raw.age);
    const loanBand = toLoanBand(raw.loanAmount);
    const dtiBucket = localResult && localResult.dtiBucket ? localResult.dtiBucket : 'unknown';

    const token = generateRandomHex(16);
    const pseudonymousId = await createPseudonymousId(raw.aadhaar);

    const payload = {
      token: token,
      incomeBand: incomeBand,
      ageBand: ageBand,
      loanBand: loanBand,
      dtiBucket: dtiBucket,
    };

    if (pseudonymousId) {
      payload.pseudonymousId = pseudonymousId;
    }

    // Track fields withheld from transmission
    const withheldFields = NEVER_SEND_FIELDS.slice();
    for (const [fieldName, info] of Object.entries(levels)) {
      if (
        info &&
        info.level === 'high' &&
        !withheldFields.includes(fieldName) &&
        !(fieldName in payload)
      ) {
        withheldFields.push(fieldName);
      }
    }

    // Local-only audit list describing how each value was minimized
    const transformations = [
      {
        field: 'monthlyIncome',
        from: Number(raw.monthlyIncome) || 0,
        to: incomeBand,
        method: 'bucketing',
      },
      {
        field: 'age',
        from: Number(raw.age) || 0,
        to: ageBand,
        method: 'bucketing',
      },
      {
        field: 'loanAmount',
        from: Number(raw.loanAmount) || 0,
        to: loanBand,
        method: 'bucketing',
      },
      {
        field: 'monthlyEmis',
        from: Number(raw.monthlyEmis) || 0,
        to: dtiBucket,
        method: 'derived-dti-bucket',
      },
    ];

    if (pseudonymousId) {
      transformations.push({
        field: 'aadhaar',
        from: '[redacted]',
        to: pseudonymousId,
        method: 'salted-sha256',
      });
    }

    // Verify no raw PII leaked into the outbound payload
    assertNoRawLeak(payload, raw);

    const bytesRaw = byteSize(JSON.stringify(raw));
    const bytesSent = byteSize(JSON.stringify(payload));

    return {
      payload: payload,
      withheldFields: withheldFields,
      bytesRaw: bytesRaw,
      bytesSent: bytesSent,
      transformations: transformations,
    };
  }

  const api = {
    minimize: minimize,
    assertNoRawLeak: assertNoRawLeak,
    toIncomeBand: toIncomeBand,
    toAgeBand: toAgeBand,
    toLoanBand: toLoanBand,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    global.DataShadowMinimizer = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
