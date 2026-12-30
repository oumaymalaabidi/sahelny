import {
  recommendationClasses,
  recommendationLabel,
} from '/shared/rag-scoring.js';
import { escapeHTML, formatDateTime } from './format.js';
import { icon } from './ui.js';

const VERDICT_META = {
  PASS: { label: 'Pass', classes: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  FAIL: { label: 'Fail', classes: 'bg-red-50 text-red-700 border-red-200' },
  NOT_APPLICABLE: { label: 'N/A', classes: 'bg-slate-100 text-slate-500 border-slate-200' },
  INSUFFICIENT_EVIDENCE: { label: 'Missing evidence', classes: 'bg-amber-50 text-amber-700 border-amber-200' },
};

const SEVERITY_META = {
  BLOCKER: { label: 'Critical', classes: 'bg-red-50 text-red-700 border-red-200' },
  MAJOR: { label: 'High', classes: 'bg-orange-50 text-orange-700 border-orange-200' },
  MINOR: { label: 'Low', classes: 'bg-yellow-50 text-yellow-800 border-yellow-200' },
};

function verdictBadge(verdict) {
  const meta = VERDICT_META[verdict] ?? VERDICT_META.INSUFFICIENT_EVIDENCE;
  return `<span class="badge ${meta.classes}">${escapeHTML(meta.label)}</span>`;
}

function severityBadge(severity) {
  const meta = SEVERITY_META[severity] ?? SEVERITY_META.MINOR;
  return `<span class="badge ${meta.classes}">${escapeHTML(meta.label)}</span>`;
}

function engineLabel(engine) {
  return String(engine || '').includes('ollama') ? 'Model-assisted' : 'Rules engine';
}

function countBlock(label, value, tone = 'slate') {
  const tones = {
    red: 'text-red-700',
    orange: 'text-orange-700',
    yellow: 'text-yellow-800',
    amber: 'text-amber-700',
    slate: 'text-slate-700',
    emerald: 'text-emerald-700',
  };
  return `<div class="rounded-lg border border-slate-200 bg-white px-3 py-2">
    <p class="text-[0.58rem] font-bold uppercase tracking-wider text-slate-400">${escapeHTML(label)}</p>
    <p class="mt-0.5 text-sm font-bold ${tones[tone] ?? tones.slate}">${escapeHTML(String(value ?? 0))}</p>
  </div>`;
}

export function renderRagEvaluation(evaluation, { compact = false, showEvidence = true } = {}) {
  if (!evaluation) {
    return `<div class="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-5 text-center text-xs text-slate-500">
      ${icon('clock', 'mx-auto mb-2 h-5 w-5 text-slate-400')}
      Underwriting evaluation has not completed yet.
    </div>`;
  }

  const results = Array.isArray(evaluation.results) ? evaluation.results : [];
  const ordered = [...results].sort((a, b) => {
    const rank = { BLOCKER: 3, MAJOR: 2, MINOR: 1 };
    const verdictRank = { FAIL: 3, INSUFFICIENT_EVIDENCE: 2, PASS: 1, NOT_APPLICABLE: 0 };
    return (
      (verdictRank[b.verdict] ?? 0) - (verdictRank[a.verdict] ?? 0) ||
      (rank[b.severity] ?? 0) - (rank[a.severity] ?? 0) ||
      String(a.rule_id).localeCompare(String(b.rule_id))
    );
  });
  const failed = ordered.filter((item) => item.verdict === 'FAIL').slice(0, 4);
  const gaps = ordered.filter((item) => item.verdict === 'INSUFFICIENT_EVIDENCE').slice(0, 4);
  const display = compact ? [...failed, ...gaps].slice(0, compact === true ? 6 : 10) : ordered;

  return `
    <section class="rounded-xl border border-slate-200 bg-white">
      <div class="flex flex-col gap-3 border-b border-slate-100 px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
        <div class="flex items-start gap-3">
          <div class="grid h-9 w-9 shrink-0 place-items-center rounded-lg ${evaluation.recommendation === 'APPROVE' ? 'bg-emerald-50 text-emerald-600' : evaluation.recommendation === 'REJECT' ? 'bg-rose-50 text-rose-600' : 'bg-amber-50 text-amber-600'}">
            ${icon(evaluation.recommendation === 'APPROVE' ? 'check-circle' : evaluation.recommendation === 'REJECT' ? 'x-circle' : 'alert-triangle', 'h-4 w-4')}
          </div>
          <div>
            <div class="flex flex-wrap items-center gap-2">
              <h3 class="text-sm font-bold text-slate-900">Underwriting evaluation</h3>
              <span class="badge ${recommendationClasses(evaluation.recommendation)}">${escapeHTML(recommendationLabel(evaluation.recommendation))}</span>
            </div>
            <p class="mt-1 max-w-3xl text-xs leading-5 text-slate-500">${escapeHTML(evaluation.summary || '')}</p>
            <p class="mt-1 text-[0.62rem] text-slate-400">${escapeHTML(formatDateTime(evaluation.createdAt))} · ${escapeHTML(engineLabel(evaluation.engine))} · ${results.length} rules</p>
          </div>
        </div>
        <div class="shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-right">
          <p class="text-[0.58rem] font-bold uppercase tracking-wider text-slate-400">Regulatory score</p>
          <p class="text-lg font-bold text-slate-900">${Number(evaluation.score ?? 0).toFixed(2)}</p>
        </div>
      </div>

      <div class="grid grid-cols-2 gap-2 border-b border-slate-100 bg-slate-50/60 p-3 sm:grid-cols-4">
        ${countBlock('Critical fails', evaluation.blockerCount, 'red')}
        ${countBlock('High fails', evaluation.majorCount, 'orange')}
        ${countBlock('Low fails', evaluation.minorCount, 'yellow')}
        ${countBlock('Missing evidence', evaluation.insufficientCount, 'amber')}
      </div>

      <div class="p-3 sm:p-4">
        <div class="flex items-center justify-between gap-2">
          <p class="text-[0.65rem] font-bold uppercase tracking-wider text-slate-400">${compact ? 'Key findings' : 'Rule-by-rule assessment'}</p>
          ${compact ? `<span class="text-[0.62rem] text-slate-400">${results.length} checks total</span>` : ''}
        </div>
        <div class="mt-2 overflow-x-auto">
          <table class="w-full min-w-[680px] border-collapse text-left text-xs">
            <thead>
              <tr class="border-b border-slate-200 text-[0.58rem] uppercase tracking-wider text-slate-400">
                <th class="py-2 pr-3 font-bold">Rule</th>
                <th class="px-2 py-2 font-bold">Severity</th>
                <th class="px-2 py-2 font-bold">Verdict</th>
                ${showEvidence ? '<th class="px-2 py-2 font-bold">Evidence / reasoning</th>' : ''}
              </tr>
            </thead>
            <tbody>
              ${display
                .map(
                  (item) => `<tr class="border-b border-slate-100 align-top last:border-0">
                    <td class="py-2.5 pr-3">
                      <p class="font-bold text-slate-700">${escapeHTML(item.rule_id)}</p>
                      <p class="mt-0.5 text-[0.65rem] text-slate-500">${escapeHTML(item.title || '')}</p>
                      <p class="mt-0.5 text-[0.58rem] text-slate-400">${escapeHTML(item.legal_ref || '')}</p>
                    </td>
                    <td class="px-2 py-2.5">${severityBadge(item.severity)}</td>
                    <td class="px-2 py-2.5">${verdictBadge(item.verdict)}</td>
                    ${
                      showEvidence
                        ? `<td class="px-2 py-2.5 text-[0.65rem] leading-4 text-slate-600">
                            ${item.evidence ? `<p>${escapeHTML(item.evidence)}</p>` : ''}
                            ${item.reasoning ? `<p class="mt-1 text-slate-400">${escapeHTML(item.reasoning)}</p>` : ''}
                          </td>`
                        : ''
                    }
                  </tr>`,
                )
                .join('')}
            </tbody>
          </table>
        </div>
        ${compact && ordered.length > display.length ? `<p class="mt-2 text-[0.62rem] text-slate-400">Open the request to see all rule results.</p>` : ''}
      </div>
    </section>
  `;
}

export function renderSupervisorDecisions(decisions = []) {
  if (!decisions.length) return '';
  return `<div class="rounded-xl border border-slate-200 bg-white p-3.5">
    <p class="text-[0.65rem] font-bold uppercase tracking-wider text-slate-400">Supervisor history</p>
    <div class="mt-2 space-y-2">
      ${decisions
        .map(
          (decision) => `<div class="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2.5">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <span class="badge ${decision.decision === 'APPROVE' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-rose-50 text-rose-700 border-rose-200'}">${escapeHTML(decision.decision)}</span>
                ${decision.isOverride ? '<span class="badge bg-amber-50 text-amber-700 border-amber-200">Override</span>' : ''}
              </div>
              <span class="text-[0.62rem] text-slate-400">${escapeHTML(decision.supervisorName || 'Supervisor')} · ${escapeHTML(formatDateTime(decision.createdAt))}</span>
            </div>
            <p class="mt-1.5 text-xs leading-5 text-slate-600">${escapeHTML(decision.notes)}</p>
          </div>`,
        )
        .join('')}
    </div>
  </div>`;
}

export function renderRagPending(status = 'pending_evaluation') {
  const evaluating = status === 'evaluating';
  return `<div class="rounded-xl border border-sky-200 bg-sky-50/60 px-4 py-4">
    <div class="flex items-center gap-3">
      ${evaluating ? '<span class="sahelny-spinner text-sky-600"></span>' : icon('clock', 'h-5 w-5 text-sky-600')}
      <div>
        <p class="text-xs font-bold text-sky-900">${evaluating ? 'Regulatory evaluation in progress' : 'Waiting for underwriting evaluation'}</p>
        <p class="mt-0.5 text-[0.68rem] text-sky-700">The request will move to the supervisor queue when the evaluation completes.</p>
      </div>
    </div>
  </div>`;
}
