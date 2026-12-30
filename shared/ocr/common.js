import { validateUploadFile } from '../validators.js';
import { cinPresent, nameMatch } from './normalize.js';

export const OCR_CONFIG = Object.freeze({
  minConfidence: 55,
  minTextLength: 60,
  salaryFreshDays: 90,
});

export function makeCheck({ id, label, status, detail, mandatory = true }) {
  return {
    id,
    label,
    status,
    detail: detail || '',
    mandatory: Boolean(mandatory),
  };
}

export function safeConfidence(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n * 10) / 10));
}

export function baseDocumentChecks({ document, client }) {
  const checks = [];
  const file = document
    ? {
        name: document.fileName,
        size: document.size,
        type: document.mimeType,
      }
    : null;
  const fileError = validateUploadFile(file);

  checks.push(
    makeCheck({
      id: 'file_present',
      label: 'Document uploaded',
      status: document ? 'pass' : 'fail',
      detail: document ? document.fileName || 'Document attached' : 'No document attached.',
    }),
  );

  checks.push(
    makeCheck({
      id: 'file_format',
      label: 'Accepted format and size',
      status: fileError ? 'fail' : 'pass',
      detail: fileError || 'PDF, JPG, or PNG under the size limit.',
    }),
  );

  const confidence = safeConfidence(document?.confidence);
  const text = String(document?.text ?? '');
  const qualityPass = confidence >= OCR_CONFIG.minConfidence && text.trim().length >= OCR_CONFIG.minTextLength;

  checks.push(
    makeCheck({
      id: 'ocr_quality',
      label: 'OCR text quality',
      status: qualityPass ? 'pass' : 'fail',
      detail: qualityPass
        ? `Confidence ${confidence.toFixed(1)}% with readable text.`
        : `Confidence ${confidence.toFixed(1)}%. Upload a sharper scan or photo.`,
    }),
  );

  const cinOk = cinPresent(text, client?.cin);
  checks.push(
    makeCheck({
      id: 'cin_match',
      label: 'Client CIN found in document',
      status: cinOk ? 'pass' : 'fail',
      detail: cinOk
        ? `CIN ${client?.cin} found in the document.`
        : `CIN ${client?.cin ?? '—'} was not found in the extracted text.`,
    }),
  );

  const names = nameMatch(text, client?.firstName, client?.lastName);
  checks.push(
    makeCheck({
      id: 'last_name_match',
      label: 'Client last name found',
      status: names.lastName ? 'pass' : 'fail',
      detail: names.lastName
        ? `Matched "${client?.lastName}".`
        : `Could not match "${client?.lastName ?? '—'}" in the document.`,
    }),
  );

  checks.push(
    makeCheck({
      id: 'first_name_match',
      label: 'Client first name found',
      status: names.firstName ? 'pass' : 'warn',
      detail: names.firstName
        ? `Matched "${client?.firstName}".`
        : `Could not match "${client?.firstName ?? '—'}"; verify manually.`,
      mandatory: false,
    }),
  );

  return checks;
}

export function missingDocumentEntry({ slot, label }) {
  return {
    slot,
    label,
    docType: slot,
    fileName: null,
    confidence: 0,
    text: '',
    checks: [
      makeCheck({
        id: 'file_present',
        label: 'Document uploaded',
        status: 'fail',
        detail: `${label} is required.`,
      }),
    ],
    extracted: {},
  };
}

export function summarizeDocumentChecks(documents) {
  const checks = documents.flatMap((doc) => doc.checks || []);
  const mandatory = checks.filter((check) => check.mandatory);
  const mandatoryFailed = mandatory.filter((check) => check.status === 'fail').length;
  const mandatoryPassed = mandatory.filter((check) => check.status === 'pass').length;
  const warnings = checks.filter((check) => check.status === 'warn').length;
  return {
    passed: mandatoryFailed === 0,
    summary: {
      totalChecks: checks.length,
      mandatoryPassed,
      mandatoryFailed,
      warnings,
    },
  };
}

export function documentEntry({ slot, label, docType, document, checks, extracted }) {
  return {
    slot,
    label,
    docType,
    fileName: document?.fileName ?? null,
    confidence: safeConfidence(document?.confidence),
    text: String(document?.text ?? ''),
    checks,
    extracted: extracted || {},
  };
}
