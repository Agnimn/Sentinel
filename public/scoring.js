/**
 * DataShadow Web — Unified Scoring Model
 *
 * Single source of truth for scoring minimized, derived applicant bands.
 * Used both on the Express backend (/api/score) and on-device in the browser
 * when offline or when the server is unreachable, ensuring identical scores
 * and decisions for the same inputs.
 */

(function (global) {
  'use strict';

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

  /**
   * Score a minimized payload using the unified weighted band lookup model.
   *
   * @param {{ incomeBand: string, ageBand: string, loanBand: string, dtiBucket: string }} payload
   * @returns {{ score: number, decision: 'approved' | 'review' | 'declined', factors: string[] }}
   */
  function scoreMinimized(payload) {
    const data = payload || {};
    const dtiEntry = DTI_WEIGHTS[data.dtiBucket];
    const incomeEntry = INCOME_WEIGHTS[data.incomeBand];
    const loanEntry = LOAN_WEIGHTS[data.loanBand];
    const ageEntry = AGE_WEIGHTS[data.ageBand];

    if (!dtiEntry || !incomeEntry || !loanEntry || !ageEntry) {
      throw new Error('Cannot score payload with missing or unknown band values');
    }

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

  const api = {
    scoreMinimized: scoreMinimized,
    DTI_WEIGHTS: DTI_WEIGHTS,
    INCOME_WEIGHTS: INCOME_WEIGHTS,
    LOAN_WEIGHTS: LOAN_WEIGHTS,
    AGE_WEIGHTS: AGE_WEIGHTS,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    global.DataShadowScoring = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
