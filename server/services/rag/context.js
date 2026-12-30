import { categoryForRequest } from '../../../shared/rag-scoring.js';
import { query } from '../../db.js';

function truncate(value, length = 1500) {
  return String(value ?? '').slice(0, length);
}

function compactVerification(verification) {
  if (!verification || typeof verification !== 'object') return {};
  const documents = Array.isArray(verification.documents) ? verification.documents : [];
  return {
    passed: Boolean(verification.passed),
    engine: verification.engine ?? null,
    summary: verification.summary ?? null,
    extracted: verification.extracted ?? {},
    affordability: verification.affordability ?? null,
    documents: documents.map((document) => ({
      slot: document.slot,
      label: document.label,
      docType: document.docType,
      fileName: document.fileName,
      confidence: document.confidence,
      checks: (document.checks ?? []).map((check) => ({
        label: check.label,
        status: check.status,
        detail: check.detail,
        mandatory: check.mandatory,
      })),
      extracted: document.extracted ?? {},
      textExcerpt: truncate(document.text, 1200),
    })),
  };
}

function compactDocuments(documents) {
  return documents.map((document) => ({
    type: document.document_type,
    fileName: document.original_name,
    confidence: document.ocr_confidence === null ? null : Number(document.ocr_confidence),
    textExcerpt: truncate(document.ocr_text, 1400),
    verification: document.verification ?? {},
  }));
}

export async function loadLoanContext(id) {
  const result = await query(
    `SELECT lr.*,
            c.first_name, c.last_name, c.cin, c.phone, c.balance, c.account_number, c.profile_data,
            u.full_name AS agent_name
     FROM loan_requests lr
     JOIN clients c ON c.id = lr.client_id
     JOIN users u ON u.id = lr.agent_user_id
     WHERE lr.id = $1`,
    [id],
  );
  const row = result.rows[0];
  if (!row) return null;

  const [documentsResult, existingLoansResult] = await Promise.all([
    query(`SELECT * FROM documents WHERE loan_request_id = $1 ORDER BY id`, [id]),
    query(
      `SELECT reference, amount, duration_months, loan_type
       FROM loan_requests
       WHERE client_id = $1 AND status = 'approved' AND id <> $2`,
      [row.client_id, id],
    ),
  ]);

  const verification = row.verification ?? {};
  const extracted = verification.extracted ?? {};
  const affordability = verification.affordability ?? {};
  const monthlyPayment = row.monthly_payment === null ? affordability.monthlyPayment ?? null : Number(row.monthly_payment);
  const debtRatio = row.debt_ratio === null ? affordability.debtRatio ?? null : Number(row.debt_ratio);
  const monthlySalary = extracted.netSalary ?? affordability.monthlySalary ?? null;

  const client = {
    id: row.client_id,
    firstName: row.first_name,
    lastName: row.last_name,
    cin: row.cin,
    phone: row.phone,
    balance: Number(row.balance),
    profileData: row.profile_data ?? {},
  };

  const request = {
    amount: Number(row.amount),
    durationMonths: row.duration_months,
    loanType: row.loan_type,
    status: row.status,
    reference: row.reference,
    createdAt: row.created_at,
  };

  const context = {
    kind: 'loan',
    id: row.id,
    reference: row.reference,
    category: categoryForRequest('loan', row.loan_type),
    client,
    request,
    agentName: row.agent_name,
    acceptedAt: row.created_at,
    verification: compactVerification(verification),
    documents: compactDocuments(documentsResult.rows),
    existingApprovedLoans: existingLoansResult.rows.map((loan) => ({
      reference: loan.reference,
      amount: Number(loan.amount),
      durationMonths: loan.duration_months,
      loanType: loan.loan_type,
    })),
    computed: {
      monthlyPayment: monthlyPayment === null ? null : Number(monthlyPayment),
      debtRatio: debtRatio === null ? null : Number(debtRatio),
      monthlySalary: monthlySalary === null ? null : Number(monthlySalary),
      annualRate: affordability.annualRate ?? null,
    },
  };
  context.queryText = [
    `Tunisian ${request.loanType} loan underwriting file ${row.reference}`,
    `Amount ${request.amount} TND over ${request.durationMonths} months.`,
    `Client ${client.firstName} ${client.lastName}, CIN ${client.cin}.`,
    `Monthly net salary ${monthlySalary ?? 'unknown'}, estimated installment ${monthlyPayment ?? 'unknown'}, debt ratio ${debtRatio ?? 'unknown'}.`,
    `Documents: ${context.documents.map((document) => document.type).join(', ') || 'none'}.`,
    `OCR verification ${verification.passed ? 'passed' : 'did not pass'}.`,
    `Existing approved loans: ${context.existingApprovedLoans.length}.`,
  ].join(' ');

  return context;
}

export async function loadInsuranceContext(id) {
  const result = await query(
    `SELECT ir.*,
            c.first_name, c.last_name, c.cin, c.phone, c.balance, c.account_number, c.profile_data,
            u.full_name AS agent_name
     FROM insurance_requests ir
     JOIN clients c ON c.id = ir.client_id
     JOIN users u ON u.id = ir.agent_user_id
     WHERE ir.id = $1`,
    [id],
  );
  const row = result.rows[0];
  if (!row) return null;

  const [documentsResult, policiesResult] = await Promise.all([
    query(`SELECT * FROM documents WHERE insurance_request_id = $1 ORDER BY id`, [id]),
    query(
      `SELECT policy_number, insurance_type, status, valid_from, valid_until
       FROM insurance_policies
       WHERE client_id = $1
       ORDER BY valid_until DESC`,
      [row.client_id],
    ),
  ]);

  const verification = row.verification ?? {};
  const client = {
    id: row.client_id,
    firstName: row.first_name,
    lastName: row.last_name,
    cin: row.cin,
    phone: row.phone,
    balance: Number(row.balance),
    profileData: row.profile_data ?? {},
  };
  const request = {
    insuranceType: row.insurance_type,
    data: row.data ?? {},
    status: row.status,
    reference: row.reference,
    createdAt: row.created_at,
  };
  const context = {
    kind: 'insurance',
    id: row.id,
    reference: row.reference,
    category: categoryForRequest('insurance', row.insurance_type),
    client,
    request,
    agentName: row.agent_name,
    acceptedAt: row.created_at,
    verification: compactVerification(verification),
    documents: compactDocuments(documentsResult.rows),
    existingPolicies: policiesResult.rows.map((policy) => ({
      policyNumber: policy.policy_number,
      insuranceType: policy.insurance_type,
      status: policy.status,
      validFrom: policy.valid_from,
      validUntil: policy.valid_until,
    })),
    computed: {
      existingActiveSameType: policiesResult.rows.some(
        (policy) =>
          policy.insurance_type === row.insurance_type &&
          policy.status === 'active' &&
          String(policy.valid_until) >= new Date().toISOString().slice(0, 10),
      ),
    },
  };
  context.queryText = [
    `Tunisian ${row.insurance_type} insurance underwriting file ${row.reference}`,
    `Client ${client.firstName} ${client.lastName}, CIN ${client.cin}.`,
    `Declared data: ${JSON.stringify(request.data)}.`,
    `Documents: ${context.documents.map((document) => document.type).join(', ') || 'none'}.`,
    `OCR verification ${verification.passed ? 'passed' : 'did not pass'}.`,
    `Existing policies: ${context.existingPolicies.length}. Active same-type policy: ${context.computed.existingActiveSameType ? 'yes' : 'no'}.`,
  ].join(' ');

  return context;
}

export async function loadRequestContext(kind, id) {
  return kind === 'loan' ? loadLoanContext(id) : loadInsuranceContext(id);
}

export function contextForPrompt(context) {
  const base = {
    request_kind: context.kind,
    reference: context.reference,
    category: context.category,
    client: {
      name: `${context.client.firstName} ${context.client.lastName}`,
      cin: context.client.cin,
      profile_data: context.client.profileData,
    },
    request: context.request,
    computed: context.computed,
    document_verification: {
      passed: context.verification.passed,
      summary: context.verification.summary,
      extracted: context.verification.extracted,
      affordability: context.verification.affordability,
      checks: (context.verification.documents ?? []).map((document) => ({
        document: document.label,
        confidence: document.confidence,
        checks: document.checks,
        extracted: document.extracted,
      })),
    },
    documents: context.documents.map((document) => ({
      type: document.type,
      name: document.fileName,
      confidence: document.confidence,
      text_excerpt: document.textExcerpt,
    })),
  };
  if (context.kind === 'loan') {
    base.existing_approved_loans = context.existingApprovedLoans;
  } else {
    base.existing_policies = context.existingPolicies;
  }
  return base;
}
