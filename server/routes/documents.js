import fs from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import { config } from '../config.js';
import { query } from '../db.js';
import { forbidden, notFound } from '../errors.js';
import { asyncHandler, requireAuth } from '../middleware.js';
import { parseInteger } from '../../shared/validators.js';

export const documentsRouter = Router();

documentsRouter.use(requireAuth);

documentsRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = parseInteger(req.params.id);
    if (!id) throw notFound('Document not found.');

    const result = await query(
      `SELECT d.*, lr.client_id AS loan_client_id, ir.client_id AS insurance_client_id
       FROM documents d
       LEFT JOIN loan_requests lr ON lr.id = d.loan_request_id
       LEFT JOIN insurance_requests ir ON ir.id = d.insurance_request_id
       WHERE d.id = $1`,
      [id],
    );
    const document = result.rows[0];
    if (!document) throw notFound('Document not found.');

    const user = req.session.user;
    const isOwner =
      user.role === 'client' &&
      user.clientId &&
      (user.clientId === document.loan_client_id || user.clientId === document.insurance_client_id);
    const isBankDocument = user.role === 'bank_agent' && document.loan_request_id;
    const isInsuranceDocument = user.role === 'insurance_agent' && document.insurance_request_id;
    const isSupervisor = user.role === 'supervisor';

    if (!isOwner && !isBankDocument && !isInsuranceDocument && !isSupervisor) {
      throw forbidden('You do not have access to this document.');
    }

    if (path.basename(document.stored_name) !== document.stored_name) {
      throw notFound('Document not found.');
    }
    const absolutePath = path.join(config.uploadsDir, document.stored_name);

    try {
      await fs.access(absolutePath);
    } catch {
      throw notFound('Stored document file is missing.');
    }

    const fallbackName = String(document.original_name || 'document')
      .replace(/[^\x20-\x7E]/g, '_')
      .replace(/["\\]/g, '_');
    res.setHeader('Content-Type', document.mime_type);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${fallbackName}"; filename*=UTF-8''${encodeURIComponent(document.original_name)}`,
    );
    res.sendFile(absolutePath);
  }),
);
