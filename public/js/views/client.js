import { api } from '../api.js';
import {
  BENEFICIARY_LABELS,
  COVERAGE_LABELS,
  HEALTH_REGIME_LABELS,
  INSURANCE_TYPE_LABELS,
  LOAN_TYPE_LABELS,
  RISK_SECTOR_LABELS,
} from '/shared/validators.js';
import {
  escapeHTML,
  formatDate,
  formatDateTime,
  formatPercent,
  formatTND,
  insuranceTypeLabel,
  statusMeta,
} from '../format.js';
import { state } from '../state.js';
import { renderRagEvaluation, renderSupervisorDecisions } from '../rag-view.js';
import {
  emptyState,
  icon,
  openModal,
  renderErrorCard,
  renderLoadingCard,
  renderPageHeading,
  renderPipelineTimeline,
  renderShell,
  renderStatCard,
  renderVerificationReport,
  statusBadge,
} from '../ui.js';

const TYPE_ICONS = { motor: 'car', health: 'heart', work: 'hardhat' };
const TYPE_TONES = {
  motor: 'bg-sky-50 text-sky-600',
  health: 'bg-rose-50 text-rose-500',
  work: 'bg-amber-50 text-amber-600',
};

function mountShell(root) {
  root.innerHTML = renderShell({
    user: state.user,
    active: 'dashboard',
    title: 'Client portal',
    subtitle: 'Status portal',
    content: `<div id="client-page">${renderLoadingCard('Loading your status portal...')}</div>`,
  });
  return root.querySelector('#client-page');
}

function effectivePolicyStatus(policy) {
  if (policy.effectiveStatus) return policy.effectiveStatus;
  if (policy.status === 'active' && policy.validUntil < new Date().toISOString().slice(0, 10)) return 'expired';
  return policy.status;
}

function policyCard(policy) {
  const status = effectivePolicyStatus(policy);
  return `
    <article class="card p-4">
      <div class="flex items-start justify-between gap-3">
        <div class="flex items-center gap-2.5">
          <span class="grid h-10 w-10 place-items-center rounded-xl ${TYPE_TONES[policy.insuranceType] || 'bg-slate-100 text-slate-500'}">${icon(TYPE_ICONS[policy.insuranceType] || 'shield', 'h-5 w-5')}</span>
          <div>
            <p class="text-xs font-extrabold text-navy-950">${escapeHTML(insuranceTypeLabel(policy.insuranceType))} Insurance</p>
            <p class="mt-0.5 text-[0.62rem] text-slate-400 mono">${escapeHTML(policy.policyNumber)}</p>
          </div>
        </div>
        ${statusBadge(status)}
      </div>
      <div class="mt-4 grid grid-cols-2 gap-2">
        <div class="rounded-xl bg-slate-50 px-3 py-2">
          <p class="text-[0.57rem] font-extrabold uppercase tracking-wider text-slate-400">Valid from</p>
          <p class="mt-0.5 text-[0.7rem] font-bold text-slate-700">${escapeHTML(formatDate(policy.validFrom))}</p>
        </div>
        <div class="rounded-xl bg-slate-50 px-3 py-2">
          <p class="text-[0.57rem] font-extrabold uppercase tracking-wider text-slate-400">Valid until</p>
          <p class="mt-0.5 text-[0.7rem] font-bold text-slate-700">${escapeHTML(formatDate(policy.validUntil))}</p>
        </div>
      </div>
      <p class="mt-2.5 text-[0.6rem] text-slate-400">Insurer: ${escapeHTML(policy.insurer || 'Sahelny Assurance')}</p>
    </article>
  `;
}

function requestRow(request) {
  return `
    <button type="button" class="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-slate-50 sm:px-5" data-client-request="${request.kind}" data-request-id="${request.id}">
      <span class="grid h-9 w-9 shrink-0 place-items-center rounded-xl ${request.kind === 'loan' ? 'bg-sky-50 text-sky-600' : 'bg-emerald-50 text-emerald-600'}">${icon(request.kind === 'loan' ? 'briefcase' : 'shield', 'h-4 w-4')}</span>
      <span class="min-w-0 flex-1">
        <span class="flex flex-wrap items-center gap-1.5">
          <span class="text-xs font-extrabold text-slate-700">${escapeHTML(request.title)}</span>
          ${statusBadge(request.status)}
        </span>
        <span class="mt-0.5 block text-[0.62rem] text-slate-400">${escapeHTML(request.reference)} · ${escapeHTML(formatDateTime(request.createdAt))}${request.amount ? ` · ${escapeHTML(formatTND(request.amount))}` : ''}</span>
      </span>
      ${icon('chevron-right', 'h-4 w-4 shrink-0 text-slate-300')}
    </button>
  `;
}

function transactionRow(transaction) {
  const isWithdraw = transaction.type === 'withdraw';
  return `
    <div class="flex items-center gap-3 border-b border-slate-100 px-4 py-3 last:border-0 sm:px-5">
      <span class="grid h-8 w-8 shrink-0 place-items-center rounded-lg ${isWithdraw ? 'bg-amber-50 text-amber-600' : 'bg-emerald-50 text-emerald-600'}">${icon(isWithdraw ? 'arrow-down-left' : 'arrow-up-right', 'h-3.5 w-3.5')}</span>
      <div class="min-w-0 flex-1">
        <p class="text-xs font-bold text-slate-700">${isWithdraw ? 'Withdrawal' : 'Deposit'} <span class="ml-1 text-[0.6rem] font-semibold text-slate-400 mono">${escapeHTML(transaction.reference)}</span></p>
        <p class="mt-0.5 text-[0.62rem] text-slate-400">${escapeHTML(formatDateTime(transaction.createdAt))}</p>
      </div>
      <div class="text-right">
        <p class="text-xs font-extrabold ${isWithdraw ? 'text-amber-700' : 'text-emerald-700'} mono">${isWithdraw ? '−' : '+'}${escapeHTML(formatTND(transaction.amount))}</p>
        <p class="mt-0.5 text-[0.58rem] text-slate-400 mono">Balance ${escapeHTML(formatTND(transaction.balanceAfter))}</p>
      </div>
    </div>
  `;
}

function insuranceDataSummary(type, data) {
  if (!data) return '';
  const rows = [];
  if (type === 'motor') {
    rows.push(['Plate', data.plate], ['Bonus-Malus', `Class ${data.bonusClass ?? '—'}`], ['Coverage', COVERAGE_LABELS[data.coverageFormula] ?? data.coverageFormula], ['Vehicle', [data.brand, data.model].filter(Boolean).join(' ') || '—']);
  } else if (type === 'health') {
    rows.push(['CNAM identifier', data.cnamId], ['Regime', HEALTH_REGIME_LABELS[data.regime] ?? data.regime], ['Beneficiaries', BENEFICIARY_LABELS[data.beneficiaryType] ?? data.beneficiaryType], ['Dependents', data.dependents], ['APCI', data.apci ? 'Yes' : 'No']);
  } else {
    rows.push(['Employer', data.employer], ['Job title', data.jobTitle], ['Risk sector', RISK_SECTOR_LABELS[data.sector] ?? data.sector], ['Annual gross salary', data.annualSalary ? formatTND(data.annualSalary) : '—'], ['Contract start', data.contractStartDate]);
  }
  return `<div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">${rows
    .map(([label, value]) => `<div class="rounded-xl border border-slate-200 bg-white px-3 py-2.5"><p class="text-[0.57rem] font-extrabold uppercase tracking-wider text-slate-400">${escapeHTML(label)}</p><p class="mt-0.5 text-[0.7rem] font-extrabold text-navy-950 mono">${escapeHTML(String(value ?? '—'))}</p></div>`)
    .join('')}</div>`;
}

async function openClientRequestModal(kind, id) {
  const modal = openModal({
    title: kind === 'loan' ? 'Loan request' : 'Insurance request',
    subtitle: 'Read-only view of your file and its pipeline status.',
    content: renderLoadingCard('Loading your request...'),
    footer: `<button type="button" class="btn btn-secondary" data-modal-close>Close</button>`,
  });
  modal.wrapper.querySelectorAll('[data-modal-close]').forEach((button) => button.addEventListener('click', modal.close));

  try {
    const payload = kind === 'loan' ? await api.clientLoan(id) : await api.clientInsuranceRequest(id);
    if (!modal.wrapper.isConnected) return;
    const record = kind === 'loan' ? payload.loan : payload.request;
    modal.body.innerHTML = `
      <div class="space-y-4 p-4 sm:p-5">
        <div class="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div class="flex flex-wrap items-center gap-2"><span class="text-[0.64rem] font-extrabold uppercase tracking-[0.13em] text-slate-400">${escapeHTML(record.reference)}</span>${statusBadge(record.status)}</div>
            <p class="mt-1.5 text-base font-extrabold text-navy-950">${kind === 'loan' ? `${escapeHTML(LOAN_TYPE_LABELS[record.loanType] ?? 'Loan')} loan` : `${escapeHTML(insuranceTypeLabel(record.insuranceType))} insurance`}</p>
            <p class="mt-0.5 text-[0.68rem] text-slate-400">${escapeHTML(formatDateTime(record.createdAt))}</p>
          </div>
          ${kind === 'loan' ? `<div class="text-left sm:text-right"><p class="text-[0.6rem] font-extrabold uppercase tracking-wider text-slate-400">Requested amount</p><p class="mt-1 text-lg font-extrabold text-navy-950 mono">${escapeHTML(formatTND(record.amount))}</p></div>` : ''}
        </div>
        ${
          kind === 'loan'
            ? `<div class="grid grid-cols-2 gap-2 sm:grid-cols-4">${[
                ['Duration', `${record.durationMonths} months`],
                ['Monthly installment', record.monthlyPayment ? formatTND(record.monthlyPayment) : '—'],
                ['Debt ratio', record.debtRatio === null ? '—' : formatPercent(record.debtRatio)],
                ['Status', statusMeta(record.status).label],
              ].map(([label, value]) => `<div class="rounded-xl border border-slate-200 bg-white px-3 py-2.5"><p class="text-[0.57rem] font-extrabold uppercase tracking-wider text-slate-400">${label}</p><p class="mt-0.5 text-[0.7rem] font-extrabold text-navy-950 mono">${escapeHTML(String(value))}</p></div>`).join('')}</div>
                ${record.ragEvaluation ? renderRagEvaluation(record.ragEvaluation, { compact: true, showEvidence: false }) : ''}
                ${renderSupervisorDecisions(record.supervisorDecisions || [])}
                <div><p class="mb-2 text-[0.72rem] font-extrabold uppercase tracking-[0.12em] text-slate-500">Workflow timeline</p>${renderPipelineTimeline(record.events, { compact: true })}</div>
                <div><p class="mb-2 text-[0.72rem] font-extrabold uppercase tracking-[0.12em] text-slate-500">Document verification</p>${renderVerificationReport(record.verification, { showText: false })}</div>`
            : `<div><p class="mb-2 text-[0.72rem] font-extrabold uppercase tracking-[0.12em] text-slate-500">Declared details</p>${insuranceDataSummary(record.insuranceType, record.data)}</div>
                ${record.ragEvaluation ? renderRagEvaluation(record.ragEvaluation, { compact: true, showEvidence: false }) : ''}
                ${renderSupervisorDecisions(record.supervisorDecisions || [])}
                <div><p class="mb-2 text-[0.72rem] font-extrabold uppercase tracking-[0.12em] text-slate-500">Workflow timeline</p>${renderPipelineTimeline(record.events, { compact: true })}</div>
                <div><p class="mb-2 text-[0.72rem] font-extrabold uppercase tracking-[0.12em] text-slate-500">Document verification</p>${renderVerificationReport(record.verification, { showText: false })}</div>`
        }
        ${
          record.documents?.length
            ? `<div><p class="mb-2 text-[0.72rem] font-extrabold uppercase tracking-[0.12em] text-slate-500">Your documents</p><div class="grid gap-2 sm:grid-cols-2">${record.documents
                .map((doc) => `<a href="/api/documents/${doc.id}" target="_blank" rel="noopener" class="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold text-slate-600 hover:border-brand-200 hover:bg-brand-50/40">${icon('file', 'h-4 w-4 text-slate-400')}<span class="min-w-0 flex-1 truncate">${escapeHTML(doc.originalName)}</span>${icon('external-link', 'h-3.5 w-3.5 text-slate-400')}</a>`)
                .join('')}</div></div>`
            : ''
        }
      </div>
    `;
  } catch (error) {
    if (modal.wrapper.isConnected) modal.body.innerHTML = `<div class="p-5">${renderErrorCard(error.message)}</div>`;
  }
}

export async function renderClientPortal(root) {
  const page = mountShell(root);
  try {
    const data = await api.clientOverview();
    if (!page.isConnected) return;

    const openStatuses = new Set(['submitted', 'documents_verified', 'under_review', 'manual_review', 'pending_evaluation', 'evaluating', 'pending_supervisor']);
    const openRequests = data.requests.filter((request) => openStatuses.has(request.status));

    page.innerHTML = `
      ${renderPageHeading({
        eyebrow: 'Client status portal',
        title: `Welcome, ${data.client.firstName}`,
        subtitle: 'Read-only visibility into your Sahelny policies, requests, and counter operations.',
        actions: `<button type="button" class="btn btn-secondary" data-refresh>${icon('refresh', 'h-4 w-4')} Refresh</button>`,
      })}

      <section class="rounded-xl border border-slate-200 bg-white p-5">
        <div class="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div class="flex items-start gap-3">
            <div class="grid h-12 w-12 shrink-0 place-items-center rounded-lg bg-slate-900 text-sm font-semibold text-white">${escapeHTML((data.client.firstName?.[0] || '') + (data.client.lastName?.[0] || ''))}</div>
            <div>
              <div class="flex flex-wrap items-center gap-2">
                <h2 class="text-lg font-semibold text-slate-900">${escapeHTML(data.client.firstName)} ${escapeHTML(data.client.lastName)}</h2>
                <span class="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[0.6rem] font-medium text-slate-500">Read-only</span>
              </div>
              <p class="mt-0.5 text-xs text-slate-500">CIN ${escapeHTML(data.client.cin)} · ${escapeHTML(data.client.phone)}</p>
              <p class="mt-0.5 text-xs text-slate-400">Account ${escapeHTML(data.client.accountMasked)} · refreshed ${escapeHTML(formatDateTime(data.generatedAt))}</p>
            </div>
          </div>
          <div class="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 sm:text-right">
            <p class="text-[0.6rem] font-semibold uppercase tracking-wider text-slate-400">Current balance</p>
            <p class="mt-1 text-lg font-semibold text-slate-900">${escapeHTML(formatTND(data.client.balance))}</p>
          </div>
        </div>
      </section>

      <div class="mt-4 grid gap-3 sm:grid-cols-3">
        ${renderStatCard({ label: 'Active policies', value: String(data.activePolicies.length), hint: 'Cover currently in force', iconName: 'shield', tone: 'brand' })}
        ${renderStatCard({ label: 'Open requests', value: String(openRequests.length), hint: 'Being processed by Sahelny', iconName: 'pipeline', tone: 'amber' })}
        ${renderStatCard({ label: 'Total requests', value: String(data.requests.length), hint: 'Loans and insurance demands', iconName: 'activity', tone: 'navy' })}
      </div>

      <div class="mt-4 grid gap-4 xl:grid-cols-[1.1fr_0.9fr]">
        <section class="card overflow-hidden">
          <div class="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3.5 sm:px-5">
            <div><h2 class="text-sm font-extrabold text-navy-950">My policies</h2><p class="mt-0.5 text-[0.65rem] text-slate-400">Active and historical cover.</p></div>
            <span class="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[0.62rem] font-bold text-slate-400">${data.policies.length} total</span>
          </div>
          <div class="p-4 sm:p-5">
            ${data.policies.length ? `<div class="grid gap-3 sm:grid-cols-2">${data.policies.map(policyCard).join('')}</div>` : emptyState({ iconName: 'shield', title: 'No policy yet', description: 'Your active and expired policies will appear here.' })}
          </div>
        </section>

        <section class="card overflow-hidden">
          <div class="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3.5 sm:px-5">
            <div><h2 class="text-sm font-extrabold text-navy-950">Recent account activity</h2><p class="mt-0.5 text-[0.65rem] text-slate-400">Last operations at the counter.</p></div>
            <span class="text-[0.62rem] font-semibold text-slate-400">Read-only</span>
          </div>
          ${data.transactions.length ? `<div>${data.transactions.map(transactionRow).join('')}</div>` : `<div class="p-4">${emptyState({ iconName: 'receipt', title: 'No operations yet', description: 'Your withdrawals and deposits will appear here.' })}</div>`}
        </section>
      </div>

      <section class="card mt-4 overflow-hidden">
        <div class="flex flex-col gap-3 border-b border-slate-100 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div><h2 class="text-sm font-extrabold text-navy-950">My requests</h2><p class="mt-0.5 text-[0.65rem] text-slate-400">Loan dossiers and insurance demands with their live status.</p></div>
          <div class="flex items-center gap-1 rounded-xl bg-slate-100 p-1" role="tablist" aria-label="Filter requests">
            <button type="button" class="rounded-lg px-2.5 py-1.5 text-[0.65rem] font-bold text-white bg-navy-900" data-request-filter="all" role="tab" aria-selected="true">All</button>
            <button type="button" class="rounded-lg px-2.5 py-1.5 text-[0.65rem] font-bold text-slate-500 hover:text-slate-700" data-request-filter="loan" role="tab" aria-selected="false">Loans</button>
            <button type="button" class="rounded-lg px-2.5 py-1.5 text-[0.65rem] font-bold text-slate-500 hover:text-slate-700" data-request-filter="insurance" role="tab" aria-selected="false">Insurance</button>
          </div>
        </div>
        <div data-requests-list>${data.requests.length ? `<div class="divide-y divide-slate-100">${data.requests.map(requestRow).join('')}</div>` : `<div class="p-4">${emptyState({ iconName: 'activity', title: 'No requests yet', description: 'Your loan and insurance requests will appear here once created at the counter.' })}</div>`}</div>
      </section>
    `;

    page.querySelectorAll('[data-client-request]').forEach((button) => {
      button.addEventListener('click', () => openClientRequestModal(button.dataset.clientRequest, button.dataset.requestId));
    });

    const filterButtons = [...page.querySelectorAll('[data-request-filter]')];
    const requestsList = page.querySelector('[data-requests-list]');
    filterButtons.forEach((button) => {
      button.addEventListener('click', () => {
        const filter = button.dataset.requestFilter;
        filterButtons.forEach((other) => {
          const active = other === button;
          other.className = `rounded-lg px-2.5 py-1.5 text-[0.65rem] font-bold ${active ? 'bg-navy-900 text-white' : 'text-slate-500 hover:text-slate-700'}`;
          other.setAttribute('aria-selected', String(active));
        });
        const filtered = filter === 'all' ? data.requests : data.requests.filter((request) => request.kind === filter);
        requestsList.innerHTML = filtered.length
          ? `<div class="divide-y divide-slate-100">${filtered.map(requestRow).join('')}</div>`
          : `<div class="p-4">${emptyState({ iconName: 'filter', title: 'No matching requests', description: 'Try another filter.' })}</div>`;
        requestsList.querySelectorAll('[data-client-request]').forEach((row) => {
          row.addEventListener('click', () => openClientRequestModal(row.dataset.clientRequest, row.dataset.requestId));
        });
      });
    });

    page.querySelector('[data-refresh]')?.addEventListener('click', () => renderClientPortal(root));
    page.querySelector('[data-retry]')?.addEventListener('click', () => renderClientPortal(root));
  } catch (error) {
    if (!page.isConnected) return;
    page.innerHTML = renderErrorCard(error.message);
    page.querySelector('[data-retry]')?.addEventListener('click', () => renderClientPortal(root));
  }
}
