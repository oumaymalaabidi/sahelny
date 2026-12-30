import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import path from 'node:path';
import multer from 'multer';
import { config } from '../config.js';
import { badRequest } from '../errors.js';
import { validateUploadFile } from '../../shared/validators.js';

fs.mkdirSync(config.uploadsDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, callback) => callback(null, config.uploadsDir),
  filename: (req, file, callback) => {
    const extension = path.extname(file.originalname || '').toLowerCase();
    callback(null, `${randomUUID()}${extension}`);
  },
});

function basicFileFilter(req, file, callback) {
  const extension = path.extname(file.originalname || '').toLowerCase();
  const allowedExtensions = ['.pdf', '.jpg', '.jpeg', '.png'];
  const allowedMime = ['application/pdf', 'image/jpeg', 'image/png'];
  if (!allowedExtensions.includes(extension)) {
    return callback(badRequest('Only PDF, JPG, and PNG documents are accepted.', 'INVALID_FILE_TYPE'));
  }
  if (file.mimetype && !allowedMime.includes(file.mimetype)) {
    return callback(badRequest('Only PDF, JPG, and PNG documents are accepted.', 'INVALID_FILE_TYPE'));
  }
  return callback(null, true);
}

const uploader = multer({
  storage,
  fileFilter: basicFileFilter,
  limits: {
    fileSize: config.maxUploadMb * 1024 * 1024,
    files: 4,
    fields: 8,
    fieldSize: 2 * 1024 * 1024,
  },
});

export const uploadBankDocuments = uploader.fields([
  { name: 'salary_slip', maxCount: 1 },
  { name: 'loan_contract', maxCount: 1 },
]);

export const uploadInsuranceDocuments = uploader.fields([
  { name: 'carte_grise', maxCount: 1 },
  { name: 'prior_attestation', maxCount: 1 },
  { name: 'health_document', maxCount: 1 },
  { name: 'work_contract', maxCount: 1 },
]);

export function flattenFiles(files) {
  if (!files) return [];
  return Object.values(files).flat().filter(Boolean);
}

export async function cleanupFiles(files) {
  const list = Array.isArray(files) ? files : flattenFiles(files);
  await Promise.all(
    list.map(async (file) => {
      if (!file?.path) return;
      try {
        await fsPromises.unlink(file.path);
      } catch (error) {
        if (error.code !== 'ENOENT') console.error('Could not remove upload:', error.message);
      }
    }),
  );
}

function detectSignature(buffer) {
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString('latin1') === '%PDF-') {
    return { extension: '.pdf', mimeType: 'application/pdf' };
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { extension: '.jpg', mimeType: 'image/jpeg' };
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { extension: '.png', mimeType: 'image/png' };
  }
  return null;
}

export async function inspectUploads(files) {
  const entries = [];
  try {
    for (const [field, fileList] of Object.entries(files || {})) {
      for (const file of fileList || []) {
        const validationError = validateUploadFile(
          { name: file.originalname, size: file.size, type: file.mimetype },
          config.maxUploadMb,
        );
        if (validationError) {
          throw badRequest(validationError, 'INVALID_FILE');
        }

        const buffer = await fsPromises.readFile(file.path);
        const signature = detectSignature(buffer);
        const declaredExtension = path.extname(file.originalname || '').toLowerCase();
        const compatible =
          signature &&
          ((declaredExtension === '.pdf' && signature.extension === '.pdf') ||
            (['.jpg', '.jpeg'].includes(declaredExtension) && signature.extension === '.jpg') ||
            (declaredExtension === '.png' && signature.extension === '.png'));

        if (!compatible) {
          throw badRequest(
            'The uploaded file content does not match its file type.',
            'INVALID_FILE_SIGNATURE',
          );
        }

        entries.push({
          field,
          storedName: file.filename,
          storedPath: file.path,
          originalName: file.originalname,
          mimeType: signature.mimeType,
          sizeBytes: file.size,
          sha256: createHash('sha256').update(buffer).digest('hex'),
        });
      }
    }
  } catch (error) {
    await cleanupFiles(files);
    throw error;
  }

  const byField = {};
  for (const entry of entries) {
    byField[entry.field] = entry;
  }
  return { entries, byField };
}

export function firstFile(files, field) {
  const list = files?.[field];
  return Array.isArray(list) && list.length ? list[0] : null;
}

export function readPayloadField(raw) {
  try {
    const value = JSON.parse(raw || '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error('not an object');
    }
    return value;
  } catch {
    throw badRequest('Invalid request payload.', 'INVALID_PAYLOAD');
  }
}
