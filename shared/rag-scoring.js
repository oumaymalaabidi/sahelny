export const RAG_VERDICTS = Object.freeze([
  'PASS',
  'FAIL',
  'NOT_APPLICABLE',
  'INSUFFICIENT_EVIDENCE',
]);

export const RAG_RECOMMENDATIONS = Object.freeze(['APPROVE', 'REFER', 'REJECT']);

export const RAG_SEVERITY_RANK = Object.freeze({
  MINOR: 1,
  MAJOR: 2,
  BLOCKER: 3,
});

export function categoryForRequest(kind, value) {
  if (kind === 'loan') return 'LOAN';
  if (value === 'motor') return 'MOTOR';
  if (value === 'health') return 'HEALTH';
  if (value === 'work') return 'WORK';
  return 'LOAN';
}

export function ruleCategoryFilter(category) {
  return ['ALL', category];
}

export function normalizeVerdict(value) {
  const verdict = String(value ?? '').trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (RAG_VERDICTS.includes(verdict)) return verdict;
  if (verdict === 'PASSED') return 'PASS';
  if (verdict === 'FAILED') return 'FAIL';
  if (verdict === 'N/A' || verdict === 'NA' || verdict === 'NOT_APPLICABLE') return 'NOT_APPLICABLE';
  if (verdict === 'UNKNOWN' || verdict === 'INSUFFICIENT') return 'INSUFFICIENT_EVIDENCE';
  return 'INSUFFICIENT_EVIDENCE';
}

function normalizeAssessment(raw, rule) {
  if (!raw || typeof raw !== 'object') {
    return {
      rule_id: rule.id,
      verdict: 'INSUFFICIENT_EVIDENCE',
      evidence: '',
      reasoning: 'No assessment was returned for this rule.',
    };
  }
  return {
    rule_id: rule.id,
    verdict: normalizeVerdict(raw.verdict),
    evidence: String(raw.evidence ?? '').trim().slice(0, 1200),
    reasoning: String(raw.reasoning ?? raw.reason ?? '').trim().slice(0, 1600),
  };
}

export function scoreAssessments(rules, rawAssessments) {
  const assessmentById = new Map();
  for (const assessment of rawAssessments ?? []) {
    if (assessment && typeof assessment.rule_id === 'string') {
      assessmentById.set(assessment.rule_id, assessment);
    }
  }

  let blockerFails = 0;
  let majorFails = 0;
  let minorFails = 0;
  let insufficientCount = 0;
  let severeGapCount = 0;
  let failedWeight = 0;
  let insufficientWeight = 0;
  let applicableCount = 0;
  let passCount = 0;

  const results = rules.map((rule) => {
    const normalized = normalizeAssessment(assessmentById.get(rule.id), rule);
    const weight = Number(rule.weight) || 0;
    if (normalized.verdict !== 'NOT_APPLICABLE') applicableCount += 1;
    if (normalized.verdict === 'PASS') passCount += 1;
    if (normalized.verdict === 'FAIL') {
      failedWeight += weight;
      if (rule.severity === 'BLOCKER') blockerFails += 1;
      else if (rule.severity === 'MAJOR') majorFails += 1;
      else minorFails += 1;
    }
    if (normalized.verdict === 'INSUFFICIENT_EVIDENCE') {
      insufficientCount += 1;
      insufficientWeight += weight;
      if (rule.severity === 'BLOCKER' || rule.severity === 'MAJOR') severeGapCount += 1;
    }
    return {
      ...normalized,
      title: rule.title,
      severity: rule.severity,
      weight,
      legal_ref: rule.legal_ref,
      category: rule.category,
      domain: rule.domain,
      relevance: rule.relevance ?? null,
    };
  });

  const rawScore = 100 - failedWeight - insufficientWeight * 0.25;
  const score = Math.max(0, Math.min(100, Math.round(rawScore * 100) / 100));

  let recommendation = 'APPROVE';
  if (blockerFails > 0) recommendation = 'REJECT';
  else if (majorFails > 0 || severeGapCount > 0) recommendation = 'REFER';
  else if (score < 85) recommendation = 'REFER';

  return {
    recommendation,
    score,
    blocker_count: blockerFails,
    major_count: majorFails,
    minor_count: minorFails,
    insufficient_count: insufficientCount,
    severe_gap_count: severeGapCount,
    failed_weight: failedWeight,
    insufficient_weight: insufficientWeight,
    applicable_count: applicableCount,
    pass_count: passCount,
    results,
  };
}

export function isSupervisorOverride(recommendation, decision) {
  const recommended = String(recommendation ?? '').toUpperCase();
  const finalDecision = String(decision ?? '').toUpperCase();
  if (recommended === 'APPROVE' && finalDecision === 'REJECT') return true;
  if (recommended === 'REJECT' && finalDecision === 'APPROVE') return true;
  return false;
}

export function recommendationLabel(recommendation) {
  if (recommendation === 'APPROVE') return 'Approve recommended';
  if (recommendation === 'REJECT') return 'Reject recommended';
  return 'Supervisor review required';
}

export function recommendationClasses(recommendation) {
  if (recommendation === 'APPROVE') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (recommendation === 'REJECT') return 'bg-rose-50 text-rose-700 border-rose-200';
  return 'bg-amber-50 text-amber-700 border-amber-200';
}
