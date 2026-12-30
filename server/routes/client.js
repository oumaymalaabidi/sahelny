import { Router } from 'express';
import { INSURANCE_TYPE_LABELS, LOAN_TYPE_LABELS, parseInteger } from '../../shared/validators.js';
import { query } from '../db.js';
import { badRequest, notFound } from '../errors.js';
import { asyncHandler, requireRole } from '../middleware.js';
import {
  documentRecord,
  eventRecord,
  insuranceSummary,
  loanSummary,
  policyRecord,
  publicClient,
  ragEvaluationRecord,
  supervisorDecisionRecord,
  transactionRecord,
} from '../serializers.js';

export const clientRouter = Router();

clientRouter.use(requireRole('client'));

function effectivePolicy(row) {
  const policy = policyRecord(row);
  const today = new Date().toISOString().slice(0, 10);
  return {
    ...policy,
    effectiveStatus: policy.status === 'active' && policy.validUntil < today ? 'expired' : policy.status,
  };
}

clientRouter.get(
  '/overview',
  asyncHandler(async (req, res) => {
    const clientId = req.session.user.clientId;
    const clientResult = await query(
      `SELECT id, cin, first_name, last_name, phone, account_number, balance
       FROM clients WHERE id = $1`,
      [clientId],
    );
    const clientRow = clientResult.rows[0];
    if (!clientRow) throw notFound('Client record not found.', 'CLIENT_NOT_FOUND');

    const policiesResult = await query(
      `SELECT * FROM insurance_policies
       WHERE client_id = $1
       ORDER BY (status = 'active' AND valid_until >= CURRENT_DATE) DESC, valid_until DESC`,
      [clientId],
    );
    const loansResult = await query(
      `SELECT lr.*, c.cin AS client_cin, c.first_name AS client_first_name, c.last_name AS client_last_name,
              u.full_name AS agent_name
       FROM loan_requests lr
       JOIN clients c ON c.id = lr.client_id
       JOIN users u ON u.id = lr.agent_user_id
       LEFT JOIN LATERAL (
         SELECT recommendation, score FROM rag_evaluations
         WHERE loan_request_id = lr.id ORDER BY id DESC LIMIT 1
       ) re ON true
       WHERE lr.client_id = $1
       ORDER BY lr.created_at DESC`,
      [clientId],
    );
    const insuranceResult = await query(
      `SELECT ir.*, c.cin AS client_cin, c.first_name AS client_first_name, c.last_name AS client_last_name,
              u.full_name AS agent_name
       FROM insurance_requests ir
       JOIN clients c ON c.id = ir.client_id
       JOIN users u ON u.id = ir.agent_user_id
       LEFT JOIN LATERAL (
         SELECT recommendation, score FROM rag_evaluations
         WHERE insurance_request_id = ir.id ORDER BY id DESC LIMIT 1
       ) re ON true
       WHERE ir.client_id = $1
       ORDER BY ir.created_at DESC`,
      [clientId],
    );
    const transactionsResult = await query(
      `SELECT t.*, c.cin AS client_cin, c.first_name AS client_first_name, c.last_name AS client_last_name,
              u.full_name AS agent_name
       FROM bank_transactions t
       JOIN clients c ON c.id = t.client_id
       JOIN users u ON u.id = t.agent_user_id
       WHERE t.client_id = $1
       ORDER BY t.created_at DESC
       LIMIT 10`,
      [clientId],
    );

    const policies = policiesResult.rows.map(effectivePolicy);
    const activePolicies = policies.filter((policy) => policy.effectiveStatus === 'active');
    const loanRequests = loansResult.rows.map((row) => {
      const loan = loanSummary(row);
      return {
        ...loan,
        kind: 'loan',
        title: `${LOAN_TYPE_LABELS[loan.loanType] ?? 'Loan'} Loan`,
        subtitle: `${loan.durationMonths} months`,
        ragRecommendation: row.rag_recommendation ?? null,
        ragScore: row.rag_score === null ? null : Number(row.rag_score),
      };
    });
    const insuranceRequests = insuranceResult.rows.map((row) => {
      const request = insuranceSummary(row);
      return {
        ...request,
        kind: 'insurance',
        title: `${INSURANCE_TYPE_LABELS[request.insuranceType] ?? 'Insurance'} Insurance`,
        subtitle: request.insuranceType,
        ragRecommendation: row.rag_recommendation ?? null,
        ragScore: row.rag_score === null ? null : Number(row.rag_score),
      };
    });
    const requests = [...loanRequests, ...insuranceRequests].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );

    res.json({
      client: publicClient(clientRow),
      policies,
      activePolicies,
      requests,
      transactions: transactionsResult.rows.map(transactionRecord),
      generatedAt: new Date().toISOString(),
    });
  }),
);

clientRouter.get(
  '/loans/:id',
  asyncHandler(async (req, res) => {
    const id = parseInteger(req.params.id);
    if (!id) throw badRequest('Invalid loan id.', 'INVALID_ID');
    const clientId = req.session.user.clientId;

    const result = await query(
      `SELECT lr.*, c.cin AS client_cin, c.first_name AS client_first_name, c.last_name AS client_last_name,
              u.full_name AS agent_name
       FROM loan_requests lr
       JOIN clients c ON c.id = lr.client_id
       JOIN users u ON u.id = lr.agent_user_id
       WHERE lr.id = $1 AND lr.client_id = $2`,
      [id, clientId],
    );
    const row = result.rows[0];
    if (!row) throw notFound('Loan request not found.');

    const events = await query(`SELECT * FROM pipeline_events WHERE loan_request_id = $1 ORDER BY id`, [id]);
    const docs = await query(`SELECT * FROM documents WHERE loan_request_id = $1 ORDER BY id`, [id]);
    const evaluation = await query(
      `SELECT * FROM rag_evaluations WHERE loan_request_id = $1 ORDER BY id DESC LIMIT 1`,
      [id],
    );
    const decisions = await query(
      `SELECT sd.*, u.full_name AS supervisor_name
       FROM supervisor_decisions sd JOIN users u ON u.id = sd.supervisor_user_id
       WHERE sd.loan_request_id = $1 ORDER BY sd.id`,
      [id],
    );

    res.json({
      loan: {
        ...loanSummary(row),
        verification: row.verification ?? {},
        ragEvaluation: evaluation.rows[0] ? ragEvaluationRecord(evaluation.rows[0]) : null,
        supervisorDecisions: decisions.rows.map(supervisorDecisionRecord),
        events: events.rows.map(eventRecord),
        documents: docs.rows.map((document) => documentRecord(document)),
      },
    });
  }),
);

clientRouter.get(
  '/insurance-requests/:id',
  asyncHandler(async (req, res) => {
    const id = parseInteger(req.params.id);
    if (!id) throw badRequest('Invalid request id.', 'INVALID_ID');
    const clientId = req.session.user.clientId;

    const result = await query(
      `SELECT ir.*, c.cin AS client_cin, c.first_name AS client_first_name, c.last_name AS client_last_name,
              u.full_name AS agent_name
       FROM insurance_requests ir
       JOIN clients c ON c.id = ir.client_id
       JOIN users u ON u.id = ir.agent_user_id
       WHERE ir.id = $1 AND ir.client_id = $2`,
      [id, clientId],
    );
    const row = result.rows[0];
    if (!row) throw notFound('Insurance request not found.');

    const events = await query(
      `SELECT * FROM pipeline_events WHERE insurance_request_id = $1 ORDER BY id`,
      [id],
    );
    const docs = await query(
      `SELECT * FROM documents WHERE insurance_request_id = $1 ORDER BY id`,
      [id],
    );
    const evaluation = await query(
      `SELECT * FROM rag_evaluations WHERE insurance_request_id = $1 ORDER BY id DESC LIMIT 1`,
      [id],
    );
    const decisions = await query(
      `SELECT sd.*, u.full_name AS supervisor_name
       FROM supervisor_decisions sd JOIN users u ON u.id = sd.supervisor_user_id
       WHERE sd.insurance_request_id = $1 ORDER BY sd.id`,
      [id],
    );

    res.json({
      request: {
        ...insuranceSummary(row),
        data: row.data ?? {},
        verification: row.verification ?? {},
        ragEvaluation: evaluation.rows[0] ? ragEvaluationRecord(evaluation.rows[0]) : null,
        supervisorDecisions: decisions.rows.map(supervisorDecisionRecord),
        events: events.rows.map(eventRecord),
        documents: docs.rows.map((document) => documentRecord(document)),
      },
    });
  }),
);
