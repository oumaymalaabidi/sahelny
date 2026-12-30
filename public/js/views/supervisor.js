import { api } from '../api.js';
import {
  BENEFICIARY_LABELS,
  COVERAGE_LABELS,
  HEALTH_REGIME_LABELS,
  LOAN_TYPE_LABELS,
  RISK_SECTOR_LABELS,
} from '/shared/validators.js';
import {
  recommendationClasses,
  recommendationLabel,
} from '/shared/rag-scoring.js';
import {
  escapeHTML,
  formatDate,
  formatDateTime,
  formatPercent,
  formatTND,
  insuranceTypeLabel,
} from '../format.js';
import { state } from '../state.js';
import {
  emptyState,
  icon,
  renderErrorCard,
  renderLoadingCard,
  renderPageHeading,
  renderPipelineTimeline,
  renderShell,
  renderVerificationReport,
  statusBadge,
  toast,
} from '../ui.js';
import {
  renderRagEvaluation,
  renderRagPending,
  renderSupervisorDecisions,
} from '../rag-view.js';

function mountShell(root, { active = 'queue', title, subtitle, content }) {
  root.innerHTML = renderShell({
    user: state.user,
    active,
    title,
    subtitle,
    content: `<div id="supervisor-page">${content}</div>`,
  });
  return root.querySelector('#supervisor-page');
}

function statBlock(label, value, tone = 'slate') {
  const tones = { rose: 'text-rose-700', amber: 'text-amber-700', emerald: 'text-emerald-700', slate: 'text-slate-900' };
  return `<div class="rounded-xl border border-slate-200 bg-white px-4 py-3">
    <p class="text-[0.6rem] font-bold uppercase tracking-[0.12em] text-slate-400">${escapeHTML(label)}</p>
    <p class="mt-1 text-xl font-bold ${tones[tone] ?? tones.slate}">${escapeHTML(String(value))}</p>
  </div>`;
}

function requestTypeLabel(item) {
  if (item.kind === 'loan') return `${LOAN_TYPE_LABELS[item.type] ?? 'Loan'} loan`;
  return `${insuranceTypeLabel(item.type)} insurance`;
}

function queueRow(item) {
  const ev = item.evaluation;
  return `<a href="#/supervisor/request/${item.kind}/${item.id}" class="grid items-center gap-3 border-b border-slate-100 px-4 py-3 text-sm hover:bg-slate-50 md:grid-cols-[1.4fr_0.9fr_0.8fr_0.9fr_auto]">
    <span class="min-w-0">
      <span class="font-semibold text-slate-900">${escapeHTML(item.reference)}</span>
      <span class="mt-0.5 block truncate text-[0.65rem] text-slate-400">${escapeHTML(item.clientName)} · CIN ${escapeHTML(item.clientCin)}</span>
    </span>
    <span class="text-xs text-slate-600">
      <span class="block font-medium">${escapeHTML(requestTypeLabel(item))}</span>
      <span class="block text-[0.62rem] text-slate-400">${item.amount ? escapeHTML(formatTND(item.amount)) : escapeHTML(formatDate(item.createdAt))}</span>
    </span>
    <span class="text-xs text-slate-600">
      <span class="block font-semibold">${ev ? Number(ev.score).toFixed(2) : '—'} score</span>
      <span class="block text-[0.62rem] text-slate-400">${ev ? `${ev.insufficientCount} missing evidence` : 'evaluation pending'}</span>
    </span>
    <span>${ev ? `<span class="badge ${recommendationClasses(ev.recommendation)}">${escapeHTML(recommendationLabel(ev.recommendation))}</span>` : '<span class="text-[0.65rem] text-slate-400">Pending</span>'}</span>
    <span class="hidden justify-self-end text-slate-300 md:block">${icon('chevron-right', 'h-4 w-4')}</span>
  </a>`;
}

function queueEmpty() {
  return emptyState({
    iconName: 'check-circle',
    title: 'The supervisor queue is clear',
    description: 'Evaluated requests waiting for a decision will appear here.',
  });
}

function filterQueue(root) {
  const active = root.querySelector('[data-queue-filter][aria-selected="true"]')?.dataset.queueFilter ?? 'all';
  const query = (root.querySelector('[data-queue-search]')?.value ?? '').trim().toLowerCase();
  root.querySelectorAll('[data-queue-item]').forEach((row) => {
    const matchesFilter = active === 'all' || row.dataset.recommendation === active;
    const matchesQuery = !query || row.dataset.search.includes(query);
    row.classList.toggle('hidden', !matchesFilter || !matchesQuery);
  });
}

export async function renderSupervisorQueue(root) {
  const page = mountShell(root, {
    active: 'queue',
    title: 'Underwriting',
    subtitle: 'Decision queue',
    content: renderLoadingCard('Loading supervisor queue...'),
  });

  try {
    const data = await api.supervisorOverview();
    if (!page.isConnected) return;
    page.innerHTML = `
      ${renderPageHeading({
        eyebrow: 'Underwriting',
        title: 'Supervisor decision queue',
        subtitle: 'Underwriting evaluations are ready for a human decision. Every approval, rejection, and override is recorded.',
        actions: `<button type="button" class="btn btn-secondary" data-refresh>${icon('refresh', 'h-4 w-4')} Refresh</button>`,
      })}

      <div class="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        ${statBlock('Waiting decision', data.stats.pendingSupervisor)}
        ${statBlock('Evaluation running', data.stats.pendingEvaluation, 'amber')}
        ${statBlock('Reject recommended', data.stats.rejectRecommended, 'rose')}
        ${statBlock('Decided today', data.stats.decidedToday, 'emerald')}
      </div>

      <section class="card mt-4 overflow-hidden">
        <div class="flex flex-col gap-3 border-b border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div class="flex items-center gap-1 rounded-lg bg-slate-100 p-1" role="tablist" aria-label="Filter queue">
            ${[
              ['all', 'All'],
              ['REJECT', 'Reject'],
              ['REFER', 'Review'],
              ['APPROVE', 'Approve'],
            ]
              .map(
                ([value, label], index) =>
                  `<button type="button" class="rounded-md px-2.5 py-1.5 text-[0.68rem] font-semibold ${index === 0 ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}" data-queue-filter="${value}" aria-selected="${index === 0}">${label}</button>`,
              )
              .join('')}
          </div>
          <div class="flex items-center gap-2">
            <div class="relative">
              <span class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400">${icon('search', 'h-3.5 w-3.5')}</span>
              <input class="input h-9 w-48 py-1.5 pl-8 text-xs" placeholder="Search reference or CIN" data-queue-search />
            </div>
          </div>
        </div>
        ${
          data.items.length
            ? `<div class="divide-y divide-slate-100">
                ${data.items
                  .map(
                    (item) => `<div data-queue-item data-recommendation="${escapeHTML(item.evaluation?.recommendation ?? 'REFER')}" data-search="${escapeHTML(`${item.reference} ${item.clientCin} ${item.clientName}`.toLowerCase())}">
                      ${queueRow(item)}
                    </div>`,
                  )
                  .join('')}
              </div>`
            : `<div class="p-4">${queueEmpty()}</div>`
        }
      </section>
    `;

    page.querySelectorAll('[data-queue-filter]').forEach((button) => {
      button.addEventListener('click', () => {
        page.querySelectorAll('[data-queue-filter]').forEach((other) => {
          const active = other === button;
          other.className = `rounded-md px-2.5 py-1.5 text-[0.68rem] font-semibold ${active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`;
          other.setAttribute('aria-selected', String(active));
        });
        filterQueue(page);
      });
    });
    page.querySelector('[data-queue-search]')?.addEventListener('input', () => filterQueue(page));
    page.querySelector('[data-refresh]')?.addEventListener('click', () => renderSupervisorQueue(root));
  } catch (error) {
    if (!page.isConnected) return;
    page.innerHTML = renderErrorCard(error.message);
    page.querySelector('[data-retry]')?.addEventListener('click', () => renderSupervisorQueue(root));
  }
}

function insuranceDataRows(type, data = {}) {
  if (type === 'motor') {
    return [
      ['Plate', data.plate],
      ['Chassis / VIN', data.vin],
      ['Vehicle', [data.brand, data.model].filter(Boolean).join(' ')],
      ['Fiscal horsepower', data.fiscalCv ? `${data.fiscalCv} CV` : '—'],
      ['Bonus-Malus', data.bonusClass ? `Class ${data.bonusClass}` : '—'],
      ['Coverage', COVERAGE_LABELS[data.coverageFormula] ?? data.coverageFormula],
    ];
  }
  if (type === 'health') {
    return [
      ['CNAM ID', data.cnamId],
      ['Regime', HEALTH_REGIME_LABELS[data.regime] ?? data.regime],
      ['Beneficiaries', BENEFICIARY_LABELS[data.beneficiaryType] ?? data.beneficiaryType],
      ['Dependents', data.dependents],
      ['APCI', data.apci ? 'Yes' : 'No'],
    ];
  }
  return [
    ['Employer', data.employer],
    ['Matricule fiscal / CNSS', data.fiscalId],
    ['Job title', data.jobTitle],
    ['Risk sector', RISK_SECTOR_LABELS[data.sector] ?? data.sector],
    ['Annual gross salary', data.annualSalary ? formatTND(data.annualSalary) : '—'],
    ['Contract start', data.contractStartDate],
  ];
}

function requestDataGrid(detail) {
  const request = detail.request;
  if (detail.kind === 'loan') {
    return [
      ['Requested amount', formatTND(request.amount)],
      ['Duration', `${request.durationMonths} months`],
      ['Loan type', LOAN_TYPE_LABELS[request.loanType] ?? request.loanType],
      ['Installment', request.monthlyPayment ? formatTND(request.monthlyPayment) : '—'],
      ['Debt ratio', request.debtRatio === null ? '—' : formatPercent(request.debtRatio)],
      ['Agent', request.agentName ?? '—'],
    ];
  }
  return insuranceDataRows(request.insuranceType, request.data);
}

export async function renderSupervisorDetail(root, kind, rawId) {
  const id = Number(rawId);
  const page = mountShell(root, {
    active: 'queue',
    title: 'Underwriting',
    subtitle: 'Request review',
    content: renderLoadingCard('Loading request...'),
  });

  try {
    const detail = await api.supervisorRequest(kind, id);
    if (!page.isConnected) return;
    const request = detail.request;
    const evaluation = detail.evaluation;
    const pending = request.status === 'pending_supervisor';
    const dataRows = requestDataGrid(detail);

    page.innerHTML = `
      ${renderPageHeading({
        eyebrow: 'Supervisor review',
        title: request.reference,
        subtitle: `${detail.kind === 'loan' ? 'Banking credit file' : `${insuranceTypeLabel(request.insuranceType)} insurance demand`} · ${request.clientName} · submitted ${formatDateTime(request.createdAt)}`,
        actions: `<a href="#/supervisor" class="btn btn-secondary">${icon('arrow-left', 'h-4 w-4')} Back to queue</a>`,
      })}

      <div class="grid gap-4 xl:grid-cols-[1.55fr_0.85fr]">
        <div class="space-y-4">
          <section class="rounded-xl border border-slate-200 bg-white p-4">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div class="flex flex-wrap items-center gap-2">
                  ${statusBadge(request.status)}
                  <span class="text-[0.65rem] text-slate-400">${escapeHTML(request.agentName || '')}</span>
                </div>
                <p class="mt-2 text-base font-semibold text-slate-900">${escapeHTML(request.clientName)}</p>
                <p class="text-xs text-slate-500">CIN ${escapeHTML(request.clientCin)} · ${escapeHTML(detail.client.phone || '')}</p>
              </div>
              <div class="text-right">
                <p class="text-[0.6rem] font-bold uppercase tracking-wider text-slate-400">Account balance</p>
                <p class="mt-1 text-sm font-semibold text-slate-800">${escapeHTML(formatTND(detail.client.balance))}</p>
              </div>
            </div>
            <div class="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              ${dataRows
                .map(
                  ([label, value]) => `<div class="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
                    <p class="text-[0.58rem] font-bold uppercase tracking-wider text-slate-400">${escapeHTML(label)}</p>
                    <p class="mt-0.5 text-xs font-medium text-slate-800">${escapeHTML(String(value ?? '—'))}</p>
                  </div>`,
                )
                .join('')}
            </div>
          </section>

          ${detail.issuedPolicy ? `<div class="rounded-xl border border-emerald-200 bg-emerald-50 p-4"><p class="text-[0.65rem] font-bold uppercase tracking-wider text-emerald-700">Issued policy</p><p class="mt-1 text-sm font-semibold text-emerald-900">${escapeHTML(detail.issuedPolicy.policyNumber)} · active until ${escapeHTML(detail.issuedPolicy.validUntil)}</p></div>` : ''}
          ${evaluation ? renderRagEvaluation(evaluation, { compact: false, showEvidence: true }) : renderRagPending(request.status)}
          ${renderSupervisorDecisions(detail.decisions)}

          <details class="rounded-xl border border-slate-200 bg-white p-4">
            <summary class="cursor-pointer text-xs font-semibold text-slate-700">Document verification</summary>
            <div class="mt-3">${renderVerificationReport(request.verification, { showText: false })}</div>
          </details>

          <section class="rounded-xl border border-slate-200 bg-white p-4">
            <p class="text-[0.65rem] font-bold uppercase tracking-wider text-slate-400">Workflow timeline</p>
            <div class="mt-3">${renderPipelineTimeline(detail.events, { compact: true })}</div>
          </section>

          ${
            detail.documents.length
              ? `<section class="rounded-xl border border-slate-200 bg-white p-4">
                  <p class="text-[0.65rem] font-bold uppercase tracking-wider text-slate-400">Documents</p>
                  <div class="mt-2 grid gap-2 sm:grid-cols-2">
                    ${detail.documents
                      .map(
                        (document) => `<a href="/api/documents/${document.id}" target="_blank" rel="noopener" class="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2.5 text-xs text-slate-600 hover:bg-slate-50">
                          ${icon('file', 'h-4 w-4 text-slate-400')}
                          <span class="min-w-0 flex-1 truncate">${escapeHTML(document.originalName)}</span>
                          ${icon('external-link', 'h-3.5 w-3.5 text-slate-400')}
                        </a>`,
                      )
                      .join('')}
                  </div>
                </section>`
              : ''
          }
        </div>

        <aside class="space-y-4 xl:sticky xl:top-20 xl:self-start">
          <section class="rounded-xl border border-slate-200 bg-white p-4">
            <p class="text-[0.65rem] font-bold uppercase tracking-wider text-slate-400">Decision</p>
            ${
              pending
                ? `<div class="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <p class="text-[0.62rem] font-semibold uppercase tracking-wider text-slate-400">RAG recommendation</p>
                    <p class="mt-1 text-sm font-semibold text-slate-900">${evaluation ? escapeHTML(recommendationLabel(evaluation.recommendation)) : 'Evaluation unavailable'}</p>
                    ${evaluation ? `<p class="mt-1 text-[0.65rem] text-slate-500">Score ${Number(evaluation.score).toFixed(2)} · ${evaluation.insufficientCount} missing evidence</p>` : ''}
                  </div>
                  <form id="supervisor-decision-form" class="mt-3 space-y-3">
                    <div class="grid grid-cols-2 gap-2">
                      <label class="cursor-pointer rounded-lg border border-slate-200 p-3 text-center has-[:checked]:border-emerald-300 has-[:checked]:bg-emerald-50">
                        <input type="radio" name="decision" value="APPROVE" class="sr-only" />
                        <span class="block text-xs font-semibold text-slate-800">Approve</span>
                        <span class="mt-0.5 block text-[0.6rem] text-slate-400">Finalize file</span>
                      </label>
                      <label class="cursor-pointer rounded-lg border border-slate-200 p-3 text-center has-[:checked]:border-rose-300 has-[:checked]:bg-rose-50">
                        <input type="radio" name="decision" value="REJECT" class="sr-only" />
                        <span class="block text-xs font-semibold text-slate-800">Reject</span>
                        <span class="mt-0.5 block text-[0.6rem] text-slate-400">Close file</span>
                      </label>
                    </div>
                    <div data-override-warning class="hidden rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[0.65rem] text-amber-800">
                      This decision overrides the RAG recommendation. Explain the reason in the note.
                    </div>
                    <div>
                      <label class="field-label" for="supervisor-notes">Decision note</label>
                      <textarea id="supervisor-notes" class="textarea min-h-24" rows="4" placeholder="Record the evidence reviewed and the reason for the decision." required></textarea>
                      <p class="field-error hidden" data-decision-error></p>
                    </div>
                    <button type="submit" class="btn btn-primary w-full">${icon('check', 'h-4 w-4')} Record decision</button>
                  </form>`
                : `<div class="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">This request is no longer waiting for a decision.</div>`
            }
          </section>

          ${
            evaluation && evaluation.insufficientCount
              ? `<section class="rounded-xl border border-amber-200 bg-amber-50 p-4">
                  <p class="text-xs font-semibold text-amber-900">Missing evidence</p>
                  <p class="mt-1 text-[0.68rem] leading-5 text-amber-800">${evaluation.insufficientCount} rules could not be verified from the submitted file. Review the missing evidence before approving.</p>
                </section>`
              : ''
          }
        </aside>
      </div>
    `;

    if (!pending) return;

    const form = page.querySelector('#supervisor-decision-form');
    const warning = page.querySelector('[data-override-warning]');
    const notes = page.querySelector('#supervisor-notes');
    const errorEl = page.querySelector('[data-decision-error]');
    const recommended = evaluation?.recommendation ?? 'REFER';
    const updateWarning = () => {
      const decision = form.querySelector('input[name="decision"]:checked')?.value;
      const conflicts =
        (recommended === 'APPROVE' && decision === 'REJECT') ||
        (recommended === 'REJECT' && decision === 'APPROVE');
      warning?.classList.toggle('hidden', !conflicts);
    };
    form.querySelectorAll('input[name="decision"]').forEach((radio) => radio.addEventListener('change', updateWarning));
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const decision = form.querySelector('input[name="decision"]:checked')?.value;
      const note = notes.value.trim();
      if (!decision) {
        errorEl.textContent = 'Select approve or reject.';
        errorEl.classList.remove('hidden');
        return;
      }
      if (note.length < 5) {
        errorEl.textContent = 'Record a decision note (at least 5 characters).';
        errorEl.classList.remove('hidden');
        notes.focus();
        return;
      }
      errorEl.classList.add('hidden');
      const button = form.querySelector('button[type="submit"]');
      button.disabled = true;
      button.innerHTML = `<span class="sahelny-spinner"></span> Recording...`;
      try {
        const result = await api.supervisorDecision(kind, id, decision, note);
        toast(
          result.decision === 'APPROVE'
            ? `Approved${result.policy ? ` · policy ${result.policy.policyNumber}` : ''}.`
            : 'Request rejected.',
          result.decision === 'APPROVE' ? 'success' : 'warning',
        );
        window.scrollTo({ top: 0, behavior: 'smooth' });
        await renderSupervisorDetail(root, kind, id);
      } catch (error) {
        errorEl.textContent = error.message;
        errorEl.classList.remove('hidden');
        button.disabled = false;
        button.innerHTML = `${icon('check', 'h-4 w-4')} Record decision`;
      }
    });
  } catch (error) {
    if (!page.isConnected) return;
    page.innerHTML = renderErrorCard(error.message);
    page.querySelector('[data-retry]')?.addEventListener('click', () => renderSupervisorDetail(root, kind, rawId));
  }
}
