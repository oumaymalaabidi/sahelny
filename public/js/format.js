import { formatTND } from '/shared/finance.js';
import {
  INSURANCE_TYPE_LABELS,
  LOAN_TYPE_LABELS,
} from '/shared/validators.js';

export { formatTND };

export function escapeHTML(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function formatNumber(value, digits = 3) {
  const n = Number(value);
  return new Intl.NumberFormat('fr-TN', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(Number.isFinite(n) ? n : 0);
}

function parseDate(value) {
  if (!value) return null;
  if (value instanceof Date) return value;
  const text = String(value);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(text) ? new Date(`${text}T00:00:00`) : new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDate(value, options = {}) {
  const date = parseDate(value);
  if (!date) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    ...(options.long ? { day: '2-digit', month: 'long' } : {}),
  }).format(date);
}

export function formatDateTime(value) {
  const date = parseDate(value);
  if (!date) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function relativeTime(value) {
  const date = parseDate(value);
  if (!date) return '—';
  const diffSeconds = Math.round((date.getTime() - Date.now()) / 1000);
  const formatter = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  const units = [
    ['year', 31536000],
    ['month', 2592000],
    ['week', 604800],
    ['day', 86400],
    ['hour', 3600],
    ['minute', 60],
  ];
  for (const [unit, seconds] of units) {
    if (Math.abs(diffSeconds) >= seconds) {
      return formatter.format(Math.round(diffSeconds / seconds), unit);
    }
  }
  return formatter.format(diffSeconds, 'second');
}

const STATUS_META = Object.freeze({
  submitted: { label: 'Submitted', classes: 'bg-sky-50 text-sky-700 border-sky-200' },
  pending_evaluation: { label: 'Evaluation queued', classes: 'bg-sky-50 text-sky-700 border-sky-200' },
  evaluating: { label: 'Evaluating', classes: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  pending_supervisor: { label: 'Supervisor queue', classes: 'bg-amber-50 text-amber-700 border-amber-200' },
  documents_verified: {
    label: 'Documents verified',
    classes: 'bg-brand-50 text-brand-700 border-brand-200',
  },
  under_review: { label: 'Under review', classes: 'bg-amber-50 text-amber-700 border-amber-200' },
  manual_review: { label: 'Manual review', classes: 'bg-orange-50 text-orange-700 border-orange-200' },
  approved: { label: 'Approved', classes: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  rejected: { label: 'Rejected', classes: 'bg-rose-50 text-rose-700 border-rose-200' },
  policy_issued: { label: 'Policy issued', classes: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  active: { label: 'Active', classes: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  expired: { label: 'Expired', classes: 'bg-rose-50 text-rose-700 border-rose-200' },
  cancelled: { label: 'Cancelled', classes: 'bg-slate-100 text-slate-600 border-slate-200' },
  none: { label: 'No policy', classes: 'bg-slate-100 text-slate-600 border-slate-200' },
  withdraw: { label: 'Withdrawal', classes: 'bg-amber-50 text-amber-700 border-amber-200' },
  deposit: { label: 'Deposit', classes: 'bg-brand-50 text-brand-700 border-brand-200' },
  passed: { label: 'Passed', classes: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  warning: { label: 'Warning', classes: 'bg-amber-50 text-amber-700 border-amber-200' },
  warn: { label: 'Warning', classes: 'bg-amber-50 text-amber-700 border-amber-200' },
  failed: { label: 'Failed', classes: 'bg-rose-50 text-rose-700 border-rose-200' },
  fail: { label: 'Failed', classes: 'bg-rose-50 text-rose-700 border-rose-200' },
  pending: { label: 'Pending', classes: 'bg-slate-100 text-slate-600 border-slate-200' },
});

export function statusMeta(status, labelOverride = null) {
  return {
    ...(STATUS_META[status] ?? {
      label: status ? String(status).replaceAll('_', ' ') : 'Unknown',
      classes: 'bg-slate-100 text-slate-600 border-slate-200',
    }),
    ...(labelOverride ? { label: labelOverride } : {}),
  };
}

export function loanTypeLabel(type) {
  return LOAN_TYPE_LABELS[type] ?? type ?? 'Loan';
}

export function insuranceTypeLabel(type) {
  return INSURANCE_TYPE_LABELS[type] ?? type ?? 'Insurance';
}

export function initials(name) {
  return String(name ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('') || 'S';
}

export function humanFileSize(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '0 KB';
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function formatPercent(value, digits = 1) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  return `${(n * 100).toFixed(digits)}%`;
}

export function roleHome(role) {
  if (role === 'bank_agent') return '#/bank';
  if (role === 'insurance_agent') return '#/insurance';
  if (role === 'client') return '#/client';
  if (role === 'supervisor') return '#/supervisor';
  return '#/login';
}

export function roleLabel(role) {
  if (role === 'bank_agent') return 'Bank Agent';
  if (role === 'insurance_agent') return 'Insurance Agent';
  if (role === 'client') return 'Client';
  if (role === 'supervisor') return 'Supervisor';
  return 'User';
}

export function truncate(value, length = 80) {
  const text = String(value ?? '');
  return text.length > length ? `${text.slice(0, length - 1)}…` : text;
}
