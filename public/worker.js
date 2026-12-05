/**
 * Sentinel Web: Local Compute Web Worker (Phase 3)
 *
 * Computes Debt to Income (DTI), DTI bucket, a weighted 0 to 100 local risk
 * score, and eligibility entirely inside a background browser thread so raw
 * financial values never leave the user's device.
 */

'use strict';

/**
 * Compute DTI, risk score, and eligibility from raw applicant numbers.
 * @param {{ monthlyIncome: number, monthlyEmis: number, age: number, loanAmount: number }} data
 * @returns {{ dti: number, dtiBucket: 'low' | 'mid' | 'high', localRiskScore: number, localEligible: boolean, reasons: string[] }}
 */
function evaluateLoanLocally(data) {
  const income = Number(data.monthlyIncome) || 0;
  const emis = Math.max(0, Number(data.monthlyEmis) || 0);
  const age = Number(data.age) || 0;
  const loanAmount = Math.max(0, Number(data.loanAmount) || 0);

  // 1. Debt-to-income ratio (handle zero/missing income safely)
  let dti;
  if (income <= 0) {
    dti = emis > 0 ? 1 : 0;
  } else {
    dti = emis / income;
  }

  let dtiBucket;
  if (dti < 0.3) {
    dtiBucket = 'low';
  } else if (dti <= 0.5) {
    dtiBucket = 'mid';
  } else {
    dtiBucket = 'high';
  }

  // 2. Local Risk Score (0–100; lower is safer, eligible if < 60)
  let score = 0;
  const reasons = [];

  // Weight A: DTI Ratio (max 45 pts):
  // Monthly debt load is the strongest signal of immediate repayment stress.
  if (income <= 0) {
    score += 45;
    reasons.push('Monthly income is zero or missing (+45 risk)');
  } else if (dti > 0.5) {
    score += 45;
    reasons.push(`High DTI of ${(dti * 100).toFixed(1)}% (> 50%) (+45 risk)`);
  } else if (dti >= 0.3) {
    score += 25;
    reasons.push(`Moderate DTI of ${(dti * 100).toFixed(1)}% (30% to 50%) (+25 risk)`);
  } else {
    score += 10;
    reasons.push(`Healthy DTI of ${(dti * 100).toFixed(1)}% (< 30%) (+10 risk)`);
  }

  // Weight B: Loan to Annual Income Ratio (max 35 pts):
  // Compares requested loan amount against 12x monthly income.
  const annualIncome = income * 12;
  if (annualIncome <= 0) {
    score += 35;
    reasons.push('Cannot verify loan to income multiple without income (+35 risk)');
  } else {
    const loanMultiple = loanAmount / annualIncome;
    if (loanMultiple > 3) {
      score += 35;
      reasons.push(`Loan is ${loanMultiple.toFixed(1)}x annual income (> 3x) (+35 risk)`);
    } else if (loanMultiple > 1.5) {
      score += 20;
      reasons.push(`Loan is ${loanMultiple.toFixed(1)}x annual income (1.5x to 3x) (+20 risk)`);
    } else {
      score += 5;
      reasons.push(`Loan is ${loanMultiple.toFixed(1)}x annual income (<= 1.5x) (+5 risk)`);
    }
  }

  // Weight C: Applicant Age Bracket (max 20 pts):
  // Prime working age applicants (28 to 55) carry lower career stability risk.
  if (age < 23 || age > 60) {
    score += 20;
    reasons.push(`Age ${age} is outside prime 23 to 60 window (+20 risk)`);
  } else if (age < 28 || age > 55) {
    score += 10;
    reasons.push(`Age ${age} is in early career or near retirement bracket (+10 risk)`);
  } else {
    score += 5;
    reasons.push(`Age ${age} is in prime earning bracket 28 to 55 (+5 risk)`);
  }

  const localRiskScore = Math.max(0, Math.min(100, Math.round(score)));
  const localEligible = localRiskScore < 60;

  reasons.push(
    localEligible
      ? `Total risk score ${localRiskScore}/100 (< 60 threshold, locally eligible)`
      : `Total risk score ${localRiskScore}/100 (>= 60 threshold, high local risk)`
  );

  return {
    dti: Number(dti.toFixed(4)),
    dtiBucket: dtiBucket,
    localRiskScore: localRiskScore,
    localEligible: localEligible,
    reasons: reasons,
  };
}

self.onmessage = function (event) {
  const msg = event.data || {};
  if (msg.type !== 'compute') return;

  try {
    const result = evaluateLoanLocally(msg.data || {});
    self.postMessage({ id: msg.id, result: result });
  } catch (err) {
    self.postMessage({
      id: msg.id,
      error: err && err.message ? err.message : 'Local computation failed',
    });
  }
};
