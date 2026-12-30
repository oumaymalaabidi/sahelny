import { Router } from 'express';
import { formatTND } from '../../shared/finance.js';
import { evaluateLoanPreVerification } from '../../shared/ocr/loan-rules.js';
import {
  parseInteger,
  parseMoney,
  sanitizeText,
  validateCin,
  validateLoanInput,
} from '../../shared/validators.js';
import { query, withTransaction } from '../db.js';
import { HttpError, badRequest, notFound, unprocessable } from '../errors.js';
import { asyncHandler, requireRole } from '../middleware.js';
import { documentRecord, eventRecord, iso, loanSummary, publicClient, ragEvaluationRecord, supervisorDecisionRecord, transactionRecord } from '../serializers.js';
import {
  cleanupFiles,
  inspectUploads,
  readPayloadField,
  uploadBankDocuments,
} from '../services/uploads.js';

export const bankRouter = Router();

bankRouter.use(requireRole('bank_agent'));

function round3(value) {
  return Math.round((Number(value) + Number.EPSILON) * 1000) / 1000;
}

async function fetchClientByCin(cin) {
  const result = await query(
    `SELECT id, cin, first_name, last_name, phone, account_number, balance
     FROM clients WHERE cin = $1`,
    [cin],
  );
  return result.rows[0] ?? null;
}

async function fetchLoanDetail(db, loanId) {
  const result = await db.query(
    `SELECT lr.*,
            c.cin AS client_cin,
            c.first_name AS client_first_name,
            c.last_name AS client_last_name,
            c.phone,
            c.account_number,
            c.balance,
            u.full_name AS agent_name
     FROM loan_requests lr
     JOIN clients c ON c.id = lr.client_id
     JOIN users u ON u.id = lr.agent_user_id
     WHERE lr.id = $1`,
    [loanId],
  );
  const row = result.rows[0];
  if (!row) return null;

  const events = await db.query(
    `SELECT * FROM pipeline_events WHERE loan_request_id = $1 ORDER BY id`,
    [loanId],
  );
  const docs = await db.query(
    `SELECT * FROM documents WHERE loan_request_id = $1 ORDER BY id`,
    [loanId],
  );
  const evaluation = await db.query(
    `SELECT * FROM rag_evaluations WHERE loan_request_id = $1 ORDER BY id DESC LIMIT 1`,
    [loanId],
  );
  const decisions = await db.query(
    `SELECT sd.*, u.full_name AS supervisor_name
     FROM supervisor_decisions sd
     JOIN users u ON u.id = sd.supervisor_user_id
     WHERE sd.loan_request_id = $1
     ORDER BY sd.id`,
    [loanId],
  );

  return {
    ...loanSummary(row),
    client: publicClient({
      id: row.client_id,
      cin: row.client_cin,
      first_name: row.client_first_name,
      last_name: row.client_last_name,
      phone: row.phone,
      account_number: row.account_number,
      balance: row.balance,
    }),
    verification: row.verification ?? {},
    ragEvaluation: evaluation.rows[0] ? ragEvaluationRecord(evaluation.rows[0]) : null,
    supervisorDecisions: decisions.rows.map(supervisorDecisionRecord),
    events: events.rows.map(eventRecord),
    documents: docs.rows.map((document) => documentRecord(document)),
  };
}

bankRouter.get(
  '/clients/:cin',
  asyncHandler(async (req, res) => {
    const { cin } = req.params;
    const cinError = validateCin(cin);
    if (cinError) throw badRequest(cinError, 'INVALID_CIN');

    const client = await fetchClientByCin(cin);
    if (!client) throw notFound('Client not found in database.', 'CLIENT_NOT_FOUND');

    res.json({ client: publicClient(client) });
  }),
);

bankRouter.get(
  '/summary',
  asyncHandler(async (req, res) => {
    const statsResult = await query(
      `SELECT
        (SELECT count(*)::int FROM bank_transactions WHERE created_at::date = CURRENT_DATE) AS today_operations,
        (SELECT COALESCE(sum(amount), 0) FROM bank_transactions WHERE created_at::date = CURRENT_DATE) AS today_volume,
        (SELECT count(*)::int FROM loan_requests
          WHERE status IN ('submitted', 'documents_verified', 'under_review', 'manual_review',
            'pending_evaluation', 'evaluating', 'pending_supervisor')) AS pending_loans,
        (SELECT count(*)::int FROM clients) AS total_clients`,
    );
    const stats = statsResult.rows[0];

    const transactionsResult = await query(
      `SELECT t.*, c.cin AS client_cin, c.first_name AS client_first_name, c.last_name AS client_last_name,
              u.full_name AS agent_name
       FROM bank_transactions t
       JOIN clients c ON c.id = t.client_id
       JOIN users u ON u.id = t.agent_user_id
       ORDER BY t.created_at DESC
       LIMIT 8`,
    );

    const loansResult = await query(
      `SELECT lr.*, c.cin AS client_cin, c.first_name AS client_first_name, c.last_name AS client_last_name,
              u.full_name AS agent_name
       FROM loan_requests lr
       JOIN clients c ON c.id = lr.client_id
       JOIN users u ON u.id = lr.agent_user_id
       ORDER BY lr.created_at DESC
       LIMIT 6`,
    );

    res.json({
      stats: {
        todayOperations: Number(stats.today_operations),
        todayVolume: Number(stats.today_volume),
        pendingLoans: Number(stats.pending_loans),
        totalClients: Number(stats.total_clients),
      },
      recentTransactions: transactionsResult.rows.map(transactionRecord),
      recentLoans: loansResult.rows.map(loanSummary),
    });
  }),
);

bankRouter.post(
  '/transactions',
  asyncHandler(async (req, res) => {
    const { clientId, type, amount: rawAmount } = req.body ?? {};
    const parsedClientId = parseInteger(clientId);
    const amount = parseMoney(rawAmount);

    if (!parsedClientId) throw badRequest('Select a valid client.', 'INVALID_CLIENT');
    if (!['withdraw', 'deposit'].includes(type)) {
      throw badRequest('Operation type must be withdraw or deposit.', 'INVALID_OPERATION');
    }
    if (amount === null || amount <= 0) {
      throw badRequest('Enter a valid amount greater than 0 (maximum 3 decimals).', 'INVALID_AMOUNT');
    }
    if (amount > 99999999.999) {
      throw badRequest('Amount is too large.', 'AMOUNT_TOO_LARGE');
    }

    const result = await withTransaction(async (db) => {
      const clientResult = await db.query(
        `SELECT id, cin, first_name, last_name, phone, account_number, balance
         FROM clients WHERE id = $1 FOR UPDATE`,
        [parsedClientId],
      );
      const client = clientResult.rows[0];
      if (!client) throw notFound('Client not found in database.', 'CLIENT_NOT_FOUND');

      const balance = Number(client.balance);
      if (type === 'withdraw' && amount > balance) {
        throw new HttpError(
          400,
          'INSUFFICIENT_BALANCE',
          `Insufficient balance. Maximum available: ${formatTND(balance)}.`,
          { balance },
        );
      }

      const balanceExpression = type === 'withdraw' ? 'balance - $1' : 'balance + $1';
      const updated = await db.query(
        `UPDATE clients
         SET balance = ${balanceExpression}
         WHERE id = $2
         RETURNING balance`,
        [amount.toFixed(3), parsedClientId],
      );
      const newBalance = Number(updated.rows[0].balance);

      const transactionResult = await db.query(
        `INSERT INTO bank_transactions
          (client_id, agent_user_id, type, amount, balance_after)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [parsedClientId, req.session.user.id, type, amount.toFixed(3), newBalance],
      );

      return {
        transaction: transactionResult.rows[0],
        client: { ...client, balance: newBalance },
      };
    });

    res.status(201).json({
      transaction: transactionRecord({
        ...result.transaction,
        client_cin: result.client.cin,
        client_first_name: result.client.first_name,
        client_last_name: result.client.last_name,
        agent_name: req.session.user.fullName,
      }),
      client: publicClient(result.client),
    });
  }),
);

bankRouter.get(
  '/loans',
  asyncHandler(async (req, res) => {
    const result = await query(
      `SELECT lr.*, c.cin AS client_cin, c.first_name AS client_first_name, c.last_name AS client_last_name,
              u.full_name AS agent_name
       FROM loan_requests lr
       JOIN clients c ON c.id = lr.client_id
       JOIN users u ON u.id = lr.agent_user_id
       ORDER BY lr.created_at DESC
       LIMIT 40`,
    );
    res.json({ loans: result.rows.map(loanSummary) });
  }),
);

bankRouter.get(
  '/loans/:id',
  asyncHandler(async (req, res) => {
    const id = parseInteger(req.params.id);
    if (!id) throw badRequest('Invalid loan id.', 'INVALID_ID');
    const loan = await fetchLoanDetail({ query }, id);
    if (!loan) throw notFound('Loan request not found.');
    res.json({ loan });
  }),
);

bankRouter.post(
  '/loans',
  uploadBankDocuments,
  asyncHandler(async (req, res) => {
    let committed = false;
    try {
      const payload = readPayloadField(req.body?.payload);
      const clientId = parseInteger(payload.clientId);
      if (!clientId) throw badRequest('Select a valid client.', 'INVALID_CLIENT');

      const clientResult = await query(
        `SELECT id, cin, first_name, last_name, phone, account_number, balance
         FROM clients WHERE id = $1`,
        [clientId],
      );
      const clientRow = clientResult.rows[0];
      if (!clientRow) throw notFound('Client not found in database.', 'CLIENT_NOT_FOUND');

      const loanValidation = validateLoanInput(payload);
      if (!loanValidation.valid) {
        throw badRequest('Please correct the loan details.', 'VALIDATION_ERROR', {
          fields: loanValidation.errors,
        });
      }

      const uploaded = await inspectUploads(req.files);
      const filesByField = uploaded.byField;
      const ocrDocuments = Array.isArray(payload.documents) ? payload.documents : [];
      const documentInputs = [];

      for (const slot of ['salary_slip', 'loan_contract']) {
        const meta = filesByField[slot];
        if (!meta) continue;
        const ocr = ocrDocuments.find((doc) => doc?.slot === slot) ?? {};
        documentInputs.push({
          slot,
          fileName: meta.originalName,
          mimeType: meta.mimeType,
          size: meta.sizeBytes,
          text: sanitizeText(ocr.text, 30000),
          confidence: Number(ocr.confidence) || 0,
        });
      }

      const client = publicClient(clientRow);
      const verification = evaluateLoanPreVerification({
        client,
        loan: loanValidation.data,
        documents: documentInputs,
        now: new Date(),
      });

      if (!verification.passed) {
        throw unprocessable(
          'Document pre-verification failed. Please review the highlighted checks.',
          'VERIFICATION_FAILED',
          { report: verification },
        );
      }

      const loan = await withTransaction(async (db) => {
        const inserted = await db.query(
          `INSERT INTO loan_requests
            (client_id, agent_user_id, amount, duration_months, loan_type, status,
             monthly_payment, debt_ratio, verification)
           VALUES ($1, $2, $3, $4, $5, 'pending_evaluation', $6, $7, $8::jsonb)
           RETURNING id`,
          [
            clientId,
            req.session.user.id,
            loanValidation.data.amount,
            loanValidation.data.durationMonths,
            loanValidation.data.loanType,
            verification.affordability?.monthlyPayment ?? null,
            verification.affordability?.debtRatio ?? null,
            JSON.stringify(verification),
          ],
        );
        const loanId = inserted.rows[0].id;

        for (const entry of uploaded.entries) {
          const ocr = ocrDocuments.find((doc) => doc?.slot === entry.field) ?? {};
          const docReport = verification.documents.find((doc) => doc.slot === entry.field) ?? {};
          await db.query(
            `INSERT INTO documents
              (document_type, original_name, stored_name, mime_type, size_bytes, sha256,
               ocr_text, ocr_confidence, verification, loan_request_id)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10)`,
            [
              entry.field,
              entry.originalName,
              entry.storedName,
              entry.mimeType,
              entry.sizeBytes,
              entry.sha256,
              sanitizeText(ocr.text, 30000),
              Number(ocr.confidence) || 0,
              JSON.stringify(docReport),
              loanId,
            ],
          );
        }

        return fetchLoanDetail(db, loanId);
      });

      committed = true;
      res.status(201).json({ loan });
    } finally {
      if (!committed) await cleanupFiles(req.files);
    }
  }),
);

bankRouter.get(
  '/activity',
  asyncHandler(async (req, res) => {
    const transactionsResult = await query(
      `SELECT t.*, c.cin AS client_cin, c.first_name AS client_first_name, c.last_name AS client_last_name,
              u.full_name AS agent_name
       FROM bank_transactions t
       JOIN clients c ON c.id = t.client_id
       JOIN users u ON u.id = t.agent_user_id
       ORDER BY t.created_at DESC
       LIMIT 20`,
    );
    res.json({
      transactions: transactionsResult.rows.map(transactionRecord),
      generatedAt: iso(new Date()),
    });
  }),
);
