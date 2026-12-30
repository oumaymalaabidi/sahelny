import { Router } from 'express';
import { INSURANCE_DOCUMENT_SLOTS, evaluateInsurancePreVerification } from '../../shared/ocr/insurance-rules.js';
import {
  INSURANCE_TYPES,
  parseInteger,
  sanitizeText,
  validateCin,
  validateInsuranceData,
} from '../../shared/validators.js';
import { query, withTransaction } from '../db.js';
import { badRequest, notFound, unprocessable } from '../errors.js';
import { asyncHandler, requireRole } from '../middleware.js';
import {
  documentRecord,
  eventRecord,
  insuranceSummary,
  policyRecord,
  publicClient,
  ragEvaluationRecord,
  supervisorDecisionRecord,
} from '../serializers.js';
import {
  cleanupFiles,
  inspectUploads,
  readPayloadField,
  uploadInsuranceDocuments,
} from '../services/uploads.js';

export const insuranceRouter = Router();

insuranceRouter.use(requireRole('insurance_agent'));

async function fetchClientByCin(cin) {
  const result = await query(
    `SELECT id, cin, first_name, last_name, phone, account_number, balance, profile_data
     FROM clients WHERE cin = $1`,
    [cin],
  );
  return result.rows[0] ?? null;
}

function todayString() {
  return new Date().toISOString().slice(0, 10);
}

function derivePolicyStatus(policies) {
  if (!policies.length) {
    return { state: 'none', label: 'NO EXISTING POLICY', activePolicy: null, latestPolicy: null };
  }
  const today = todayString();
  const active = policies
    .filter((policy) => policy.status === 'active' && policy.validUntil >= today)
    .sort((a, b) => b.validUntil.localeCompare(a.validUntil));
  const latest = [...policies].sort((a, b) => b.validUntil.localeCompare(a.validUntil))[0];

  if (active.length) {
    return {
      state: 'active',
      label: `ACTIVE (Valid until ${active[0].validUntil})`,
      activePolicy: active[0],
      latestPolicy: active[0],
    };
  }
  return {
    state: 'expired',
    label: 'EXPIRED',
    activePolicy: null,
    latestPolicy: latest,
  };
}

async function fetchInsuranceDetail(db, requestId) {
  const result = await db.query(
    `SELECT ir.*,
            c.cin AS client_cin,
            c.first_name AS client_first_name,
            c.last_name AS client_last_name,
            c.phone,
            c.account_number,
            c.balance,
            c.profile_data,
            u.full_name AS agent_name
     FROM insurance_requests ir
     JOIN clients c ON c.id = ir.client_id
     JOIN users u ON u.id = ir.agent_user_id
     WHERE ir.id = $1`,
    [requestId],
  );
  const row = result.rows[0];
  if (!row) return null;

  const events = await db.query(
    `SELECT * FROM pipeline_events WHERE insurance_request_id = $1 ORDER BY id`,
    [requestId],
  );
  const docs = await db.query(
    `SELECT * FROM documents WHERE insurance_request_id = $1 ORDER BY id`,
    [requestId],
  );
  const evaluation = await db.query(
    `SELECT * FROM rag_evaluations WHERE insurance_request_id = $1 ORDER BY id DESC LIMIT 1`,
    [requestId],
  );
  const decisions = await db.query(
    `SELECT sd.*, u.full_name AS supervisor_name
     FROM supervisor_decisions sd
     JOIN users u ON u.id = sd.supervisor_user_id
     WHERE sd.insurance_request_id = $1
     ORDER BY sd.id`,
    [requestId],
  );
  const issued = await db.query(
    `SELECT * FROM insurance_policies
     WHERE details->>'sourceRequest' = $1
     ORDER BY id DESC LIMIT 1`,
    [row.reference],
  );

  return {
    ...insuranceSummary(row),
    client: publicClient(
      {
        id: row.client_id,
        cin: row.client_cin,
        first_name: row.client_first_name,
        last_name: row.client_last_name,
        phone: row.phone,
        account_number: row.account_number,
        balance: row.balance,
        profile_data: row.profile_data,
      },
      { includeProfile: true },
    ),
    data: row.data ?? {},
    verification: row.verification ?? {},
    ragEvaluation: evaluation.rows[0] ? ragEvaluationRecord(evaluation.rows[0]) : null,
    supervisorDecisions: decisions.rows.map(supervisorDecisionRecord),
    issuedPolicy: issued.rows[0] ? policyRecord(issued.rows[0]) : null,
    events: events.rows.map(eventRecord),
    documents: docs.rows.map((document) => documentRecord(document)),
  };
}

insuranceRouter.get(
  '/clients/:cin',
  asyncHandler(async (req, res) => {
    const cinError = validateCin(req.params.cin);
    if (cinError) throw badRequest(cinError, 'INVALID_CIN');

    const clientRow = await fetchClientByCin(req.params.cin);
    if (!clientRow) throw notFound('Client not found in database.', 'CLIENT_NOT_FOUND');

    const policiesResult = await query(
      `SELECT * FROM insurance_policies
       WHERE client_id = $1
       ORDER BY valid_until DESC`,
      [clientRow.id],
    );
    const policies = policiesResult.rows.map(policyRecord);

    res.json({
      client: publicClient(clientRow, { includeProfile: true }),
      policies,
      policyStatus: derivePolicyStatus(policies),
    });
  }),
);

insuranceRouter.get(
  '/summary',
  asyncHandler(async (req, res) => {
    const statsResult = await query(
      `SELECT
        (SELECT count(*)::int FROM insurance_policies WHERE status = 'active' AND valid_until >= CURRENT_DATE) AS active_policies,
        (SELECT count(*)::int FROM insurance_requests
          WHERE status IN ('submitted', 'documents_verified', 'under_review', 'manual_review',
            'pending_evaluation', 'evaluating', 'pending_supervisor')) AS pending_requests,
        (SELECT count(*)::int FROM insurance_requests WHERE created_at::date = CURRENT_DATE) AS new_today,
        (SELECT count(*)::int FROM clients) AS total_clients`,
    );
    const stats = statsResult.rows[0];

    const requestsResult = await query(
      `SELECT ir.*, c.cin AS client_cin, c.first_name AS client_first_name, c.last_name AS client_last_name,
              u.full_name AS agent_name
       FROM insurance_requests ir
       JOIN clients c ON c.id = ir.client_id
       JOIN users u ON u.id = ir.agent_user_id
       ORDER BY ir.created_at DESC
       LIMIT 8`,
    );

    res.json({
      stats: {
        activePolicies: Number(stats.active_policies),
        pendingRequests: Number(stats.pending_requests),
        newToday: Number(stats.new_today),
        totalClients: Number(stats.total_clients),
      },
      recentRequests: requestsResult.rows.map(insuranceSummary),
    });
  }),
);

insuranceRouter.get(
  '/requests',
  asyncHandler(async (req, res) => {
    const result = await query(
      `SELECT ir.*, c.cin AS client_cin, c.first_name AS client_first_name, c.last_name AS client_last_name,
              u.full_name AS agent_name
       FROM insurance_requests ir
       JOIN clients c ON c.id = ir.client_id
       JOIN users u ON u.id = ir.agent_user_id
       ORDER BY ir.created_at DESC
       LIMIT 40`,
    );
    res.json({ requests: result.rows.map(insuranceSummary) });
  }),
);

insuranceRouter.get(
  '/requests/:id',
  asyncHandler(async (req, res) => {
    const id = parseInteger(req.params.id);
    if (!id) throw badRequest('Invalid request id.', 'INVALID_ID');
    const request = await fetchInsuranceDetail({ query }, id);
    if (!request) throw notFound('Insurance request not found.');
    res.json({ request });
  }),
);

insuranceRouter.post(
  '/requests',
  uploadInsuranceDocuments,
  asyncHandler(async (req, res) => {
    let committed = false;
    try {
      const payload = readPayloadField(req.body?.payload);
      const clientId = parseInteger(payload.clientId);
      const insuranceType = payload.insuranceType;

      if (!clientId) throw badRequest('Select a valid client.', 'INVALID_CLIENT');
      if (!INSURANCE_TYPES.includes(insuranceType)) {
        throw badRequest('Select a valid insurance type.', 'INVALID_INSURANCE_TYPE');
      }

      const clientResult = await query(
        `SELECT id, cin, first_name, last_name, phone, account_number, balance, profile_data
         FROM clients WHERE id = $1`,
        [clientId],
      );
      const clientRow = clientResult.rows[0];
      if (!clientRow) throw notFound('Client not found in database.', 'CLIENT_NOT_FOUND');

      const validation = validateInsuranceData(insuranceType, payload.data ?? {});
      if (!validation.valid) {
        throw badRequest('Please correct the insurance details.', 'VALIDATION_ERROR', {
          fields: validation.errors,
        });
      }

      const slots = INSURANCE_DOCUMENT_SLOTS[insuranceType] ?? [];
      const allowedFields = new Set(slots.map((slot) => slot.slot));
      for (const field of Object.keys(req.files ?? {})) {
        if (!allowedFields.has(field)) {
          throw badRequest('Unexpected document for this insurance type.', 'UNEXPECTED_DOCUMENT');
        }
      }

      const uploaded = await inspectUploads(req.files);
      const ocrDocuments = Array.isArray(payload.documents) ? payload.documents : [];
      const documentInputs = [];

      for (const slotMeta of slots) {
        const meta = uploaded.byField[slotMeta.slot];
        if (!meta) continue;
        const ocr = ocrDocuments.find((doc) => doc?.slot === slotMeta.slot) ?? {};
        documentInputs.push({
          slot: slotMeta.slot,
          fileName: meta.originalName,
          mimeType: meta.mimeType,
          size: meta.sizeBytes,
          text: sanitizeText(ocr.text, 30000),
          confidence: Number(ocr.confidence) || 0,
        });
      }

      const client = publicClient(clientRow, { includeProfile: true });
      const verification = evaluateInsurancePreVerification({
        client,
        insuranceType,
        data: validation.data,
        documents: documentInputs,
        now: new Date(),
      });

      if (!verification.passed) {
        throw unprocessable(
          'Insurance document pre-verification failed. Please review the highlighted checks.',
          'VERIFICATION_FAILED',
          { report: verification },
        );
      }

      const created = await withTransaction(async (db) => {
        const inserted = await db.query(
          `INSERT INTO insurance_requests
            (client_id, agent_user_id, insurance_type, status, data, verification)
           VALUES ($1, $2, $3, 'pending_evaluation', $4::jsonb, $5::jsonb)
           RETURNING id`,
          [
            clientId,
            req.session.user.id,
            insuranceType,
            JSON.stringify(validation.data),
            JSON.stringify(verification),
          ],
        );
        const requestId = inserted.rows[0].id;

        for (const slotMeta of slots) {
          const entry = uploaded.byField[slotMeta.slot];
          if (!entry) continue;
          const ocr = ocrDocuments.find((doc) => doc?.slot === slotMeta.slot) ?? {};
          const docReport = verification.documents.find((doc) => doc.slot === slotMeta.slot) ?? {};
          await db.query(
            `INSERT INTO documents
              (document_type, original_name, stored_name, mime_type, size_bytes, sha256,
               ocr_text, ocr_confidence, verification, insurance_request_id)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10)`,
            [
              slotMeta.slot,
              entry.originalName,
              entry.storedName,
              entry.mimeType,
              entry.sizeBytes,
              entry.sha256,
              sanitizeText(ocr.text, 30000),
              Number(ocr.confidence) || 0,
              JSON.stringify(docReport),
              requestId,
            ],
          );
        }

        const request = await fetchInsuranceDetail(db, requestId);
        return { request, policy: null };
      });

      committed = true;
      res.status(201).json(created);
    } finally {
      if (!committed) await cleanupFiles(req.files);
    }
  }),
);
