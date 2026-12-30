import { maskAccount } from '../shared/validators.js';

function iso(value) {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function fullName(row) {
  return [row.client_first_name, row.client_last_name].filter(Boolean).join(' ');
}

export function publicClient(row, { includeProfile = false } = {}) {
  return {
    id: row.id,
    cin: row.cin,
    firstName: row.first_name,
    lastName: row.last_name,
    phone: row.phone,
    accountMasked: maskAccount(row.account_number),
    balance: Number(row.balance),
    ...(includeProfile ? { profileData: row.profile_data ?? {} } : {}),
  };
}

export function policyRecord(row) {
  return {
    id: row.id,
    policyNumber: row.policy_number,
    insuranceType: row.insurance_type,
    status: row.status,
    validFrom: row.valid_from,
    validUntil: row.valid_until,
    insurer: row.insurer,
    details: row.details ?? {},
  };
}

export function transactionRecord(row) {
  return {
    id: row.id,
    reference: row.reference,
    type: row.type,
    amount: Number(row.amount),
    balanceAfter: Number(row.balance_after),
    createdAt: iso(row.created_at),
    clientName: fullName(row) || null,
    clientCin: row.client_cin ?? null,
    agentName: row.agent_name ?? null,
  };
}

export function loanSummary(row) {
  return {
    id: row.id,
    reference: row.reference,
    amount: Number(row.amount),
    durationMonths: row.duration_months,
    loanType: row.loan_type,
    status: row.status,
    monthlyPayment: row.monthly_payment === null ? null : Number(row.monthly_payment),
    debtRatio: row.debt_ratio === null ? null : Number(row.debt_ratio),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    clientName: fullName(row) || null,
    clientCin: row.client_cin ?? null,
    agentName: row.agent_name ?? null,
  };
}

export function insuranceSummary(row) {
  return {
    id: row.id,
    reference: row.reference,
    insuranceType: row.insurance_type,
    status: row.status,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    clientName: fullName(row) || null,
    clientCin: row.client_cin ?? null,
    agentName: row.agent_name ?? null,
  };
}

export function eventRecord(row) {
  return {
    id: row.id,
    stage: row.stage,
    actor: row.actor,
    status: row.status,
    message: row.message,
    details: row.details ?? {},
    createdAt: iso(row.created_at),
  };
}

export function documentRecord(row, { includeText = false } = {}) {
  return {
    id: row.id,
    documentType: row.document_type,
    originalName: row.original_name,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    ocrConfidence: row.ocr_confidence === null ? null : Number(row.ocr_confidence),
    createdAt: iso(row.created_at),
    ...(includeText ? { ocrText: row.ocr_text ?? '' } : {}),
  };
}

export { iso };

export function ragEvaluationRecord(row) {
  if (!row) return null;
  return {
    id: row.id,
    category: row.category,
    recommendation: row.recommendation,
    score: Number(row.score),
    blockerCount: Number(row.blocker_count),
    majorCount: Number(row.major_count),
    minorCount: Number(row.minor_count),
    insufficientCount: Number(row.insufficient_count),
    retrievedRuleIds: row.retrieved_rule_ids ?? [],
    retrievalScores: row.retrieval_scores ?? {},
    results: row.rule_results ?? [],
    summary: row.summary,
    engine: row.engine,
    llmModel: row.llm_model,
    embeddingModel: row.embedding_model,
    status: row.status,
    errorMessage: row.error_message,
    createdAt: iso(row.created_at),
  };
}

export function supervisorDecisionRecord(row) {
  return {
    id: row.id,
    decision: row.decision,
    isOverride: row.is_override,
    notes: row.notes,
    supervisorName: row.supervisor_name ?? null,
    createdAt: iso(row.created_at),
  };
}
