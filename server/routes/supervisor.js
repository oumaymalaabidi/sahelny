import { Router } from 'express';
import { isSupervisorOverride } from '../../shared/rag-scoring.js';
import { parseInteger } from '../../shared/validators.js';
import { query, withTransaction } from '../db.js';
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
  iso,
} from '../serializers.js';

export const supervisorRouter = Router();

supervisorRouter.use(requireRole('supervisor'));

function addYear(date) {
  const next = new Date(date);
  next.setUTCFullYear(next.getUTCFullYear() + 1);
  return next.toISOString().slice(0, 10);
}

function queueItem(row) {
  return {
    kind: row.kind,
    id: row.id,
    reference: row.reference,
    status: row.status,
    type: row.type,
    amount: row.amount === null ? null : Number(row.amount),
    createdAt: iso(row.created_at),
    clientName: [row.client_first_name, row.client_last_name].filter(Boolean).join(' '),
    clientCin: row.client_cin,
    agentName: row.agent_name,
    evaluation: row.evaluation_id
      ? {
          id: row.evaluation_id,
          recommendation: row.recommendation,
          score: row.score === null ? null : Number(row.score),
          blockerCount: Number(row.blocker_count),
          majorCount: Number(row.major_count),
          minorCount: Number(row.minor_count),
          insufficientCount: Number(row.insufficient_count),
          summary: row.rag_summary,
          engine: row.engine,
          createdAt: iso(row.evaluation_created_at),
        }
      : null,
  };
}

async function fetchLoanSupervisorDetail(id) {
  const result = await query(
    `SELECT lr.*,
            c.cin AS client_cin, c.first_name AS client_first_name, c.last_name AS client_last_name,
            c.phone, c.account_number, c.balance, c.profile_data,
            u.full_name AS agent_name
     FROM loan_requests lr
     JOIN clients c ON c.id = lr.client_id
     JOIN users u ON u.id = lr.agent_user_id
     WHERE lr.id = $1`,
    [id],
  );
  const row = result.rows[0];
  if (!row) return null;
  const [events, docs, evaluation, decisions] = await Promise.all([
    query(`SELECT * FROM pipeline_events WHERE loan_request_id = $1 ORDER BY id`, [id]),
    query(`SELECT * FROM documents WHERE loan_request_id = $1 ORDER BY id`, [id]),
    query(`SELECT * FROM rag_evaluations WHERE loan_request_id = $1 ORDER BY id DESC LIMIT 1`, [id]),
    query(
      `SELECT sd.*, u.full_name AS supervisor_name
       FROM supervisor_decisions sd JOIN users u ON u.id = sd.supervisor_user_id
       WHERE sd.loan_request_id = $1 ORDER BY sd.id`,
      [id],
    ),
  ]);
  return {
    kind: 'loan',
    request: {
      ...loanSummary(row),
      verification: row.verification ?? {},
      client: publicClient({
        id: row.client_id,
        cin: row.client_cin,
        first_name: row.client_first_name,
        last_name: row.client_last_name,
        phone: row.phone,
        account_number: row.account_number,
        balance: row.balance,
      }),
    },
    client: publicClient({
      id: row.client_id,
      cin: row.client_cin,
      first_name: row.client_first_name,
      last_name: row.client_last_name,
      phone: row.phone,
      account_number: row.account_number,
      balance: row.balance,
      profile_data: row.profile_data,
    }, { includeProfile: true }),
    evaluation: evaluation.rows[0] ? ragEvaluationRecord(evaluation.rows[0]) : null,
    decisions: decisions.rows.map(supervisorDecisionRecord),
    events: events.rows.map(eventRecord),
    documents: docs.rows.map((document) => documentRecord(document)),
  };
}

async function fetchInsuranceSupervisorDetail(id) {
  const result = await query(
    `SELECT ir.*,
            c.cin AS client_cin, c.first_name AS client_first_name, c.last_name AS client_last_name,
            c.phone, c.account_number, c.balance, c.profile_data,
            u.full_name AS agent_name
     FROM insurance_requests ir
     JOIN clients c ON c.id = ir.client_id
     JOIN users u ON u.id = ir.agent_user_id
     WHERE ir.id = $1`,
    [id],
  );
  const row = result.rows[0];
  if (!row) return null;
  const [events, docs, evaluation, decisions, issued] = await Promise.all([
    query(`SELECT * FROM pipeline_events WHERE insurance_request_id = $1 ORDER BY id`, [id]),
    query(`SELECT * FROM documents WHERE insurance_request_id = $1 ORDER BY id`, [id]),
    query(`SELECT * FROM rag_evaluations WHERE insurance_request_id = $1 ORDER BY id DESC LIMIT 1`, [id]),
    query(
      `SELECT sd.*, u.full_name AS supervisor_name
       FROM supervisor_decisions sd JOIN users u ON u.id = sd.supervisor_user_id
       WHERE sd.insurance_request_id = $1 ORDER BY sd.id`,
      [id],
    ),
    query(`SELECT * FROM insurance_policies WHERE details->>'sourceRequest' = $1 ORDER BY id DESC LIMIT 1`, [row.reference]),
  ]);
  return {
    kind: 'insurance',
    request: {
      ...insuranceSummary(row),
      data: row.data ?? {},
      verification: row.verification ?? {},
      client: publicClient({
        id: row.client_id,
        cin: row.client_cin,
        first_name: row.client_first_name,
        last_name: row.client_last_name,
        phone: row.phone,
        account_number: row.account_number,
        balance: row.balance,
      }),
    },
    client: publicClient({
      id: row.client_id,
      cin: row.client_cin,
      first_name: row.client_first_name,
      last_name: row.client_last_name,
      phone: row.phone,
      account_number: row.account_number,
      balance: row.balance,
      profile_data: row.profile_data,
    }, { includeProfile: true }),
    evaluation: evaluation.rows[0] ? ragEvaluationRecord(evaluation.rows[0]) : null,
    decisions: decisions.rows.map(supervisorDecisionRecord),
    issuedPolicy: issued.rows[0] ? policyRecord(issued.rows[0]) : null,
    events: events.rows.map(eventRecord),
    documents: docs.rows.map((document) => documentRecord(document)),
  };
}

export async function fetchSupervisorDetail(kind, id) {
  return kind === 'loan' ? fetchLoanSupervisorDetail(id) : fetchInsuranceSupervisorDetail(id);
}

supervisorRouter.get(
  '/overview',
  asyncHandler(async (req, res) => {
    const rows = await query(
      `SELECT * FROM (
        SELECT 'loan' AS kind, lr.id, lr.reference, lr.status, lr.created_at,
               lr.loan_type AS type, lr.amount,
               c.first_name AS client_first_name, c.last_name AS client_last_name, c.cin AS client_cin,
               u.full_name AS agent_name,
               re.id AS evaluation_id, re.recommendation, re.score, re.blocker_count, re.major_count,
               re.minor_count, re.insufficient_count, re.summary AS rag_summary, re.engine,
               re.created_at AS evaluation_created_at
        FROM loan_requests lr
        JOIN clients c ON c.id = lr.client_id
        JOIN users u ON u.id = lr.agent_user_id
        LEFT JOIN LATERAL (
          SELECT * FROM rag_evaluations WHERE loan_request_id = lr.id ORDER BY id DESC LIMIT 1
        ) re ON true
        WHERE lr.status = 'pending_supervisor'
        UNION ALL
        SELECT 'insurance' AS kind, ir.id, ir.reference, ir.status, ir.created_at,
               ir.insurance_type AS type, NULL::numeric AS amount,
               c.first_name AS client_first_name, c.last_name AS client_last_name, c.cin AS client_cin,
               u.full_name AS agent_name,
               re.id AS evaluation_id, re.recommendation, re.score, re.blocker_count, re.major_count,
               re.minor_count, re.insufficient_count, re.summary AS rag_summary, re.engine,
               re.created_at AS evaluation_created_at
        FROM insurance_requests ir
        JOIN clients c ON c.id = ir.client_id
        JOIN users u ON u.id = ir.agent_user_id
        LEFT JOIN LATERAL (
          SELECT * FROM rag_evaluations WHERE insurance_request_id = ir.id ORDER BY id DESC LIMIT 1
        ) re ON true
        WHERE ir.status = 'pending_supervisor'
      ) queue
      ORDER BY
        CASE recommendation WHEN 'REJECT' THEN 0 WHEN 'REFER' THEN 1 ELSE 2 END,
        blocker_count DESC, score ASC, created_at ASC
      LIMIT 100`,
    );

    const evaluationPending = await query(
      `SELECT
        (SELECT count(*)::int FROM loan_requests WHERE status IN ('pending_evaluation','evaluating')) +
        (SELECT count(*)::int FROM insurance_requests WHERE status IN ('pending_evaluation','evaluating')) AS count`,
    );
    const decidedToday = await query(
      `SELECT count(*)::int AS count FROM supervisor_decisions WHERE created_at::date = CURRENT_DATE`,
    );
    const items = rows.rows.map(queueItem);

    res.json({
      stats: {
        pendingSupervisor: items.length,
        pendingEvaluation: Number(evaluationPending.rows[0].count),
        rejectRecommended: items.filter((item) => item.evaluation?.recommendation === 'REJECT').length,
        decidedToday: Number(decidedToday.rows[0].count),
      },
      items,
      generatedAt: new Date().toISOString(),
    });
  }),
);

supervisorRouter.get(
  '/requests/:kind/:id',
  asyncHandler(async (req, res) => {
    const { kind } = req.params;
    const id = parseInteger(req.params.id);
    if (!['loan', 'insurance'].includes(kind)) throw badRequest('Invalid request type.', 'INVALID_KIND');
    if (!id) throw badRequest('Invalid request id.', 'INVALID_ID');
    const detail = await fetchSupervisorDetail(kind, id);
    if (!detail) throw notFound('Request not found.');
    res.json(detail);
  }),
);

supervisorRouter.post(
  '/requests/:kind/:id/decision',
  asyncHandler(async (req, res) => {
    const { kind } = req.params;
    const id = parseInteger(req.params.id);
    const decision = String(req.body?.decision ?? '').toUpperCase();
    const notes = String(req.body?.notes ?? '').trim().slice(0, 4000);
    if (!['loan', 'insurance'].includes(kind)) throw badRequest('Invalid request type.', 'INVALID_KIND');
    if (!id) throw badRequest('Invalid request id.', 'INVALID_ID');
    if (!['APPROVE', 'REJECT'].includes(decision)) throw badRequest('Decision must be APPROVE or REJECT.', 'INVALID_DECISION');
    if (notes.length < 5) throw badRequest('Supervisor notes are required.', 'NOTES_REQUIRED');

    const result = await withTransaction(async (db) => {
      const table = kind === 'loan' ? 'loan_requests' : 'insurance_requests';
      const requestResult = await db.query(`SELECT * FROM ${table} WHERE id = $1 FOR UPDATE`, [id]);
      const requestRow = requestResult.rows[0];
      if (!requestRow) throw notFound('Request not found.');
      if (requestRow.status !== 'pending_supervisor') {
        throw badRequest('This request is not waiting for a supervisor decision.', 'INVALID_STATE');
      }

      const evalResult = await db.query(
        `SELECT * FROM rag_evaluations
         WHERE ${kind === 'loan' ? 'loan_request_id' : 'insurance_request_id'} = $1
         ORDER BY id DESC LIMIT 1`,
        [id],
      );
      const evaluation = evalResult.rows[0];
      if (!evaluation) throw badRequest('No RAG evaluation is available for this request.', 'EVALUATION_MISSING');

      const override = isSupervisorOverride(evaluation.recommendation, decision);
      const decisionInserted = await db.query(
        `INSERT INTO supervisor_decisions
          (loan_request_id, insurance_request_id, rag_evaluation_id, supervisor_user_id,
           decision, is_override, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING *`,
        [
          kind === 'loan' ? id : null,
          kind === 'insurance' ? id : null,
          evaluation.id,
          req.session.user.id,
          decision,
          override,
          notes,
        ],
      );

      let issuedPolicy = null;
      let nextStatus = decision === 'APPROVE' ? 'approved' : 'rejected';
      if (kind === 'insurance' && decision === 'APPROVE') {
        const policyResult = await db.query(
          `INSERT INTO insurance_policies
            (client_id, insurance_type, status, valid_from, valid_until, insurer, details)
           VALUES ($1, $2, 'active', CURRENT_DATE, $3, 'Sahelny Assurance', $4::jsonb)
           RETURNING *`,
          [
            requestRow.client_id,
            requestRow.insurance_type,
            addYear(new Date()),
            JSON.stringify({
              ...(requestRow.data ?? {}),
              sourceRequest: requestRow.reference,
              supervisorDecisionId: decisionInserted.rows[0].id,
            }),
          ],
        );
        issuedPolicy = policyResult.rows[0];
        nextStatus = 'policy_issued';
      }

      await db.query(`UPDATE ${table} SET status = $1 WHERE id = $2`, [nextStatus, id]);
      await db.query(
        `INSERT INTO pipeline_events
          (loan_request_id, insurance_request_id, stage, actor, status, message, details)
         VALUES ($1, $2, 'supervisor_decision', 'Supervisor', $3, $4, $5::jsonb)`,
        [
          kind === 'loan' ? id : null,
          kind === 'insurance' ? id : null,
          decision === 'APPROVE' ? 'passed' : 'failed',
          `Supervisor ${decision === 'APPROVE' ? 'approved' : 'rejected'} the request${override ? ' (override)' : ''}.`,
          JSON.stringify({
            decision,
            isOverride: override,
            notes,
            supervisor: req.session.user.fullName,
            ragRecommendation: evaluation.recommendation,
            policyNumber: issuedPolicy?.policy_number ?? null,
          }),
        ],
      );

      return { decision, override, nextStatus, issuedPolicy, evaluationId: evaluation.id };
    });

    const detail = await fetchSupervisorDetail(kind, id);
    res.json({
      ok: true,
      ...result,
      policy: result.issuedPolicy ? policyRecord(result.issuedPolicy) : null,
      detail,
    });
  }),
);
