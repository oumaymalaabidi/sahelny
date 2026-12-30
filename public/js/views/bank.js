import { api } from '../api.js';
import { estimateLoan } from '/shared/finance.js';
import { evaluateLoanPreVerification } from '/shared/ocr/loan-rules.js';
import {
  LOAN_TYPE_LABELS,
  parseMoney,
  validateCin,
  validateDepositAmount,
  validateLoanInput,
  validateWithdrawAmount,
} from '/shared/validators.js';
import {
  escapeHTML,
  formatDate,
  formatDateTime,
  formatPercent,
  formatTND,
  loanTypeLabel,
  statusMeta,
} from '../format.js';
import { recognizeDocument } from '../ocr/engine.js';
import { renderRagEvaluation, renderRagPending, renderSupervisorDecisions } from '../rag-view.js';
import { state } from '../state.js';
import { bindUploadSlots, uploadSlotMarkup } from '../upload.js';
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
  toast,
} from '../ui.js';

function mountShell(root, { active, title, subtitle, content }) {
  root.innerHTML = renderShell({
    user: state.user,
    active,
    title,
    subtitle,
    content: `<div id="bank-page">${content}</div>`,
  });
  return root.querySelector('#bank-page');
}

function clientHeaderMarkup(client) {
  return `
    <section class="card overflow-hidden">
      <div class="flex flex-col gap-4 border-b border-slate-200 bg-white px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div class="flex items-center gap-3">
          <div class="grid h-10 w-10 place-items-center rounded-lg bg-slate-100 text-sm font-semibold text-slate-700">${escapeHTML((client.firstName?.[0] || '') + (client.lastName?.[0] || ''))}</div>
          <div>
            <p class="text-[0.62rem] font-semibold uppercase tracking-[0.12em] text-slate-400">Client identified</p>
            <p class="mt-0.5 text-base font-semibold text-slate-900">${escapeHTML(client.firstName)} ${escapeHTML(client.lastName)}</p>
          </div>
        </div>
        <div class="flex items-center gap-2">
          <span class="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[0.65rem] font-medium text-slate-600">CIN ${escapeHTML(client.cin)}</span>
          <button type="button" class="btn btn-secondary btn-sm" data-action="change-client">Change</button>
        </div>
      </div>
      <div class="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5 sm:p-5">
        <div>
          <label class="field-label">First name</label>
          <input class="input" value="${escapeHTML(client.firstName)}" disabled />
        </div>
        <div>
          <label class="field-label">Last name</label>
          <input class="input" value="${escapeHTML(client.lastName)}" disabled />
        </div>
        <div>
          <label class="field-label">CIN number</label>
          <input class="input mono" value="${escapeHTML(client.cin)}" disabled />
        </div>
        <div>
          <label class="field-label">Account number</label>
          <input class="input mono" value="${escapeHTML(client.accountMasked)}" disabled />
        </div>
        <div>
          <label class="field-label">Current balance (TND)</label>
          <input class="input mono font-bold text-brand-700" value="${escapeHTML(formatTND(client.balance, false))}" disabled data-client-balance />
        </div>
      </div>
    </section>
  `;
}

function operationCardsMarkup(selected) {
  const operations = [
    {
      id: 'withdraw',
      title: 'Withdraw',
      french: 'Retrait',
      description: 'Pay cash from the client account.',
      icon: 'arrow-down-left',
      tone: 'amber',
    },
    {
      id: 'deposit',
      title: 'Deposit',
      french: 'Versement',
      description: 'Credit cash into the client account.',
      icon: 'arrow-up-right',
      tone: 'brand',
    },
    {
      id: 'loan',
      title: 'Loan Request',
      french: 'Demande de Crédit',
      description: 'Prepare a loan dossier and verify documents.',
      icon: 'briefcase',
      tone: 'sky',
    },
  ];

  return `
    <div class="grid gap-2.5 sm:grid-cols-3">
      ${operations
        .map((operation) => {
          const active = selected === operation.id;
          const tones = {
            amber: 'bg-amber-50 text-amber-700',
            brand: 'bg-brand-50 text-brand-700',
            sky: 'bg-sky-50 text-sky-700',
          };
          return `
            <button type="button" class="group rounded-2xl border p-3.5 text-left transition ${active ? 'border-brand-300 bg-brand-50/50 ring-2 ring-brand-100' : 'border-slate-200 bg-white hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-sm'}" data-operation="${operation.id}" aria-pressed="${active}">
              <div class="flex items-center gap-2.5">
                <span class="grid h-9 w-9 place-items-center rounded-xl ${tones[operation.tone]}">${icon(operation.icon, 'h-4 w-4')}</span>
                <div class="min-w-0">
                  <p class="truncate text-xs font-extrabold text-navy-950">${operation.title}</p>
                  <p class="truncate text-[0.62rem] font-medium text-slate-400">${operation.french}</p>
                </div>
              </div>
              <p class="mt-2.5 text-[0.66rem] leading-4 text-slate-500">${operation.description}</p>
            </button>
          `;
        })
        .join('')}
    </div>
  `;
}

function transactionFormMarkup(type, client) {
  const isWithdraw = type === 'withdraw';
  const quickAmounts = isWithdraw ? [50, 100, 200, 500] : [100, 200, 500, 1000];
  return `
    <form data-form="transaction" data-type="${type}" class="space-y-4" novalidate>
      <div class="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div class="min-w-0 flex-1">
          <label class="field-label" for="tx-amount">Amount to ${isWithdraw ? 'withdraw' : 'deposit'} (TND)</label>
          <div class="input-suffix">
            <input id="tx-amount" class="input text-lg font-extrabold mono" name="amount" inputmode="decimal" placeholder="0.000" autocomplete="off" data-tx-amount />
            <span>TND</span>
          </div>
          <p class="field-help">${isWithdraw ? `Available balance: <strong class="text-slate-600">${escapeHTML(formatTND(client.balance))}</strong>` : 'The amount is credited immediately to the client account.'}</p>
          <div class="mt-2 flex flex-wrap gap-1.5">
            ${quickAmounts.map((value) => `<button type="button" class="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[0.65rem] font-bold text-slate-500 transition hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700" data-quick-amount="${value}">${value} TND</button>`).join('')}
            ${isWithdraw ? `<button type="button" class="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[0.65rem] font-bold text-amber-700 transition hover:bg-amber-100" data-quick-amount="${Number(client.balance).toFixed(3)}">Max</button>` : ''}
          </div>
          <p class="field-error hidden" data-tx-error role="alert"></p>
        </div>
        <div class="w-full rounded-2xl border border-slate-200 bg-slate-50 p-3.5 lg:w-64">
          <div class="flex items-center gap-2 text-[0.65rem] font-extrabold uppercase tracking-[0.12em] text-slate-400">
            ${icon(isWithdraw ? 'arrow-down-left' : 'arrow-up-right', 'h-3.5 w-3.5')}
            ${isWithdraw ? 'Cash out' : 'Cash in'}
          </div>
          <p class="mt-2 text-[0.68rem] leading-5 text-slate-500">${isWithdraw ? 'The withdrawal is blocked if it exceeds the available balance.' : 'Enter the exact amount received at the counter.'}</p>
          <div class="mt-3 flex items-baseline justify-between border-t border-slate-200 pt-2.5">
            <span class="text-[0.63rem] font-semibold text-slate-400">Balance after</span>
            <span class="text-sm font-extrabold text-navy-950 mono" data-balance-preview>—</span>
          </div>
        </div>
      </div>
      <div class="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
        <p class="mr-auto hidden text-[0.62rem] text-slate-400 sm:block">Validated on the server before any balance is changed.</p>
        <button type="submit" class="btn btn-primary" data-submit-transaction>
          ${icon(isWithdraw ? 'arrow-down-left' : 'arrow-up-right', 'h-4 w-4')}
          Confirm ${isWithdraw ? 'withdrawal' : 'deposit'}
        </button>
      </div>
    </form>
  `;
}

function loanDocumentMetas(client) {
  const demo = client.cin === '12345678';
  return [
    {
      slot: 'salary_slip',
      title: 'Fiche de paie',
      hint: 'Salary slip · required for income verification',
      required: true,
      sampleUrl: demo ? '/samples/fiche_paie_demo.pdf' : null,
      sampleName: 'fiche_paie_demo.pdf',
    },
    {
      slot: 'loan_contract',
      title: 'Contrat de prêt',
      hint: 'Loan contract · optional supporting document',
      required: false,
      sampleUrl: demo ? '/samples/contrat_pret_demo.pdf' : null,
      sampleName: 'contrat_pret_demo.pdf',
    },
  ];
}

function loanFormMarkup(wizard, client) {
  const draft = wizard.loanDraft;
  const estimate = (() => {
    const amount = parseMoney(draft.amount);
    const duration = Number(draft.durationMonths);
    if (!amount || !Number.isInteger(duration) || duration <= 0) return null;
    return estimateLoan(amount, draft.loanType, duration);
  })();

  return `
    <form data-form="loan" id="loan-form" class="space-y-4" novalidate>
      <div class="grid gap-3 lg:grid-cols-3">
        <div>
          <label class="field-label" for="loan-amount">Requested loan amount (TND)</label>
          <div class="input-suffix">
            <input id="loan-amount" class="input text-base font-extrabold mono" name="amount" inputmode="decimal" placeholder="20 000.000" value="${escapeHTML(draft.amount)}" data-loan-field="amount" />
            <span>TND</span>
          </div>
          <p class="field-error hidden" data-loan-error="amount"></p>
        </div>
        <div>
          <label class="field-label" for="loan-duration">Duration (months)</label>
          <input id="loan-duration" class="input mono" name="durationMonths" type="number" min="6" max="360" step="1" value="${escapeHTML(draft.durationMonths)}" data-loan-field="durationMonths" />
          <p class="field-error hidden" data-loan-error="durationMonths"></p>
        </div>
        <div>
          <label class="field-label" for="loan-type">Loan type</label>
          <select id="loan-type" class="select" name="loanType" data-loan-field="loanType">
            ${Object.entries(LOAN_TYPE_LABELS)
              .map(([value, label]) => `<option value="${value}" ${draft.loanType === value ? 'selected' : ''}>${label}</option>`)
              .join('')}
          </select>
          <p class="field-error hidden" data-loan-error="loanType"></p>
        </div>
      </div>

      <div class="grid gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 sm:grid-cols-3">
        <div>
          <p class="text-[0.6rem] font-extrabold uppercase tracking-[0.12em] text-slate-400">Annual rate</p>
          <p class="mt-1 text-sm font-extrabold text-navy-950 mono" data-estimate-rate>${estimate ? `${estimate.annualRate.toFixed(1)}%` : '—'}</p>
        </div>
        <div>
          <p class="text-[0.6rem] font-extrabold uppercase tracking-[0.12em] text-slate-400">Est. monthly installment</p>
          <p class="mt-1 text-sm font-extrabold text-navy-950 mono" data-estimate-payment>${estimate ? escapeHTML(formatTND(estimate.monthlyPayment)) : '—'}</p>
        </div>
        <div>
          <p class="text-[0.6rem] font-extrabold uppercase tracking-[0.12em] text-slate-400">Indicative check</p>
          <p class="mt-1 text-[0.68rem] font-semibold leading-5 text-slate-500">The pipeline compares the installment with the salary detected by OCR.</p>
        </div>
      </div>

      <div>
        <div class="mb-2 flex items-end justify-between gap-2">
          <div>
            <p class="text-[0.78rem] font-extrabold text-navy-950">Loan documents</p>
            <p class="mt-0.5 text-[0.66rem] text-slate-400">Attach a fresh salary slip; a loan contract is optional.</p>
          </div>
          ${client.cin === '12345678' ? `<span class="hidden rounded-full bg-emerald-50 px-2 py-1 text-[0.6rem] font-bold text-emerald-700 sm:inline-flex">Demo PDFs enabled</span>` : ''}
        </div>
        <div class="grid gap-2.5 md:grid-cols-2">
          ${wizard.loanDocs
            .map((meta) => uploadSlotMarkup(meta, wizard.files[meta.slot]))
            .join('')}
        </div>
      </div>

      <div class="rounded-2xl border border-slate-200 bg-white p-3.5" data-ocr-progress-wrap>
        <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div class="flex items-start gap-2.5">
            <div class="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-sky-50 text-sky-600">${icon('document-check', 'h-4 w-4')}</div>
            <div>
              <p class="text-xs font-extrabold text-navy-950">Document verification</p>
              <p class="mt-0.5 text-[0.66rem] leading-4 text-slate-500">The document checks run before the file is sent to underwriting.</p>
            </div>
          </div>
          <button type="button" class="btn btn-secondary btn-sm shrink-0" data-action="verify-loan">
            ${icon('document-check', 'h-3.5 w-3.5')}
            Verify documents
          </button>
        </div>
        <div class="mt-3 hidden" data-ocr-progress>
          <div class="flex items-center justify-between gap-2 text-[0.63rem] font-semibold text-slate-500">
            <span data-ocr-status>Preparing OCR...</span>
            <span data-ocr-percent>0%</span>
          </div>
          <div class="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
            <div class="h-full rounded-full bg-brand-500 transition-all duration-300" style="width: 0%" data-ocr-bar></div>
          </div>
        </div>
      </div>

      <div id="loan-verification">${wizard.verification ? renderVerificationReport(wizard.verification, { showText: true }) : emptyState({ iconName: 'document-check', title: 'Verification not run yet', description: 'Select the loan details and documents, then run the pre-verification to unlock submission.' })}</div>

      <div class="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
        <p class="mr-auto max-w-sm text-[0.62rem] leading-4 text-slate-400">The dossier is only sent when all required document checks pass.</p>
        <button type="submit" class="btn btn-dark" data-submit-loan ${wizard.verification?.passed ? '' : 'disabled'}>
          ${icon('pipeline', 'h-4 w-4')}
          Send to Multi-Agent Pipeline
        </button>
      </div>
    </form>
  `;
}

function wizardStepper(wizard) {
  const step1 = wizard.client ? 'done' : 'active';
  const step2 = wizard.client && wizard.operation ? (wizard.operation === 'loan' && !wizard.verification?.passed ? 'active' : 'done') : wizard.client ? 'active' : '';
  const step3 = wizard.success ? 'done' : wizard.verification?.passed ? 'done' : wizard.client && wizard.operation ? 'active' : '';
  const items = [
    { label: 'Client', state: step1 },
    { label: 'Operation', state: step2 },
    { label: 'Verify & send', state: step3 },
  ];
  return `
    <div class="stepper">
      ${items
        .map(
          (item, index) => `
            <div class="step-pill ${item.state === 'active' ? 'step-pill-active' : ''} ${item.state === 'done' ? 'step-pill-done' : ''}">
              ${item.state === 'done' ? icon('check', 'h-3 w-3') : `<span>${index + 1}</span>`}
              ${item.label}
            </div>
            ${index < items.length - 1 ? `<span class="text-slate-300">${icon('chevron-right', 'h-3.5 w-3.5')}</span>` : ''}
          `,
        )
        .join('')}
    </div>
  `;
}

function lookupMarkup() {
  return `
    <section class="mx-auto max-w-2xl rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
      <div class="flex items-center gap-3">
        <div class="grid h-9 w-9 place-items-center rounded-lg bg-slate-100 text-slate-600">${icon('search', 'h-4 w-4')}</div>
        <div>
          <h2 class="text-sm font-semibold text-slate-900">Find a client</h2>
          <p class="mt-0.5 text-xs text-slate-500">Search with the 8-digit CIN to open a banking operation.</p>
        </div>
      </div>
      <form data-form="lookup" class="mt-5 flex flex-col gap-2 sm:flex-row" novalidate>
        <div class="input-with-icon flex-1">
          ${icon('id-card', 'h-4 w-4')}
          <input class="input font-medium tracking-[0.12em]" id="cin-lookup" name="cin" inputmode="numeric" maxlength="8" autocomplete="off" placeholder="12345678" aria-label="Client CIN" data-cin-input />
        </div>
        <button type="submit" class="btn btn-primary sm:w-32" data-lookup-submit>
          ${icon('search', 'h-4 w-4')}
          Search
        </button>
      </form>
      <p class="field-error hidden mt-2" data-lookup-error role="alert"></p>
      <div class="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
        <span class="text-[0.65rem] text-slate-400">Demo client</span>
        <button type="button" class="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[0.68rem] font-semibold text-slate-700 hover:bg-slate-100" data-demo-cin="12345678">12345678</button>
        <span class="text-[0.62rem] text-slate-400">Ahmed Ben Ali</span>
      </div>
    </section>
  `;
}

function successMarkup(loan) {
  return `
    <div class="mx-auto max-w-4xl">
      <div class="rounded-xl border border-slate-200 bg-white">
        <div class="flex flex-col gap-4 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div class="flex items-start gap-3">
            <div class="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-emerald-50 text-emerald-700">${icon('check', 'h-5 w-5')}</div>
            <div>
              <p class="text-xs font-semibold text-slate-500">Loan submitted for underwriting</p>
              <h2 class="mt-0.5 text-lg font-bold text-slate-900">${escapeHTML(loan.reference)}</h2>
              <p class="mt-0.5 text-xs text-slate-500">${escapeHTML(loan.client?.firstName || '')} ${escapeHTML(loan.client?.lastName || '')} · ${escapeHTML(formatTND(loan.amount))}</p>
            </div>
          </div>
          <span data-submission-status>${statusBadge(loan.status)}</span>
        </div>
        <div class="grid gap-3 border-b border-slate-100 px-4 py-3 sm:grid-cols-4 sm:px-5">
          <div><p class="text-[0.58rem] font-bold uppercase tracking-wider text-slate-400">Reference</p><p class="mt-0.5 text-xs font-semibold text-slate-800">${escapeHTML(loan.reference)}</p></div>
          <div><p class="text-[0.58rem] font-bold uppercase tracking-wider text-slate-400">Installment</p><p class="mt-0.5 text-xs font-semibold text-slate-800">${loan.monthlyPayment ? escapeHTML(formatTND(loan.monthlyPayment)) : '—'}</p></div>
          <div><p class="text-[0.58rem] font-bold uppercase tracking-wider text-slate-400">Duration</p><p class="mt-0.5 text-xs font-semibold text-slate-800">${escapeHTML(String(loan.durationMonths))} months</p></div>
          <div><p class="text-[0.58rem] font-bold uppercase tracking-wider text-slate-400">Type</p><p class="mt-0.5 text-xs font-semibold text-slate-800">${escapeHTML(loanTypeLabel(loan.loanType))}</p></div>
        </div>
        <div class="space-y-4 p-4 sm:p-5">
          <div data-submission-eval>${loan.ragEvaluation ? renderRagEvaluation(loan.ragEvaluation, { compact: true, showEvidence: true }) : renderRagPending(loan.status)}</div>
          <div data-submission-decisions>${renderSupervisorDecisions(loan.supervisorDecisions || [])}</div>
          <div>
            <p class="mb-2 text-[0.65rem] font-bold uppercase tracking-wider text-slate-400">Workflow timeline</p>
            <div data-submission-timeline>${renderPipelineTimeline(loan.events)}</div>
          </div>
          <details class="rounded-lg border border-slate-200 bg-slate-50/60 p-3">
            <summary class="cursor-pointer text-xs font-semibold text-slate-700">Document verification</summary>
            <div class="mt-3">${renderVerificationReport(loan.verification, { showText: false })}</div>
          </details>
        </div>
        <div class="flex flex-wrap justify-end gap-2 border-t border-slate-100 px-4 py-3 sm:px-5">
          <button type="button" class="btn btn-secondary" data-action="view-success-loan">${icon('file', 'h-4 w-4')} View request</button>
          <button type="button" class="btn btn-secondary" data-action="restart-demand">${icon('plus', 'h-4 w-4')} New demand</button>
          <a href="#/bank" class="btn btn-primary">${icon('home', 'h-4 w-4')} Overview</a>
        </div>
      </div>
    </div>
  `;
}

function pollLoanUnderwriting(root, loanId) {
  let attempts = 0;
  const tick = async () => {
    if (!document.body.contains(root)) return;
    attempts += 1;
    try {
      const { loan } = await api.bankLoan(loanId);
      const statusEl = root.querySelector('[data-submission-status]');
      const evalEl = root.querySelector('[data-submission-eval]');
      const decisionsEl = root.querySelector('[data-submission-decisions]');
      const timelineEl = root.querySelector('[data-submission-timeline]');
      if (statusEl) statusEl.innerHTML = statusBadge(loan.status);
      if (evalEl) {
        evalEl.innerHTML = loan.ragEvaluation
          ? renderRagEvaluation(loan.ragEvaluation, { compact: true, showEvidence: true })
          : renderRagPending(loan.status);
      }
      if (decisionsEl) decisionsEl.innerHTML = renderSupervisorDecisions(loan.supervisorDecisions || []);
      if (timelineEl) timelineEl.innerHTML = renderPipelineTimeline(loan.events);
      if (['pending_supervisor', 'approved', 'rejected'].includes(loan.status)) {
        if (loan.status === 'pending_supervisor') {
          toast('Underwriting evaluation complete. The file is now in the supervisor queue.', 'info', 5000);
        }
        return;
      }
    } catch {
      // Keep polling; transient network errors should not stop the status refresh.
    }
    if (attempts < 80) setTimeout(tick, 3000);
  };
  setTimeout(tick, 1200);
}

function receiptMarkup(result, type, agentName) {
  const isWithdraw = type === 'withdraw';
  return `
    <div class="bg-white p-4 sm:p-5">
      <div class="rounded-2xl border border-slate-200 p-4">
        <div class="flex items-start justify-between gap-4 border-b border-dashed border-slate-200 pb-3.5">
          <div class="flex items-center gap-2.5">
            <img src="/assets/logo.svg" alt="" class="h-9 w-9 rounded-xl" />
            <div>
              <p class="text-sm font-extrabold text-navy-950">Sahelny</p>
              <p class="text-[0.6rem] text-slate-400">Bank counter receipt</p>
            </div>
          </div>
          <span class="badge ${isWithdraw ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-emerald-50 text-emerald-700 border-emerald-200'}">${isWithdraw ? 'Withdrawal' : 'Deposit'}</span>
        </div>
        <div class="grid gap-3 py-4 sm:grid-cols-2">
          <div><p class="text-[0.6rem] font-extrabold uppercase tracking-wider text-slate-400">Reference</p><p class="mt-0.5 text-xs font-extrabold text-navy-950 mono">${escapeHTML(result.transaction.reference)}</p></div>
          <div><p class="text-[0.6rem] font-extrabold uppercase tracking-wider text-slate-400">Date</p><p class="mt-0.5 text-xs font-bold text-slate-700">${escapeHTML(formatDateTime(result.transaction.createdAt))}</p></div>
          <div><p class="text-[0.6rem] font-extrabold uppercase tracking-wider text-slate-400">Client</p><p class="mt-0.5 text-xs font-bold text-slate-700">${escapeHTML(result.client.firstName)} ${escapeHTML(result.client.lastName)}</p></div>
          <div><p class="text-[0.6rem] font-extrabold uppercase tracking-wider text-slate-400">CIN</p><p class="mt-0.5 text-xs font-bold text-slate-700 mono">${escapeHTML(result.client.cin)}</p></div>
        </div>
        <div class="rounded-xl bg-slate-50 px-3.5 py-3">
          <div class="flex items-baseline justify-between gap-3">
            <span class="text-xs font-bold text-slate-500">${isWithdraw ? 'Amount withdrawn' : 'Amount deposited'}</span>
            <span class="text-lg font-extrabold ${isWithdraw ? 'text-amber-700' : 'text-emerald-700'} mono">${isWithdraw ? '−' : '+'}${escapeHTML(formatTND(result.transaction.amount))}</span>
          </div>
          <div class="mt-2 flex items-baseline justify-between gap-3 border-t border-slate-200 pt-2">
            <span class="text-[0.68rem] font-semibold text-slate-400">New balance</span>
            <span class="text-sm font-extrabold text-navy-950 mono">${escapeHTML(formatTND(result.transaction.balanceAfter))}</span>
          </div>
        </div>
        <div class="mt-3 flex items-center justify-between gap-3 text-[0.62rem] text-slate-400">
          <span>Operator: ${escapeHTML(agentName)}</span>
          <span>Account: ${escapeHTML(result.client.accountMasked)}</span>
        </div>
      </div>
      <p class="mt-3 text-center text-[0.58rem] text-slate-400">Synthetic demo receipt · Sahelny v1.0</p>
    </div>
  `;
}

async function openLoanDetailModal(id, existingLoan = null) {
  const modal = openModal({
    title: 'Loan file',
    subtitle: 'Stored verification, documents and multi-agent timeline.',
    content: renderLoadingCard('Loading loan file...'),
    footer: `<button type="button" class="btn btn-secondary" data-modal-close>Close</button>`,
  });
  modal.wrapper.querySelectorAll('[data-modal-close]').forEach((button) => button.addEventListener('click', modal.close));

  try {
    const { loan } = existingLoan ? { loan: existingLoan } : await api.bankLoan(id);
    if (!modal.wrapper.isConnected) return;
    const status = statusMeta(loan.status);
    modal.body.innerHTML = `
      <div class="space-y-4 p-4 sm:p-5">
        <div class="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div class="flex items-center gap-2"><span class="text-[0.64rem] font-extrabold uppercase tracking-[0.13em] text-slate-400">${escapeHTML(loan.reference)}</span>${statusBadge(loan.status)}</div>
            <p class="mt-1.5 text-base font-extrabold text-navy-950">${escapeHTML(loan.client?.firstName || '')} ${escapeHTML(loan.client?.lastName || '')}</p>
            <p class="mt-0.5 text-[0.68rem] text-slate-400">CIN ${escapeHTML(loan.client?.cin || '—')} · ${escapeHTML(formatDate(loan.createdAt))} · ${escapeHTML(loan.agentName || 'Agent')}</p>
          </div>
          <div class="text-left sm:text-right">
            <p class="text-[0.6rem] font-extrabold uppercase tracking-wider text-slate-400">Requested amount</p>
            <p class="mt-1 text-xl font-extrabold text-navy-950 mono">${escapeHTML(formatTND(loan.amount))}</p>
          </div>
        </div>
        <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
          ${[
            ['Duration', `${loan.durationMonths} months`],
            ['Loan type', loanTypeLabel(loan.loanType)],
            ['Monthly installment', loan.monthlyPayment ? formatTND(loan.monthlyPayment) : '—'],
            ['Debt ratio', loan.debtRatio === null ? '—' : formatPercent(loan.debtRatio)],
          ]
            .map(
              ([label, value]) => `<div class="rounded-xl border border-slate-200 bg-white px-3 py-2.5"><p class="text-[0.58rem] font-extrabold uppercase tracking-wider text-slate-400">${label}</p><p class="mt-0.5 text-xs font-extrabold text-navy-950 mono">${escapeHTML(String(value))}</p></div>`,
            )
            .join('')}
        </div>
        ${loan.ragEvaluation ? renderRagEvaluation(loan.ragEvaluation, { compact: true, showEvidence: true }) : renderRagPending(loan.status)}
        ${renderSupervisorDecisions(loan.supervisorDecisions || [])}
        <div>
          <p class="mb-2 text-[0.72rem] font-extrabold uppercase tracking-[0.12em] text-slate-500">Workflow timeline</p>
          ${renderPipelineTimeline(loan.events, { compact: true })}
        </div>
        <div>
          <p class="mb-2 text-[0.72rem] font-extrabold uppercase tracking-[0.12em] text-slate-500">Document verification</p>
          ${renderVerificationReport(loan.verification, { showText: true })}
        </div>
        ${
          loan.documents?.length
            ? `<div><p class="mb-2 text-[0.72rem] font-extrabold uppercase tracking-[0.12em] text-slate-500">Stored documents</p><div class="grid gap-2 sm:grid-cols-2">${loan.documents
                .map(
                  (doc) => `<a href="/api/documents/${doc.id}" target="_blank" rel="noopener" class="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold text-slate-600 hover:border-brand-200 hover:bg-brand-50/40">${icon('file', 'h-4 w-4 text-slate-400')}<span class="min-w-0 flex-1 truncate">${escapeHTML(doc.originalName)}</span>${icon('external-link', 'h-3.5 w-3.5 text-slate-400')}</a>`,
                )
                .join('')}</div></div>`
            : ''
        }
      </div>
    `;
  } catch (error) {
    if (modal.wrapper.isConnected) {
      modal.body.innerHTML = `<div class="p-5">${renderErrorCard(error.message)}</div>`;
    }
  }
}

export async function renderBankDashboard(root) {
  const page = mountShell(root, {
    active: 'dashboard',
    title: 'Bank counter',
    subtitle: 'Overview',
    content: renderLoadingCard('Loading counter overview...'),
  });

  try {
    const data = await api.bankSummary();
    if (!page.isConnected) return;

    page.innerHTML = `
      ${renderPageHeading({
        eyebrow: 'Bank agent workspace',
        title: 'Bank counter overview',
        subtitle: 'Cash operations and loan files.',
        actions: `<a href="#/bank/new" class="btn btn-primary">${icon('plus', 'h-4 w-4')} New Demand <span class="hidden sm:inline">/ Nouvelle Demande</span></a>`,
      })}

      <div class="grid gap-3 lg:grid-cols-3">
        ${renderStatCard({ label: "Today's operations", value: String(data.stats.todayOperations), hint: `${formatTND(data.stats.todayVolume)} processed today`, iconName: 'receipt', tone: 'brand' })}
        ${renderStatCard({ label: 'Loans in pipeline', value: String(data.stats.pendingLoans), hint: 'Submitted, verified, or awaiting review', iconName: 'pipeline', tone: 'amber' })}
        ${renderStatCard({ label: 'Clients in registry', value: String(data.stats.totalClients), hint: 'Searchable by 8-digit CIN', iconName: 'users', tone: 'navy' })}
      </div>

      <div class="mt-4 grid gap-4 xl:grid-cols-[1.45fr_0.8fr]">
        <section class="card overflow-hidden">
          <div class="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3.5 sm:px-5">
            <div>
              <h2 class="text-sm font-extrabold text-navy-950">Recent cash operations</h2>
              <p class="mt-0.5 text-[0.65rem] text-slate-400">Latest withdrawals and deposits across the counter.</p>
            </div>
          </div>
          ${
            data.recentTransactions.length
              ? `<div class="divide-y divide-slate-100 md:hidden">
                  ${data.recentTransactions
                    .slice(0, 6)
                    .map(
                      (transaction) => `
                        <div class="flex items-center gap-3 px-4 py-3">
                          <span class="grid h-8 w-8 shrink-0 place-items-center rounded-lg ${transaction.type === 'withdraw' ? 'bg-amber-50 text-amber-600' : 'bg-emerald-50 text-emerald-600'}">${icon(transaction.type === 'withdraw' ? 'arrow-down-left' : 'arrow-up-right', 'h-3.5 w-3.5')}</span>
                          <div class="min-w-0 flex-1">
                            <div class="flex items-center justify-between gap-2">
                              <p class="truncate text-xs font-bold text-slate-700">${escapeHTML(transaction.clientName || '—')}</p>
                              <span class="shrink-0 text-xs font-extrabold ${transaction.type === 'withdraw' ? 'text-amber-700' : 'text-emerald-700'} mono">${transaction.type === 'withdraw' ? '−' : '+'}${escapeHTML(formatTND(transaction.amount))}</span>
                            </div>
                            <p class="mt-0.5 truncate text-[0.62rem] text-slate-400">${escapeHTML(transaction.reference)} · ${escapeHTML(formatDateTime(transaction.createdAt))}</p>
                          </div>
                        </div>`,
                    )
                    .join('')}
                </div>
                <div class="table-wrap hidden md:block">
                  <table class="data-table">
                    <thead><tr><th>Operation</th><th>Client</th><th>Amount</th><th>Balance after</th><th>When</th></tr></thead>
                    <tbody>
                      ${data.recentTransactions
                        .map(
                          (transaction) => `
                            <tr>
                              <td>
                                <div class="flex items-center gap-2">
                                  <span class="grid h-8 w-8 place-items-center rounded-lg ${transaction.type === 'withdraw' ? 'bg-amber-50 text-amber-600' : 'bg-emerald-50 text-emerald-600'}">${icon(transaction.type === 'withdraw' ? 'arrow-down-left' : 'arrow-up-right', 'h-3.5 w-3.5')}</span>
                                  <div><p class="text-xs font-extrabold text-slate-700">${escapeHTML(transaction.reference)}</p><p class="text-[0.6rem] text-slate-400">${escapeHTML(transaction.type)}</p></div>
                                </div>
                              </td>
                              <td><p class="text-xs font-bold text-slate-700">${escapeHTML(transaction.clientName || '—')}</p><p class="text-[0.6rem] text-slate-400 mono">${escapeHTML(transaction.clientCin || '')}</p></td>
                              <td><span class="text-xs font-extrabold ${transaction.type === 'withdraw' ? 'text-amber-700' : 'text-emerald-700'} mono">${transaction.type === 'withdraw' ? '−' : '+'}${escapeHTML(formatTND(transaction.amount))}</span></td>
                              <td class="text-xs font-semibold text-slate-600 mono">${escapeHTML(formatTND(transaction.balanceAfter))}</td>
                              <td><p class="text-[0.65rem] font-semibold text-slate-500">${escapeHTML(formatDateTime(transaction.createdAt))}</p><p class="text-[0.58rem] text-slate-400">${escapeHTML(transaction.agentName || '')}</p></td>
                            </tr>`,
                        )
                        .join('')}
                    </tbody>
                  </table>
                </div>`
              : `<div class="p-4">${emptyState({ iconName: 'receipt', title: 'No cash operations yet', description: 'Start a new demand and complete a withdrawal or deposit.' })}</div>`
          }
        </section>

        <section class="card overflow-hidden">
          <div class="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3.5 sm:px-5">
            <div>
              <h2 class="text-sm font-extrabold text-navy-950">Loan files</h2>
              <p class="mt-0.5 text-[0.65rem] text-slate-400">Recent dossiers and their current status.</p>
            </div>
          </div>
          ${
            data.recentLoans.length
              ? `<div class="divide-y divide-slate-100">
                  ${data.recentLoans
                    .map(
                      (loan) => `
                        <button type="button" class="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-slate-50 sm:px-5" data-loan-id="${loan.id}">
                          <span class="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-500">${icon('briefcase', 'h-4 w-4')}</span>
                          <span class="min-w-0 flex-1">
                            <span class="flex flex-wrap items-center gap-1.5"><span class="text-xs font-extrabold text-slate-700">${escapeHTML(loan.clientName || 'Client')}</span>${statusBadge(loan.status)}</span>
                            <span class="mt-0.5 block text-[0.62rem] text-slate-400">${escapeHTML(loan.reference)} · ${escapeHTML(formatTND(loan.amount))}</span>
                          </span>
                          ${icon('chevron-right', 'h-4 w-4 shrink-0 text-slate-300')}
                        </button>`,
                    )
                    .join('')}
                </div>`
              : `<div class="p-4">${emptyState({ iconName: 'briefcase', title: 'No loan files yet', description: 'Loan requests will appear here after submission.' })}</div>`
          }
        </section>
      </div>
    `;

    page.querySelectorAll('[data-demo-cin]').forEach((button) => {
      button.addEventListener('click', () => {
        window.location.hash = '#/bank/new';
        sessionStorage.setItem('sahelny:demoCin', button.dataset.demoCin);
      });
    });
    page.querySelectorAll('[data-loan-id]').forEach((button) => {
      button.addEventListener('click', () => openLoanDetailModal(button.dataset.loanId));
    });
    page.querySelector('[data-retry]')?.addEventListener('click', () => renderBankDashboard(root));
  } catch (error) {
    if (!page.isConnected) return;
    page.innerHTML = renderErrorCard(error.message);
    page.querySelector('[data-retry]')?.addEventListener('click', () => renderBankDashboard(root));
  }
}

export async function renderNewDemand(root) {
  const page = mountShell(root, {
    active: 'new',
    title: 'Bank counter',
    subtitle: 'New demand',
    content: `
      ${renderPageHeading({
        eyebrow: 'Bank agent workspace',
        title: 'New demand / Nouvelle Demande',
        subtitle: 'Identify the client, choose the operation, and validate every detail before submission.',
        actions: `<a href="#/bank" class="btn btn-secondary">${icon('arrow-left', 'h-4 w-4')} Back to overview</a>`,
      })}
      <div id="bank-wizard" class="space-y-4">
        <div id="wizard-stepper"></div>
        <div id="wizard-body"></div>
      </div>
    `,
  });

  const wizardRoot = page.querySelector('#bank-wizard');
  if (!wizardRoot) return;

  const wizard = {
    client: null,
    operation: null,
    loanDocs: [],
    files: { salary_slip: null, loan_contract: null },
    ocr: {},
    verification: null,
    loanDraft: { amount: '', durationMonths: '48', loanType: 'personal' },
    busy: false,
    success: null,
  };

  const stepper = () => {
    const stepperEl = wizardRoot.querySelector('#wizard-stepper');
    if (stepperEl) stepperEl.innerHTML = wizardStepper(wizard);
  };

  const body = () => wizardRoot.querySelector('#wizard-body');

  const renderLookup = () => {
    wizard.client = null;
    wizard.operation = null;
    wizard.success = null;
    wizard.verification = null;
    wizard.ocr = {};
    wizard.files = { salary_slip: null, loan_contract: null };
    stepper();
    body().innerHTML = lookupMarkup();
    const input = body().querySelector('[data-cin-input]');
    if (input) {
      setTimeout(() => {
        input.focus();
        const demo = sessionStorage.getItem('sahelny:demoCin');
        if (demo) {
          input.value = demo;
          sessionStorage.removeItem('sahelny:demoCin');
        }
      }, 50);
    }
  };

  const renderWorkspace = () => {
    stepper();
    body().innerHTML = `
      <div class="space-y-4">
        ${clientHeaderMarkup(wizard.client)}
        <section class="card p-4 sm:p-5">
          <div class="mb-3 flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 class="text-sm font-extrabold text-navy-950">Choose the banking operation</h2>
              <p class="mt-0.5 text-[0.66rem] text-slate-400">The client profile above stays read-only.</p>
            </div>
            <span class="rounded-full bg-slate-100 px-2.5 py-1 text-[0.62rem] font-bold text-slate-500">${escapeHTML(wizard.client.cin)}</span>
          </div>
          ${operationCardsMarkup(wizard.operation)}
          <div class="mt-4 border-t border-slate-100 pt-4">
            <div id="operation-form"></div>
          </div>
        </section>
      </div>
    `;
    renderOperationForm();
  };

  const renderOperationForm = () => {
    const container = body()?.querySelector('#operation-form');
    if (!container) return;
    if (!wizard.operation) {
      container.innerHTML = emptyState({
        iconName: 'wallet',
        title: 'Select an operation to continue',
        description: 'Withdraw, deposit, or prepare a loan dossier for this client.',
      });
      return;
    }

    if (wizard.operation === 'withdraw' || wizard.operation === 'deposit') {
      container.innerHTML = transactionFormMarkup(wizard.operation, wizard.client);
      const input = container.querySelector('[data-tx-amount]');
      input?.focus();
      return;
    }

    wizard.loanDocs = loanDocumentMetas(wizard.client);
    container.innerHTML = loanFormMarkup(wizard, wizard.client);
    bindUploadSlots(container, {
      files: wizard.files,
      slotMetas: wizard.loanDocs,
      onChange() {
        invalidateLoanVerification('The documents changed. Run the pre-verification again.');
      },
    });
  };

  const invalidateLoanVerification = (message = 'The loan details changed. Run the pre-verification again.') => {
    wizard.verification = null;
    wizard.ocr = {};
    const panel = body()?.querySelector('#loan-verification');
    if (panel) {
      panel.innerHTML = emptyState({
        iconName: 'document-check',
        title: 'Re-run verification',
        description: message,
      });
    }
    const submit = body()?.querySelector('[data-submit-loan]');
    if (submit) submit.disabled = true;
    stepper();
  };

  const readLoanDraft = () => {
    const form = body()?.querySelector('#loan-form');
    if (!form) return { ...wizard.loanDraft };
    form.querySelectorAll('[data-loan-field]').forEach((field) => {
      wizard.loanDraft[field.dataset.loanField] = field.value;
    });
    return { ...wizard.loanDraft };
  };

  const updateEstimate = () => {
    const draft = readLoanDraft();
    const amount = parseMoney(draft.amount);
    const duration = Number(draft.durationMonths);
    const estimate = amount && Number.isInteger(duration) && duration > 0 ? estimateLoan(amount, draft.loanType, duration) : null;
    const rateEl = body()?.querySelector('[data-estimate-rate]');
    const paymentEl = body()?.querySelector('[data-estimate-payment]');
    if (rateEl) rateEl.textContent = estimate ? `${estimate.annualRate.toFixed(1)}%` : '—';
    if (paymentEl) paymentEl.textContent = estimate ? formatTND(estimate.monthlyPayment) : '—';
    const preview = body()?.querySelector('[data-balance-preview]');
    if (preview && wizard.operation !== 'loan') {
      const txAmount = parseMoney(body()?.querySelector('[data-tx-amount]')?.value);
      if (txAmount !== null && txAmount > 0) {
        preview.textContent = formatTND(Math.max(0, wizard.operation === 'withdraw' ? wizard.client.balance - txAmount : wizard.client.balance + txAmount));
      } else {
        preview.textContent = '—';
      }
    }
  };

  const showFieldErrors = (container, errors, selectorPrefix) => {
    container.querySelectorAll('[data-loan-error]').forEach((el) => {
      el.textContent = '';
      el.classList.add('hidden');
    });
    for (const [field, message] of Object.entries(errors)) {
      const errorEl = container.querySelector(`[data-loan-error="${field}"]`);
      if (errorEl) {
        errorEl.textContent = message;
        errorEl.classList.remove('hidden');
      }
      const input = container.querySelector(`[data-loan-field="${field}"]`);
      input?.setAttribute('aria-invalid', 'true');
    }
    if (Object.keys(errors).length) {
      const first = container.querySelector('[aria-invalid="true"]');
      first?.focus();
    }
  };

  const runLoanVerification = async () => {
    if (wizard.busy) return;
    readLoanDraft();
    const loanValidation = validateLoanInput(wizard.loanDraft);
    const form = body()?.querySelector('#loan-form');
    if (!form) return;
    form.querySelectorAll('[data-loan-field]').forEach((input) => input.removeAttribute('aria-invalid'));
    showFieldErrors(form, loanValidation.errors);

    if (!loanValidation.valid) {
      toast('Please correct the loan details first.', 'error');
      return;
    }
    if (!wizard.files.salary_slip) {
      toast('Upload the salary slip before running verification.', 'error');
      return;
    }

    const entries = Object.entries(wizard.files).filter(([, file]) => file);
    wizard.busy = true;
    wizard.verification = null;
    const verifyButton = form.querySelector('[data-action="verify-loan"]');
    const submitButton = form.querySelector('[data-submit-loan]');
    if (verifyButton) verifyButton.disabled = true;
    if (submitButton) submitButton.disabled = true;
    const progressWrap = form.querySelector('[data-ocr-progress]');
    const progressBar = form.querySelector('[data-ocr-bar]');
    const progressStatus = form.querySelector('[data-ocr-status]');
    const progressPercent = form.querySelector('[data-ocr-percent]');
    progressWrap?.classList.remove('hidden');
    const setProgress = (percentValue, label) => {
      const percent = Math.max(0, Math.min(100, Math.round(percentValue)));
      if (progressBar) progressBar.style.width = `${percent}%`;
      if (progressPercent) progressPercent.textContent = `${percent}%`;
      if (progressStatus && label) progressStatus.textContent = label;
    };

    try {
      const ocr = {};
      for (let index = 0; index < entries.length; index += 1) {
        const [slot, file] = entries[index];
        const base = (index / entries.length) * 100;
        setProgress(base, `Reading ${file.name}...`);
        const result = await recognizeDocument(file, {
          onProgress(payload) {
            const fraction = Number(payload.progress) || 0;
            setProgress(base + (fraction / entries.length) * 100, `${file.name} — ${payload.message}`);
          },
        });
        ocr[slot] = result;
        setProgress(((index + 1) / entries.length) * 100, `${file.name} extracted`);
      }

      wizard.ocr = ocr;
      const report = evaluateLoanPreVerification({
        client: wizard.client,
        loan: loanValidation.data,
        documents: Object.entries(ocr).map(([slot, result]) => ({
          slot,
          fileName: wizard.files[slot].name,
          mimeType: wizard.files[slot].type,
          size: wizard.files[slot].size,
          text: result.text,
          confidence: result.confidence,
        })),
      });
      wizard.verification = report;
      const panel = body()?.querySelector('#loan-verification');
      if (panel) panel.innerHTML = renderVerificationReport(report, { showText: true });
      const nextSubmit = body()?.querySelector('[data-submit-loan]');
      if (nextSubmit) nextSubmit.disabled = !report.passed;
      if (report.passed) {
        toast('Document pre-verification passed.', 'success');
      } else {
        toast('Document pre-verification needs attention. Review the checklist.', 'warning', 5200);
      }
      stepper();
    } catch (error) {
      console.error(error);
      toast(error.message || 'OCR verification failed.', 'error', 6000);
      const panel = body()?.querySelector('#loan-verification');
      if (panel) {
        panel.innerHTML = renderErrorCard(error.message || 'OCR verification failed. Try a sharper document.');
        panel.querySelector('[data-retry]')?.addEventListener('click', runLoanVerification);
      }
    } finally {
      wizard.busy = false;
      progressWrap?.classList.add('hidden');
      const nextVerify = body()?.querySelector('[data-action="verify-loan"]');
      if (nextVerify) nextVerify.disabled = false;
      const nextSubmit = body()?.querySelector('[data-submit-loan]');
      if (nextSubmit) nextSubmit.disabled = !wizard.verification?.passed;
    }
  };

  const submitLoan = async (form) => {
    if (wizard.busy || !wizard.verification?.passed) {
      toast('Run and pass the document pre-verification first.', 'warning');
      return;
    }
    readLoanDraft();
    const validation = validateLoanInput(wizard.loanDraft);
    if (!validation.valid) {
      showFieldErrors(form, validation.errors);
      return;
    }
    wizard.busy = true;
    const submitButton = form.querySelector('[data-submit-loan]');
    if (submitButton) {
      submitButton.disabled = true;
      submitButton.innerHTML = `<span class="sahelny-spinner"></span> Sending...`;
    }
    try {
      const formData = new FormData();
      formData.append(
        'payload',
        JSON.stringify({
          clientId: wizard.client.id,
          amount: validation.data.amount,
          durationMonths: validation.data.durationMonths,
          loanType: validation.data.loanType,
          documents: Object.entries(wizard.ocr).map(([slot, result]) => ({
            slot,
            text: result.text,
            confidence: result.confidence,
          })),
        }),
      );
      for (const [slot, file] of Object.entries(wizard.files)) {
        if (file) formData.append(slot, file);
      }
      const result = await api.bankCreateLoan(formData);
      wizard.success = result.loan;
      stepper();
      body().innerHTML = successMarkup(result.loan);
      pollLoanUnderwriting(wizardRoot, result.loan.id);
      toast('Loan submitted. Underwriting evaluation is running.', 'success');
    } catch (error) {
      console.error(error);
      if (error.code === 'VERIFICATION_FAILED' && error.meta?.report) {
        wizard.verification = error.meta.report;
        const panel = body()?.querySelector('#loan-verification');
        if (panel) panel.innerHTML = renderVerificationReport(error.meta.report, { showText: true });
      }
      toast(error.message || 'Could not submit the loan dossier.', 'error', 6000);
    } finally {
      wizard.busy = false;
      if (body()?.querySelector('#loan-form')) {
        const nextSubmit = body().querySelector('[data-submit-loan]');
        if (nextSubmit) {
          nextSubmit.disabled = !wizard.verification?.passed;
          nextSubmit.innerHTML = `${icon('pipeline', 'h-4 w-4')} Send to Multi-Agent Pipeline`;
        }
      }
    }
  };

  const submitTransaction = async (form, type) => {
    if (wizard.busy) return;
    const input = form.querySelector('[data-tx-amount]');
    const errorEl = form.querySelector('[data-tx-error]');
    const amountValue = input?.value ?? '';
    const validationError =
      type === 'withdraw'
        ? validateWithdrawAmount(amountValue, wizard.client.balance)
        : validateDepositAmount(amountValue);
    if (validationError) {
      if (errorEl) {
        errorEl.textContent = validationError;
        errorEl.classList.remove('hidden');
      }
      input?.setAttribute('aria-invalid', 'true');
      input?.focus();
      return;
    }
    input?.removeAttribute('aria-invalid');
    if (errorEl) errorEl.classList.add('hidden');
    const button = form.querySelector('[data-submit-transaction]');
    wizard.busy = true;
    if (button) {
      button.disabled = true;
      button.innerHTML = `<span class="sahelny-spinner"></span> Processing...`;
    }
    try {
      const result = await api.bankCreateTransaction(wizard.client.id, type, amountValue);
      wizard.client = { ...wizard.client, ...result.client };
      const headerBalance = body()?.querySelector('[data-client-balance]');
      if (headerBalance) headerBalance.value = formatTND(wizard.client.balance, false);
      renderOperationForm();
      toast(`${type === 'withdraw' ? 'Withdrawal' : 'Deposit'} recorded successfully.`, 'success');
      const modal = openModal({
        title: 'Operation receipt',
        subtitle: 'The balance has been updated in the database.',
        content: receiptMarkup(result, type, state.user.fullName),
        width: 'md',
        footer: `
          <div class="flex flex-wrap justify-end gap-2">
            <button type="button" class="btn btn-secondary no-print" data-modal-close>Close</button>
            <button type="button" class="btn btn-primary no-print" data-print-receipt>${icon('print', 'h-4 w-4')} Print receipt</button>
          </div>
        `,
      });
      modal.wrapper.querySelectorAll('[data-modal-close]').forEach((closeButton) => closeButton.addEventListener('click', modal.close));
      modal.footer?.querySelector('[data-print-receipt]')?.addEventListener('click', () => window.print());
    } catch (error) {
      console.error(error);
      if (errorEl) {
        errorEl.textContent = error.message;
        errorEl.classList.remove('hidden');
      }
      toast(error.message || 'The operation failed.', 'error');
    } finally {
      wizard.busy = false;
      if (body()?.querySelector('[data-submit-transaction]')) {
        const nextButton = body().querySelector('[data-submit-transaction]');
        nextButton.disabled = false;
        nextButton.innerHTML = `${icon(type === 'withdraw' ? 'arrow-down-left' : 'arrow-up-right', 'h-4 w-4')} Confirm ${type === 'withdraw' ? 'withdrawal' : 'deposit'}`;
      }
    }
  };

  wizardRoot.addEventListener('click', async (event) => {
    const operationButton = event.target.closest('[data-operation]');
    if (operationButton && wizard.client) {
      wizard.operation = operationButton.dataset.operation;
      renderWorkspace();
      return;
    }

    const demoCin = event.target.closest('[data-demo-cin]');
    if (demoCin) {
      const input = body()?.querySelector('[data-cin-input]');
      if (input) input.value = demoCin.dataset.demoCin;
      return;
    }

    const quick = event.target.closest('[data-quick-amount]');
    if (quick) {
      const input = body()?.querySelector('[data-tx-amount]');
      if (input) {
        input.value = quick.dataset.quickAmount;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.focus();
      }
      return;
    }

    if (event.target.closest('[data-action="change-client"]')) {
      renderLookup();
      return;
    }

    if (event.target.closest('[data-action="verify-loan"]')) {
      await runLoanVerification();
      return;
    }

    if (event.target.closest('[data-action="restart-demand"]')) {
      renderLookup();
      return;
    }

    if (event.target.closest('[data-action="view-success-loan"]') && wizard.success) {
      openLoanDetailModal(wizard.success.id);
    }
  });

  wizardRoot.addEventListener('input', (event) => {
    if (event.target.matches('[data-cin-input]')) {
      event.target.value = event.target.value.replace(/\D/g, '').slice(0, 8);
      return;
    }
    if (event.target.matches('[data-tx-amount]')) {
      const errorEl = event.target.closest('form')?.querySelector('[data-tx-error]');
      if (errorEl) errorEl.classList.add('hidden');
      event.target.removeAttribute('aria-invalid');
      updateEstimate();
      return;
    }
    if (event.target.matches('[data-loan-field]')) {
      readLoanDraft();
      updateEstimate();
      if (wizard.verification) invalidateLoanVerification();
    }
  });

  wizardRoot.addEventListener('change', (event) => {
    if (event.target.matches('[data-loan-field]')) {
      readLoanDraft();
      updateEstimate();
      if (wizard.verification) invalidateLoanVerification();
    }
  });

  wizardRoot.addEventListener('submit', async (event) => {
    const form = event.target;
    if (form.dataset.form === 'lookup') {
      event.preventDefault();
      const input = form.querySelector('[data-cin-input]');
      const errorEl = form.closest('#bank-wizard')?.querySelector('[data-lookup-error]');
      const cin = input?.value.trim() ?? '';
      const error = validateCin(cin);
      if (error) {
        if (errorEl) {
          errorEl.textContent = error;
          errorEl.classList.remove('hidden');
        }
        input?.setAttribute('aria-invalid', 'true');
        input?.focus();
        return;
      }
      input?.removeAttribute('aria-invalid');
      if (errorEl) {
        errorEl.classList.add('hidden');
        errorEl.textContent = '';
      }
      const submitButton = form.querySelector('[data-lookup-submit]');
      if (submitButton) {
        submitButton.disabled = true;
        submitButton.innerHTML = `<span class="sahelny-spinner"></span> Searching...`;
      }
      try {
        const data = await api.bankLookup(cin);
        wizard.client = data.client;
        wizard.operation = null;
        wizard.success = null;
        wizard.verification = null;
        wizard.ocr = {};
        wizard.files = { salary_slip: null, loan_contract: null };
        renderWorkspace();
        toast('Client found. Choose a banking operation.', 'success');
      } catch (lookupError) {
        if (errorEl) {
          errorEl.textContent = lookupError.message;
          errorEl.classList.remove('hidden');
        }
        toast(lookupError.message, 'error');
      } finally {
        if (submitButton) {
          submitButton.disabled = false;
          submitButton.innerHTML = `${icon('search', 'h-4 w-4')} Search`;
        }
      }
      return;
    }

    if (form.dataset.form === 'transaction') {
      event.preventDefault();
      await submitTransaction(form, form.dataset.type);
      return;
    }

    if (form.dataset.form === 'loan') {
      event.preventDefault();
      await submitLoan(form);
    }
  });

  renderLookup();
}
