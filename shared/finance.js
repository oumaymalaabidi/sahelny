export const LOAN_RATES = Object.freeze({
  personal: 9.5,
  auto: 8.5,
  home: 7.5,
});

export function roundMoney(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 1000) / 1000;
}

export function estimateMonthlyPayment(principal, annualRatePct, months) {
  const p = Number(principal);
  const n = Number(months);
  const r = Number(annualRatePct) / 1200;
  if (!Number.isFinite(p) || !Number.isFinite(n) || !Number.isFinite(r) || p <= 0 || n <= 0) {
    return null;
  }
  if (r === 0) return roundMoney(p / n);
  const factor = Math.pow(1 + r, n);
  return roundMoney((p * r * factor) / (factor - 1));
}

export function estimateLoan(amount, loanType, months) {
  const rate = LOAN_RATES[loanType] ?? LOAN_RATES.personal;
  return {
    annualRate: rate,
    monthlyPayment: estimateMonthlyPayment(amount, rate, months),
  };
}

export function debtRatio(monthlyPayment, monthlyNetSalary) {
  const payment = Number(monthlyPayment);
  const salary = Number(monthlyNetSalary);
  if (!Number.isFinite(payment) || !Number.isFinite(salary) || salary <= 0) return null;
  return payment / salary;
}

export function formatTND(value, withCurrency = true) {
  const n = Number(value);
  const safe = Number.isFinite(n) ? n : 0;
  const formatted = new Intl.NumberFormat('fr-TN', {
    minimumFractionDigits: 3,
    maximumFractionDigits: 3,
  }).format(safe);
  return withCurrency ? `${formatted} TND` : formatted;
}
