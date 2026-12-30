import { api } from '../api.js';
import {
  INSURANCE_DOCUMENT_SLOTS,
  evaluateInsurancePreVerification,
} from '/shared/ocr/insurance-rules.js';
import {
  BENEFICIARY_LABELS,
  BENEFICIARY_TYPES,
  BONUS_CLASSES,
  COVERAGE_LABELS as COVERAGE_FORMULA_LABELS,
  COVERAGE_FORMULAS,
  HEALTH_REGIMES,
  HEALTH_REGIME_LABELS,
  INSURANCE_TYPE_LABELS,
  INSURANCE_TYPES,
  RISK_SECTORS,
  RISK_SECTOR_LABELS,
  validateCin,
  validateInsuranceData,
} from '/shared/validators.js';
import {
  escapeHTML,
  formatDate,
  formatDateTime,
  formatTND,
  insuranceTypeLabel,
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

const COVERAGE_OPTIONS = COVERAGE_FORMULAS.map((value) => ({ value, label: COVERAGE_FORMULA_LABELS[value] }));
const REGIME_OPTIONS = HEALTH_REGIMES.map((value) => ({ value, label: HEALTH_REGIME_LABELS[value] }));
const BENEFICIARY_OPTIONS = BENEFICIARY_TYPES.map((value) => ({ value, label: BENEFICIARY_LABELS[value] }));
const SECTOR_OPTIONS = RISK_SECTORS.map((value) => ({ value, label: RISK_SECTOR_LABELS[value] }));

const TYPE_META = {
  motor: { title: 'Motor', french: 'Assurance Automobile', icon: 'car', tone: 'sky' },
  health: { title: 'Health', french: 'Assurance Maladie / Groupe', icon: 'heart', tone: 'rose' },
  work: { title: 'Work', french: 'Accident du Travail / RC Pro', icon: 'hardhat', tone: 'amber' },
};

const TYPE_ICONS = {
  motor: 'car',
  health: 'heart',
  work: 'hardhat',
};

const TYPE_TONES = {
  motor: 'bg-sky-50 text-sky-600',
  health: 'bg-rose-50 text-rose-500',
  work: 'bg-amber-50 text-amber-600',
};

function mountShell(root, { active, title, subtitle, content }) {
  root.innerHTML = renderShell({
    user: state.user,
    active,
    title,
    subtitle,
    content: `<div id="insurance-page">${content}</div>`,
  });
  return root.querySelector('#insurance-page');
}

function optionsMarkup(options, selected) {
  return options
    .map((option) => `<option value="${escapeHTML(option.value)}" ${selected === option.value ? 'selected' : ''}>${escapeHTML(option.label)}</option>`)
    .join('');
}

function insuranceTypeCards(selected) {
  return `
    <div class="grid gap-2.5 sm:grid-cols-3">
      ${INSURANCE_TYPES.map((type) => {
        const meta = TYPE_META[type];
        const active = selected === type;
        const tones = {
          sky: 'bg-sky-50 text-sky-700',
          rose: 'bg-rose-50 text-rose-600',
          amber: 'bg-amber-50 text-amber-700',
        };
        return `
          <button type="button" class="group flex items-start gap-3 rounded-2xl border p-3.5 text-left transition ${active ? 'border-brand-300 bg-brand-50/50 ring-2 ring-brand-100' : 'border-slate-200 bg-white hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-sm'}" data-insurance-type="${type}" aria-pressed="${active}">
            <span class="grid h-10 w-10 shrink-0 place-items-center rounded-xl ${tones[meta.tone]}">${icon(meta.icon, 'h-5 w-5')}</span>
            <span class="min-w-0">
              <span class="block text-xs font-extrabold text-navy-950">${escapeHTML(meta.title)}</span>
              <span class="mt-0.5 block text-[0.62rem] font-medium text-slate-400">${escapeHTML(meta.french)}</span>
              <span class="mt-1.5 block text-[0.62rem] leading-4 text-slate-500">${type === 'motor' ? 'Vehicle, carte grise and Bonus-Malus.' : type === 'health' ? 'CNAM cover, dependents and APCI.' : 'Employer, CNSS and risk sector.'}</span>
            </span>
          </button>`;
      }).join('')}
    </div>
  `;
}

function policyBanner(policyStatus) {
  const stateName = policyStatus?.state ?? 'none';
  const tone = {
    active: 'border-emerald-200 bg-emerald-50',
    expired: 'border-rose-200 bg-rose-50',
    none: 'border-slate-200 bg-slate-50',
  }[stateName];
  const iconColor = {
    active: 'bg-emerald-100 text-emerald-700',
    expired: 'bg-rose-100 text-rose-600',
    none: 'bg-slate-200 text-slate-500',
  }[stateName];
  const iconName = stateName === 'active' ? 'badge-check' : stateName === 'expired' ? 'alert-triangle' : 'info';
  const policy = policyStatus?.activePolicy ?? policyStatus?.latestPolicy;
  const label = policyStatus?.label ?? 'NO EXISTING POLICY';
  return `
    <div class="rounded-2xl border ${tone} p-3.5">
      <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div class="flex items-start gap-3">
          <div class="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white ${iconColor}">${icon(iconName, 'h-4 w-4')}</div>
          <div>
            <p class="text-[0.62rem] font-extrabold uppercase tracking-[0.14em] text-slate-400">Existing insurance status</p>
            <p class="mt-1 text-xs font-extrabold text-navy-950">${escapeHTML(label)}</p>
            ${policy ? `<p class="mt-1 text-[0.65rem] text-slate-500">${escapeHTML(insuranceTypeLabel(policy.insuranceType))} · ${escapeHTML(policy.policyNumber)} · ${escapeHTML(formatDate(policy.validUntil))}</p>` : '<p class="mt-1 text-[0.65rem] text-slate-500">The client has no policy with Sahelny yet.</p>'}
          </div>
        </div>
        <span class="badge w-fit border-white/60 bg-white/80 ${stateName === 'active' ? 'text-emerald-700' : stateName === 'expired' ? 'text-rose-600' : 'text-slate-500'}">${escapeHTML(stateName === 'active' ? 'Active' : stateName === 'expired' ? 'Expired' : 'No policy')}</span>
      </div>
    </div>
  `;
}

function clientProfileMarkup(result) {
  const client = result.client;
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
        <button type="button" class="btn btn-secondary btn-sm self-start sm:self-center" data-action="change-client">Change client</button>
      </div>
      <div class="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4 sm:p-5">
        <div><label class="field-label">First name</label><input class="input" value="${escapeHTML(client.firstName)}" disabled /></div>
        <div><label class="field-label">Last name</label><input class="input" value="${escapeHTML(client.lastName)}" disabled /></div>
        <div><label class="field-label">CIN</label><input class="input mono" value="${escapeHTML(client.cin)}" disabled /></div>
        <div><label class="field-label">Phone</label><input class="input" value="${escapeHTML(client.phone)}" disabled /></div>
      </div>
      <div class="px-4 pb-4 sm:px-5 sm:pb-5">
        ${policyBanner(result.policyStatus)}
      </div>
    </section>
  `;
}

function defaultDraft(type, client) {
  const profile = client.profileData ?? {};
  if (type === 'motor') {
    return {
      plate: '',
      vin: '',
      fiscalCv: '',
      brand: '',
      model: '',
      bonusClass: 4,
      coverageFormula: 'rc',
      ...(profile.vehicle ?? {}),
    };
  }
  if (type === 'health') {
    return {
      cnamId: '',
      regime: 'complementaire_cnam',
      beneficiaryType: 'individual',
      dependents: 0,
      apci: false,
      ...(profile.health ?? {}),
    };
  }
  return {
    employer: '',
    fiscalId: '',
    jobTitle: '',
    sector: 'office_admin',
    annualSalary: '',
    contractStartDate: '',
    ...(profile.work ?? {}),
  };
}

function insuranceFormFields(type, draft) {
  if (type === 'motor') {
    return `
      <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div>
          <label class="field-label" for="motor-plate">Matricule / License plate</label>
          <input id="motor-plate" class="input mono uppercase" value="${escapeHTML(draft.plate ?? '')}" placeholder="198 TUN 4521" data-ins-field="plate" />
          <p class="field-error hidden" data-ins-error="plate"></p>
        </div>
        <div>
          <label class="field-label" for="motor-vin">Chassis / VIN</label>
          <input id="motor-vin" class="input mono uppercase" value="${escapeHTML(draft.vin ?? '')}" placeholder="1HGCM82633A004352" data-ins-field="vin" />
          <p class="field-error hidden" data-ins-error="vin"></p>
        </div>
        <div>
          <label class="field-label" for="motor-cv">Fiscal horsepower (CV)</label>
          <input id="motor-cv" class="input mono" type="number" min="1" max="20" value="${escapeHTML(String(draft.fiscalCv ?? ''))}" data-ins-field="fiscalCv" />
          <p class="field-error hidden" data-ins-error="fiscalCv"></p>
        </div>
        <div>
          <label class="field-label" for="motor-brand">Vehicle brand</label>
          <input id="motor-brand" class="input" value="${escapeHTML(draft.brand ?? '')}" placeholder="Peugeot" data-ins-field="brand" />
          <p class="field-error hidden" data-ins-error="brand"></p>
        </div>
        <div>
          <label class="field-label" for="motor-model">Vehicle model</label>
          <input id="motor-model" class="input" value="${escapeHTML(draft.model ?? '')}" placeholder="208" data-ins-field="model" />
          <p class="field-error hidden" data-ins-error="model"></p>
        </div>
        <div>
          <label class="field-label" for="motor-bonus">Bonus-Malus class</label>
          <select id="motor-bonus" class="select" data-ins-field="bonusClass">${BONUS_CLASSES.map((value) => `<option value="${value}" ${Number(draft.bonusClass) === value ? 'selected' : ''}>Class ${value}</option>`).join('')}</select>
          <p class="field-error hidden" data-ins-error="bonusClass"></p>
        </div>
        <div class="sm:col-span-2 lg:col-span-3">
          <label class="field-label" for="motor-coverage">Coverage formula</label>
          <select id="motor-coverage" class="select" data-ins-field="coverageFormula">${optionsMarkup(COVERAGE_OPTIONS, draft.coverageFormula)}</select>
          <p class="field-error hidden" data-ins-error="coverageFormula"></p>
        </div>
      </div>
    `;
  }
  if (type === 'health') {
    return `
      <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div>
          <label class="field-label" for="health-cnam">CNAM identifier / Matricule social</label>
          <input id="health-cnam" class="input mono" value="${escapeHTML(draft.cnamId ?? '')}" placeholder="98765432" inputmode="numeric" data-ins-field="cnamId" />
          <p class="field-error hidden" data-ins-error="cnamId"></p>
        </div>
        <div>
          <label class="field-label" for="health-regime">Coverage regime</label>
          <select id="health-regime" class="select" data-ins-field="regime">${optionsMarkup(REGIME_OPTIONS, draft.regime)}</select>
          <p class="field-error hidden" data-ins-error="regime"></p>
        </div>
        <div>
          <label class="field-label" for="health-beneficiary">Beneficiary type</label>
          <select id="health-beneficiary" class="select" data-ins-field="beneficiaryType">${optionsMarkup(BENEFICIARY_OPTIONS, draft.beneficiaryType)}</select>
          <p class="field-error hidden" data-ins-error="beneficiaryType"></p>
        </div>
        <div>
          <label class="field-label" for="health-dependents">Number of dependents</label>
          <input id="health-dependents" class="input mono" type="number" min="0" max="10" value="${escapeHTML(String(draft.dependents ?? 0))}" data-ins-field="dependents" />
          <p class="field-error hidden" data-ins-error="dependents"></p>
        </div>
        <div class="sm:col-span-2 lg:col-span-2">
          <label class="field-label">Declared chronic conditions (APCI)</label>
          <label class="flex cursor-pointer items-center gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5">
            <input type="checkbox" class="sr-only" data-ins-field="apci" ${draft.apci ? 'checked' : ''} />
            <span class="toggle"></span>
            <span>
              <span class="block text-xs font-bold text-slate-700">${draft.apci ? 'Yes — declares a chronic condition' : 'No chronic condition declared'}</span>
              <span class="mt-0.5 block text-[0.62rem] text-slate-400">The underwriter will review APCI declarations.</span>
            </span>
          </label>
        </div>
      </div>
    `;
  }
  return `
    <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <div class="sm:col-span-2">
        <label class="field-label" for="work-employer">Employer / Company name</label>
        <input id="work-employer" class="input" value="${escapeHTML(draft.employer ?? '')}" placeholder="Sahelny Demo SARL or Travailleur Indépendant" data-ins-field="employer" />
        <p class="field-error hidden" data-ins-error="employer"></p>
      </div>
      <div>
        <label class="field-label" for="work-fiscal">Matricule Fiscal / CNSS employer ID</label>
        <input id="work-fiscal" class="input mono uppercase" value="${escapeHTML(draft.fiscalId ?? '')}" placeholder="1234567A" data-ins-field="fiscalId" />
        <p class="field-error hidden" data-ins-error="fiscalId"></p>
      </div>
      <div>
        <label class="field-label" for="work-job">Job title</label>
        <input id="work-job" class="input" value="${escapeHTML(draft.jobTitle ?? '')}" placeholder="Développeur Full-Stack" data-ins-field="jobTitle" />
        <p class="field-error hidden" data-ins-error="jobTitle"></p>
      </div>
      <div>
        <label class="field-label" for="work-sector">Risk sector / Secteur d’activité</label>
        <select id="work-sector" class="select" data-ins-field="sector">${optionsMarkup(SECTOR_OPTIONS, draft.sector)}</select>
        <p class="field-error hidden" data-ins-error="sector"></p>
      </div>
      <div>
        <label class="field-label" for="work-salary">Declared annual gross salary (TND)</label>
        <div class="input-suffix">
          <input id="work-salary" class="input mono" value="${escapeHTML(String(draft.annualSalary ?? ''))}" placeholder="42 000.000" inputmode="decimal" data-ins-field="annualSalary" />
          <span>TND</span>
        </div>
        <p class="field-error hidden" data-ins-error="annualSalary"></p>
      </div>
      <div>
        <label class="field-label" for="work-start">Contract start date</label>
        <input id="work-start" class="input" type="date" value="${escapeHTML(draft.contractStartDate ?? '')}" data-ins-field="contractStartDate" />
        <p class="field-error hidden" data-ins-error="contractStartDate"></p>
      </div>
    </div>
  `;
}

function documentMetasFor(client, insuranceType) {
  const demo = client.cin === '12345678';
  return (INSURANCE_DOCUMENT_SLOTS[insuranceType] ?? []).map((slot) => ({
    slot: slot.slot,
    title: slot.label,
    hint: slot.hint,
    required: slot.required,
    sampleUrl: demo ? `/samples/${slot.sampleFile}` : null,
    sampleName: slot.sampleFile,
  }));
}

function existingTypeWarning(clientResult, insuranceType) {
  const today = new Date().toISOString().slice(0, 10);
  const existing = (clientResult.policies ?? []).find(
    (policy) => policy.insuranceType === insuranceType && policy.status === 'active' && policy.validUntil >= today,
  );
  if (!existing) return '';
  return `
    <div class="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5">
      <span class="mt-0.5 text-amber-600">${icon('alert-triangle', 'h-4 w-4')}</span>
      <p class="text-[0.68rem] leading-5 text-amber-800">The client already has an active ${escapeHTML(insuranceTypeLabel(insuranceType))} policy (${escapeHTML(existing.policyNumber)}) valid until ${escapeHTML(existing.validUntil)}. The pipeline will send this demand to manual review.</p>
    </div>
  `;
}

function insuranceFormMarkup(wizard) {
  const draft = wizard.drafts[wizard.insuranceType];
  const metas = wizard.docMetas;
  return `
    <form data-form="insurance" id="insurance-form" class="space-y-4" novalidate>
      ${existingTypeWarning(wizard.clientResult, wizard.insuranceType)}
      <div>
        <p class="mb-2 text-[0.78rem] font-extrabold text-navy-950">${escapeHTML(TYPE_META[wizard.insuranceType].title)} insurance details</p>
        ${insuranceFormFields(wizard.insuranceType, draft)}
      </div>

      <div>
        <div class="mb-2 flex items-end justify-between gap-2">
          <div>
            <p class="text-[0.78rem] font-extrabold text-navy-950">Required documents</p>
            <p class="mt-0.5 text-[0.66rem] text-slate-400">OCR checks the client identity, document type, and key fields.</p>
          </div>
          ${wizard.clientResult.client.cin === '12345678' ? `<span class="hidden rounded-full bg-emerald-50 px-2 py-1 text-[0.6rem] font-bold text-emerald-700 sm:inline-flex">Demo PDFs enabled</span>` : ''}
        </div>
        <div class="grid gap-2.5 md:grid-cols-2">
          ${metas.map((meta) => uploadSlotMarkup(meta, wizard.files[meta.slot])).join('')}
        </div>
      </div>

      <div class="rounded-2xl border border-slate-200 bg-white p-3.5">
        <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div class="flex items-start gap-2.5">
            <div class="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-sky-50 text-sky-600">${icon('document-check', 'h-4 w-4')}</div>
            <div>
              <p class="text-xs font-extrabold text-navy-950">Document verification</p>
              <p class="mt-0.5 text-[0.66rem] leading-4 text-slate-500">The document checks run before the demand is sent to underwriting.</p>
            </div>
          </div>
          <button type="button" class="btn btn-secondary btn-sm shrink-0" data-action="verify-insurance">${icon('document-check', 'h-3.5 w-3.5')} Verify documents</button>
        </div>
        <div class="mt-3 hidden" data-ocr-progress>
          <div class="flex items-center justify-between gap-2 text-[0.63rem] font-semibold text-slate-500"><span data-ocr-status>Preparing OCR...</span><span data-ocr-percent>0%</span></div>
          <div class="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100"><div class="h-full rounded-full bg-brand-500 transition-all duration-300" style="width: 0%" data-ocr-bar></div></div>
        </div>
      </div>

      <div id="insurance-verification">${wizard.verification ? renderVerificationReport(wizard.verification, { showText: true }) : emptyState({ iconName: 'document-check', title: 'Verification not run yet', description: 'Complete the fields and upload the required documents, then run the pre-verification.' })}</div>

      <div class="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
        <p class="mr-auto max-w-sm text-[0.62rem] leading-4 text-slate-400">The insurance demand is only sent when all required document checks pass.</p>
        <button type="submit" class="btn btn-dark" data-submit-insurance ${wizard.verification?.passed ? '' : 'disabled'}>
          ${icon('shield', 'h-4 w-4')}
          Submit insurance demand
        </button>
      </div>
    </form>
  `;
}

function insuranceStepper(wizard) {
  const step1 = wizard.clientResult ? 'done' : 'active';
  const step2 = wizard.insuranceType ? (wizard.verification?.passed ? 'done' : 'active') : wizard.clientResult ? 'active' : '';
  const step3 = wizard.success ? 'done' : wizard.verification?.passed ? 'done' : wizard.insuranceType ? 'active' : '';
  const items = [
    { label: 'Client & policy', state: step1 },
    { label: 'Insurance type', state: step2 },
    { label: 'Verify & issue', state: step3 },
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
          <p class="mt-0.5 text-xs text-slate-500">Search by CIN to see the client profile and existing policy status.</p>
        </div>
      </div>
      <form data-form="lookup" class="mt-5 flex flex-col gap-2 sm:flex-row" novalidate>
        <div class="input-with-icon flex-1">
          ${icon('id-card', 'h-4 w-4')}
          <input class="input font-medium tracking-[0.12em]" name="cin" inputmode="numeric" maxlength="8" autocomplete="off" placeholder="12345678" aria-label="Client CIN" data-cin-input />
        </div>
        <button type="submit" class="btn btn-primary sm:w-32" data-lookup-submit>${icon('search', 'h-4 w-4')} Search</button>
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

function insuranceDataSummary(type, data, { compact = false } = {}) {
  if (!data) return '';
  let rows;
  if (type === 'motor') {
    rows = [
      ['Plate', data.plate],
      ['Chassis / VIN', data.vin],
      ['Fiscal horsepower', data.fiscalCv ? `${data.fiscalCv} CV` : '—'],
      ['Brand / model', [data.brand, data.model].filter(Boolean).join(' ') || '—'],
      ['Bonus-Malus', `Class ${data.bonusClass ?? '—'}`],
      ['Coverage', COVERAGE_FORMULA_LABELS[data.coverageFormula] ?? data.coverageFormula ?? '—'],
    ];
  } else if (type === 'health') {
    rows = [
      ['CNAM identifier', data.cnamId],
      ['Regime', HEALTH_REGIME_LABELS[data.regime] ?? data.regime],
      ['Beneficiary type', BENEFICIARY_LABELS[data.beneficiaryType] ?? data.beneficiaryType],
      ['Dependents', data.dependents],
      ['APCI', data.apci ? 'Yes' : 'No'],
    ];
  } else {
    rows = [
      ['Employer', data.employer],
      ['Matricule Fiscal / CNSS', data.fiscalId],
      ['Job title', data.jobTitle],
      ['Risk sector', RISK_SECTOR_LABELS[data.sector] ?? data.sector],
      ['Annual gross salary', data.annualSalary ? formatTND(data.annualSalary) : '—'],
      ['Contract start', data.contractStartDate],
    ];
  }
  return `<div class="grid gap-2 ${compact ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-3'}">${rows
    .map(([label, value]) => `<div class="rounded-xl border border-slate-200 bg-white px-3 py-2.5"><p class="text-[0.58rem] font-extrabold uppercase tracking-wider text-slate-400">${escapeHTML(label)}</p><p class="mt-0.5 text-xs font-extrabold text-navy-950 mono">${escapeHTML(String(value ?? '—'))}</p></div>`)
    .join('')}</div>`;
}

function successMarkup(result) {
  const request = result.request;
  return `
    <div class="mx-auto max-w-4xl">
      <div class="rounded-xl border border-slate-200 bg-white">
        <div class="flex flex-col gap-4 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div class="flex items-start gap-3">
            <div class="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-emerald-50 text-emerald-700">${icon('check', 'h-5 w-5')}</div>
            <div>
              <p class="text-xs font-semibold text-slate-500">Insurance demand submitted for underwriting</p>
              <h2 class="mt-0.5 text-lg font-bold text-slate-900">${escapeHTML(request.reference)}</h2>
              <p class="mt-0.5 text-xs text-slate-500">${escapeHTML(request.client?.firstName || '')} ${escapeHTML(request.client?.lastName || '')} · ${escapeHTML(insuranceTypeLabel(request.insuranceType))} insurance</p>
            </div>
          </div>
          <span data-submission-status>${statusBadge(request.status)}</span>
        </div>
        <div class="space-y-4 p-4 sm:p-5">
          <div data-submission-eval>${request.ragEvaluation ? renderRagEvaluation(request.ragEvaluation, { compact: true, showEvidence: true }) : renderRagPending(request.status)}</div>
          <div data-submission-decisions>${renderSupervisorDecisions(request.supervisorDecisions || [])}</div>
          <div>
            <p class="mb-2 text-[0.65rem] font-bold uppercase tracking-wider text-slate-400">Submitted data</p>
            ${insuranceDataSummary(request.insuranceType, request.data, { compact: true })}
          </div>
          <div>
            <p class="mb-2 text-[0.65rem] font-bold uppercase tracking-wider text-slate-400">Workflow timeline</p>
            <div data-submission-timeline>${renderPipelineTimeline(request.events)}</div>
          </div>
          <details class="rounded-lg border border-slate-200 bg-slate-50/60 p-3">
            <summary class="cursor-pointer text-xs font-semibold text-slate-700">Document verification</summary>
            <div class="mt-3">${renderVerificationReport(request.verification, { showText: false })}</div>
          </details>
        </div>
        <div class="flex flex-wrap justify-end gap-2 border-t border-slate-100 px-4 py-3 sm:px-5">
          <button type="button" class="btn btn-secondary" data-action="view-success-request">${icon('file', 'h-4 w-4')} View request</button>
          <button type="button" class="btn btn-secondary" data-action="restart-demand">${icon('plus', 'h-4 w-4')} New demand</button>
          <a href="#/insurance" class="btn btn-primary">${icon('home', 'h-4 w-4')} Overview</a>
        </div>
      </div>
    </div>
  `;
}

function pollInsuranceUnderwriting(root, requestId) {
  let attempts = 0;
  const tick = async () => {
    if (!document.body.contains(root)) return;
    attempts += 1;
    try {
      const { request } = await api.insuranceRequest(requestId);
      const statusEl = root.querySelector('[data-submission-status]');
      const evalEl = root.querySelector('[data-submission-eval]');
      const decisionsEl = root.querySelector('[data-submission-decisions]');
      const timelineEl = root.querySelector('[data-submission-timeline]');
      if (statusEl) statusEl.innerHTML = statusBadge(request.status);
      if (evalEl) {
        evalEl.innerHTML = request.ragEvaluation
          ? renderRagEvaluation(request.ragEvaluation, { compact: true, showEvidence: true })
          : renderRagPending(request.status);
      }
      if (decisionsEl) decisionsEl.innerHTML = renderSupervisorDecisions(request.supervisorDecisions || []);
      if (timelineEl) timelineEl.innerHTML = renderPipelineTimeline(request.events);
      if (['pending_supervisor', 'policy_issued', 'rejected'].includes(request.status)) {
        if (request.status === 'pending_supervisor') {
          toast('Underwriting evaluation complete. The file is now in the supervisor queue.', 'info', 5000);
        }
        if (request.status === 'policy_issued') {
          toast('Supervisor approved the demand. Policy issued.', 'success', 5000);
        }
        return;
      }
    } catch {
      // Keep polling on transient errors.
    }
    if (attempts < 80) setTimeout(tick, 3000);
  };
  setTimeout(tick, 1200);
}

async function openInsuranceDetailModal(id, existingRequest = null) {
  const modal = openModal({
    title: 'Insurance request',
    subtitle: 'Data, verification, documents and pipeline timeline.',
    content: renderLoadingCard('Loading insurance request...'),
    footer: `<button type="button" class="btn btn-secondary" data-modal-close>Close</button>`,
  });
  modal.wrapper.querySelectorAll('[data-modal-close]').forEach((button) => button.addEventListener('click', modal.close));

  try {
    const { request } = existingRequest ? { request: existingRequest } : await api.insuranceRequest(id);
    if (!modal.wrapper.isConnected) return;
    modal.body.innerHTML = `
      <div class="space-y-4 p-4 sm:p-5">
        <div class="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div class="flex flex-wrap items-center gap-2"><span class="text-[0.64rem] font-extrabold uppercase tracking-[0.13em] text-slate-400">${escapeHTML(request.reference)}</span>${statusBadge(request.status)}</div>
            <p class="mt-1.5 text-base font-extrabold text-navy-950">${escapeHTML(request.client?.firstName || '')} ${escapeHTML(request.client?.lastName || '')}</p>
            <p class="mt-0.5 text-[0.68rem] text-slate-400">CIN ${escapeHTML(request.client?.cin || '—')} · ${escapeHTML(formatDateTime(request.createdAt))}</p>
          </div>
          <div class="text-left sm:text-right"><p class="text-[0.6rem] font-extrabold uppercase tracking-wider text-slate-400">Insurance type</p><p class="mt-1 text-sm font-extrabold text-navy-950">${escapeHTML(insuranceTypeLabel(request.insuranceType))}</p></div>
        </div>
        <div><p class="mb-2 text-[0.72rem] font-extrabold uppercase tracking-[0.12em] text-slate-500">Demand data</p>${insuranceDataSummary(request.insuranceType, request.data)}</div>
        ${request.issuedPolicy ? `<div class="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-3"><p class="text-[0.6rem] font-bold uppercase tracking-wider text-emerald-700">Issued policy</p><p class="mt-1 text-sm font-semibold text-emerald-900">${escapeHTML(request.issuedPolicy.policyNumber)} · valid until ${escapeHTML(request.issuedPolicy.validUntil)}</p></div>` : ''}
        ${request.ragEvaluation ? renderRagEvaluation(request.ragEvaluation, { compact: true, showEvidence: true }) : renderRagPending(request.status)}
        ${renderSupervisorDecisions(request.supervisorDecisions || [])}
        <div><p class="mb-2 text-[0.72rem] font-extrabold uppercase tracking-[0.12em] text-slate-500">Workflow timeline</p>${renderPipelineTimeline(request.events, { compact: true })}</div>
        <div><p class="mb-2 text-[0.72rem] font-extrabold uppercase tracking-[0.12em] text-slate-500">Document verification</p>${renderVerificationReport(request.verification, { showText: true })}</div>
        ${
          request.documents?.length
            ? `<div><p class="mb-2 text-[0.72rem] font-extrabold uppercase tracking-[0.12em] text-slate-500">Stored documents</p><div class="grid gap-2 sm:grid-cols-2">${request.documents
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

export async function renderInsuranceDashboard(root) {
  const page = mountShell(root, {
    active: 'dashboard',
    title: 'Insurance counter',
    subtitle: 'Overview',
    content: renderLoadingCard('Loading insurance overview...'),
  });

  try {
    const data = await api.insuranceSummary();
    if (!page.isConnected) return;

    page.innerHTML = `
      ${renderPageHeading({
        eyebrow: 'Insurance agent workspace',
        title: 'Insurance counter overview',
        subtitle: 'Policy status and recent demands.',
        actions: `<a href="#/insurance/new" class="btn btn-primary">${icon('plus', 'h-4 w-4')} New Insurance Demand <span class="hidden sm:inline">/ Assurance</span></a>`,
      })}

      <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        ${renderStatCard({ label: 'Active policies', value: String(data.stats.activePolicies), hint: 'Currently valid cover', iconName: 'shield', tone: 'brand' })}
        ${renderStatCard({ label: 'Pending demands', value: String(data.stats.pendingRequests), hint: 'Submitted or under review', iconName: 'pipeline', tone: 'amber' })}
        ${renderStatCard({ label: 'New today', value: String(data.stats.newToday), hint: 'Insurance requests created today', iconName: 'plus', tone: 'sky' })}
        ${renderStatCard({ label: 'Clients in registry', value: String(data.stats.totalClients), hint: 'Searchable by 8-digit CIN', iconName: 'users', tone: 'navy' })}
      </div>

      <div class="mt-4">
        <section class="card overflow-hidden">
          <div class="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3.5 sm:px-5">
            <div><h2 class="text-sm font-extrabold text-navy-950">Recent insurance demands</h2><p class="mt-0.5 text-[0.65rem] text-slate-400">Motor, health and work files from the shared database.</p></div>
          </div>
          ${
            data.recentRequests.length
              ? `<div class="divide-y divide-slate-100 md:hidden">
                  ${data.recentRequests
                    .map(
                      (request) => `<button type="button" class="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-slate-50" data-request-id="${request.id}">
                        <span class="grid h-8 w-8 shrink-0 place-items-center rounded-lg ${TYPE_TONES[request.insuranceType] || 'bg-slate-100 text-slate-500'}">${icon(TYPE_ICONS[request.insuranceType] || 'shield', 'h-3.5 w-3.5')}</span>
                        <span class="min-w-0 flex-1">
                          <span class="flex flex-wrap items-center gap-1.5"><span class="truncate text-xs font-extrabold text-slate-700">${escapeHTML(request.clientName || '—')}</span>${statusBadge(request.status)}</span>
                          <span class="mt-0.5 block truncate text-[0.62rem] text-slate-400">${escapeHTML(insuranceTypeLabel(request.insuranceType))} · ${escapeHTML(request.reference)} · ${escapeHTML(formatDate(request.createdAt))}</span>
                        </span>
                        ${icon('chevron-right', 'h-4 w-4 shrink-0 text-slate-300')}
                      </button>`,
                    )
                    .join('')}
                </div>
                <div class="table-wrap hidden md:block"><table class="data-table"><thead><tr><th>Client</th><th>Type</th><th>Reference</th><th>Status</th><th>Created</th></tr></thead><tbody>
                  ${data.recentRequests
                    .map(
                      (request) => `<tr class="cursor-pointer" data-request-id="${request.id}">
                        <td><p class="text-xs font-extrabold text-slate-700">${escapeHTML(request.clientName || '—')}</p><p class="text-[0.6rem] text-slate-400 mono">${escapeHTML(request.clientCin || '')}</p></td>
                        <td><span class="text-xs font-bold text-slate-600">${escapeHTML(insuranceTypeLabel(request.insuranceType))}</span></td>
                        <td class="text-xs font-semibold text-slate-500 mono">${escapeHTML(request.reference)}</td>
                        <td>${statusBadge(request.status)}</td>
                        <td><p class="text-[0.65rem] font-semibold text-slate-500">${escapeHTML(formatDateTime(request.createdAt))}</p><p class="text-[0.58rem] text-slate-400">${escapeHTML(request.agentName || '')}</p></td>
                      </tr>`,
                    )
                    .join('')}
                </tbody></table></div>`
              : `<div class="p-4">${emptyState({ iconName: 'shield', title: 'No insurance demands yet', description: 'Create the first insurance demand from the counter.' })}</div>`
          }
        </section>

      </div>
    `;

    page.querySelectorAll('[data-request-id]').forEach((row) => {
      row.addEventListener('click', () => openInsuranceDetailModal(row.dataset.requestId));
    });
    page.querySelector('[data-retry]')?.addEventListener('click', () => renderInsuranceDashboard(root));
  } catch (error) {
    if (!page.isConnected) return;
    page.innerHTML = renderErrorCard(error.message);
    page.querySelector('[data-retry]')?.addEventListener('click', () => renderInsuranceDashboard(root));
  }
}

export async function renderNewInsuranceDemand(root) {
  const page = mountShell(root, {
    active: 'new',
    title: 'Insurance counter',
    subtitle: 'New insurance demand',
    content: `
      ${renderPageHeading({
        eyebrow: 'Insurance agent workspace',
        title: 'New insurance demand / Nouvelle Demande Assurance',
        subtitle: 'Check the existing policy, complete the required fields, and verify the documents.',
        actions: `<a href="#/insurance" class="btn btn-secondary">${icon('arrow-left', 'h-4 w-4')} Back to overview</a>`,
      })}
      <div id="insurance-wizard" class="space-y-4">
        <div id="wizard-stepper"></div>
        <div id="wizard-body"></div>
      </div>
    `,
  });

  const wizardRoot = page.querySelector('#insurance-wizard');
  if (!wizardRoot) return;

  const wizard = {
    clientResult: null,
    insuranceType: null,
    drafts: {},
    files: {},
    ocr: {},
    verification: null,
    docMetas: [],
    busy: false,
    success: null,
  };

  const body = () => wizardRoot.querySelector('#wizard-body');
  const renderStepper = () => {
    const el = wizardRoot.querySelector('#wizard-stepper');
    if (el) el.innerHTML = insuranceStepper(wizard);
  };

  const resetFilesForType = (type) => {
    const slots = (INSURANCE_DOCUMENT_SLOTS[type] ?? []).map((slot) => slot.slot);
    for (const slot of slots) {
      if (!(slot in wizard.files)) wizard.files[slot] = null;
    }
  };

  const renderLookup = () => {
    wizard.clientResult = null;
    wizard.insuranceType = null;
    wizard.verification = null;
    wizard.ocr = {};
    wizard.files = {};
    wizard.success = null;
    wizard.drafts = {};
    renderStepper();
    body().innerHTML = lookupMarkup();
    const input = body().querySelector('[data-cin-input]');
    setTimeout(() => {
      input?.focus();
      const demo = sessionStorage.getItem('sahelny:demoCin');
      if (demo && input) {
        input.value = demo;
        sessionStorage.removeItem('sahelny:demoCin');
      }
    }, 50);
  };

  const readDraft = () => {
    const type = wizard.insuranceType;
    if (!type) return null;
    const form = body()?.querySelector('#insurance-form');
    if (!form) return wizard.drafts[type];
    const draft = { ...wizard.drafts[type] };
    form.querySelectorAll('[data-ins-field]').forEach((field) => {
      const key = field.dataset.insField;
      if (field.type === 'checkbox') draft[key] = field.checked;
      else draft[key] = field.value;
    });
    wizard.drafts[type] = draft;
    return draft;
  };

  const invalidateVerification = (message = 'The insurance details changed. Run the pre-verification again.') => {
    wizard.verification = null;
    wizard.ocr = {};
    const panel = body()?.querySelector('#insurance-verification');
    if (panel) panel.innerHTML = emptyState({ iconName: 'document-check', title: 'Re-run verification', description: message });
    const submit = body()?.querySelector('[data-submit-insurance]');
    if (submit) submit.disabled = true;
    renderStepper();
  };

  const showFormErrors = (form, errors) => {
    form.querySelectorAll('[data-ins-error]').forEach((el) => {
      el.textContent = '';
      el.classList.add('hidden');
    });
    form.querySelectorAll('[data-ins-field]').forEach((field) => field.removeAttribute('aria-invalid'));
    for (const [key, message] of Object.entries(errors)) {
      const errorEl = form.querySelector(`[data-ins-error="${key}"]`);
      if (errorEl) {
        errorEl.textContent = message;
        errorEl.classList.remove('hidden');
      }
      form.querySelector(`[data-ins-field="${key}"]`)?.setAttribute('aria-invalid', 'true');
    }
    form.querySelector('[aria-invalid="true"]')?.focus();
  };

  const renderWorkspace = () => {
    renderStepper();
    body().innerHTML = `
      <div class="space-y-4">
        ${clientProfileMarkup(wizard.clientResult)}
        <section class="card p-4 sm:p-5">
          <div class="mb-3">
            <h2 class="text-sm font-extrabold text-navy-950">Choose the insurance type</h2>
            <p class="mt-0.5 text-[0.66rem] text-slate-400">Only one type per demand. Fields and required documents update automatically.</p>
          </div>
          ${insuranceTypeCards(wizard.insuranceType)}
          <div class="mt-4 border-t border-slate-100 pt-4" id="insurance-form-wrap"></div>
        </section>
      </div>
    `;
    renderForm();
  };

  const renderForm = () => {
    const wrap = body()?.querySelector('#insurance-form-wrap');
    if (!wrap) return;
    if (!wizard.insuranceType) {
      wrap.innerHTML = emptyState({ iconName: 'shield', title: 'Select an insurance type to continue', description: 'Motor, health, or work insurance. The client profile stays read-only.' });
      return;
    }
    resetFilesForType(wizard.insuranceType);
    wizard.docMetas = documentMetasFor(wizard.clientResult.client, wizard.insuranceType);
    if (!wizard.drafts[wizard.insuranceType]) {
      wizard.drafts[wizard.insuranceType] = defaultDraft(wizard.insuranceType, wizard.clientResult.client);
    }
    wrap.innerHTML = insuranceFormMarkup(wizard);
    bindUploadSlots(wrap, {
      files: wizard.files,
      slotMetas: wizard.docMetas,
      onChange() {
        invalidateVerification('The insurance documents changed. Run the pre-verification again.');
      },
    });
    const apci = wrap.querySelector('[data-ins-field="apci"]');
    const toggleLabel = apci?.closest('label')?.querySelector('.block');
    if (apci && toggleLabel) {
      apci.addEventListener('change', () => {
        toggleLabel.textContent = apci.checked ? 'Yes — declares a chronic condition' : 'No chronic condition declared';
        invalidateVerification();
      });
    }
  };

  const runVerification = async () => {
    if (wizard.busy) return;
    const form = body()?.querySelector('#insurance-form');
    if (!form) return;
    const draft = readDraft();
    const validation = validateInsuranceData(wizard.insuranceType, draft);
    showFormErrors(form, validation.errors);
    if (!validation.valid) {
      toast('Please correct the insurance details first.', 'error');
      return;
    }

    const missing = wizard.docMetas.filter((meta) => meta.required && !wizard.files[meta.slot]);
    if (missing.length) {
      toast(`Upload the required document: ${missing[0].title}.`, 'error');
      return;
    }

    const entries = wizard.docMetas.map((meta) => [meta.slot, wizard.files[meta.slot]]).filter(([, file]) => file);
    wizard.busy = true;
    const verifyButton = form.querySelector('[data-action="verify-insurance"]');
    const submitButton = form.querySelector('[data-submit-insurance]');
    if (verifyButton) verifyButton.disabled = true;
    if (submitButton) submitButton.disabled = true;
    const progressWrap = form.querySelector('[data-ocr-progress]');
    const progressBar = form.querySelector('[data-ocr-bar]');
    const progressStatus = form.querySelector('[data-ocr-status]');
    const progressPercent = form.querySelector('[data-ocr-percent]');
    progressWrap?.classList.remove('hidden');
    const setProgress = (value, label) => {
      const percent = Math.max(0, Math.min(100, Math.round(value)));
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
            setProgress(base + ((Number(payload.progress) || 0) / entries.length) * 100, `${file.name} — ${payload.message}`);
          },
        });
        ocr[slot] = result;
        setProgress(((index + 1) / entries.length) * 100, `${file.name} extracted`);
      }
      wizard.ocr = ocr;
      const report = evaluateInsurancePreVerification({
        client: wizard.clientResult.client,
        insuranceType: wizard.insuranceType,
        data: validation.data,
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
      const panel = body()?.querySelector('#insurance-verification');
      if (panel) panel.innerHTML = renderVerificationReport(report, { showText: true });
      const nextSubmit = body()?.querySelector('[data-submit-insurance]');
      if (nextSubmit) nextSubmit.disabled = !report.passed;
      if (report.passed) toast('Insurance documents passed pre-verification.', 'success');
      else toast('Document checks need attention. Review the highlighted items.', 'warning', 5200);
      renderStepper();
    } catch (error) {
      console.error(error);
      toast(error.message || 'OCR verification failed.', 'error', 6000);
      const panel = body()?.querySelector('#insurance-verification');
      if (panel) {
        panel.innerHTML = renderErrorCard(error.message || 'OCR verification failed.');
        panel.querySelector('[data-retry]')?.addEventListener('click', runVerification);
      }
    } finally {
      wizard.busy = false;
      progressWrap?.classList.add('hidden');
      const nextVerify = body()?.querySelector('[data-action="verify-insurance"]');
      if (nextVerify) nextVerify.disabled = false;
      const nextSubmit = body()?.querySelector('[data-submit-insurance]');
      if (nextSubmit) nextSubmit.disabled = !wizard.verification?.passed;
    }
  };

  const submitInsurance = async (form) => {
    if (wizard.busy || !wizard.verification?.passed) {
      toast('Run and pass the document pre-verification first.', 'warning');
      return;
    }
    const draft = readDraft();
    const validation = validateInsuranceData(wizard.insuranceType, draft);
    showFormErrors(form, validation.errors);
    if (!validation.valid) return;

    wizard.busy = true;
    const submitButton = form.querySelector('[data-submit-insurance]');
    if (submitButton) {
      submitButton.disabled = true;
      submitButton.innerHTML = `<span class="sahelny-spinner"></span> Submitting...`;
    }
    try {
      const formData = new FormData();
      formData.append(
        'payload',
        JSON.stringify({
          clientId: wizard.clientResult.client.id,
          insuranceType: wizard.insuranceType,
          data: validation.data,
          documents: Object.entries(wizard.ocr).map(([slot, result]) => ({
            slot,
            text: result.text,
            confidence: result.confidence,
          })),
        }),
      );
      for (const meta of wizard.docMetas) {
        const file = wizard.files[meta.slot];
        if (file) formData.append(meta.slot, file);
      }
      const result = await api.insuranceCreateRequest(formData);
      wizard.success = result;
      renderStepper();
      body().innerHTML = successMarkup(result);
      pollInsuranceUnderwriting(wizardRoot, result.request.id);
      toast('Insurance demand submitted. Underwriting evaluation is running.', 'success');
    } catch (error) {
      console.error(error);
      if (error.code === 'VERIFICATION_FAILED' && error.meta?.report) {
        wizard.verification = error.meta.report;
        const panel = body()?.querySelector('#insurance-verification');
        if (panel) panel.innerHTML = renderVerificationReport(error.meta.report, { showText: true });
      }
      toast(error.message || 'Could not submit the insurance demand.', 'error', 6000);
    } finally {
      wizard.busy = false;
      if (body()?.querySelector('#insurance-form')) {
        const next = body().querySelector('[data-submit-insurance]');
        if (next) {
          next.disabled = !wizard.verification?.passed;
          next.innerHTML = `${icon('shield', 'h-4 w-4')} Submit insurance demand`;
        }
      }
    }
  };

  wizardRoot.addEventListener('click', async (event) => {
    const typeButton = event.target.closest('[data-insurance-type]');
    if (typeButton && wizard.clientResult) {
      const nextType = typeButton.dataset.insuranceType;
      if (wizard.insuranceType === nextType) return;
      readDraft();
      wizard.insuranceType = nextType;
      wizard.verification = null;
      wizard.ocr = {};
      renderWorkspace();
      return;
    }

    const demoCin = event.target.closest('[data-demo-cin]');
    if (demoCin) {
      const input = body()?.querySelector('[data-cin-input]');
      if (input) input.value = demoCin.dataset.demoCin;
      return;
    }

    if (event.target.closest('[data-action="change-client"]')) {
      renderLookup();
      return;
    }

    if (event.target.closest('[data-action="verify-insurance"]')) {
      await runVerification();
      return;
    }

    if (event.target.closest('[data-action="restart-demand"]')) {
      renderLookup();
      return;
    }

    if (event.target.closest('[data-action="view-success-request"]') && wizard.success) {
      openInsuranceDetailModal(wizard.success.request.id);
    }
  });

  wizardRoot.addEventListener('input', (event) => {
    if (event.target.matches('[data-cin-input]')) {
      event.target.value = event.target.value.replace(/\D/g, '').slice(0, 8);
      return;
    }
    if (event.target.matches('[data-ins-field]')) {
      readDraft();
      if (wizard.verification) invalidateVerification();
    }
  });

  wizardRoot.addEventListener('change', (event) => {
    if (event.target.matches('[data-ins-field]')) {
      readDraft();
      if (wizard.verification) invalidateVerification();
    }
  });

  wizardRoot.addEventListener('submit', async (event) => {
    const form = event.target;
    if (form.dataset.form === 'lookup') {
      event.preventDefault();
      const input = form.querySelector('[data-cin-input]');
      const errorEl = body()?.querySelector('[data-lookup-error]');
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
        const result = await api.insuranceLookup(cin);
        wizard.clientResult = result;
        wizard.insuranceType = null;
        wizard.drafts = {};
        wizard.files = {};
        wizard.verification = null;
        wizard.ocr = {};
        wizard.success = null;
        renderWorkspace();
        toast('Client found. Select the insurance type.', 'success');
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

    if (form.dataset.form === 'insurance') {
      event.preventDefault();
      await submitInsurance(form);
    }
  });

  renderLookup();
}
