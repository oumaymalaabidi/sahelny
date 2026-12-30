import multer from 'multer';
import { HttpError, forbidden, unauthorized } from './errors.js';

export function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

export function requireAuth(req, res, next) {
  if (!req.session?.user) return next(unauthorized());
  return next();
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.session?.user) return next(unauthorized());
    if (!roles.includes(req.session.user.role)) return next(forbidden());
    return next();
  };
}

export function requireClientOwnership(req, res, next) {
  if (!req.session?.user) return next(unauthorized());
  if (req.session.user.role !== 'client' || !req.session.user.clientId) {
    return next(forbidden());
  }
  return next();
}

export function apiNotFound(req, res, next) {
  next(new HttpError(404, 'NOT_FOUND', 'API endpoint not found.'));
}

export function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);

  if (error instanceof multer.MulterError) {
    const message =
      error.code === 'LIMIT_FILE_SIZE'
        ? 'File is too large.'
        : error.code === 'LIMIT_UNEXPECTED_FILE'
          ? 'Unexpected upload field.'
          : 'File upload failed.';
    return res.status(400).json({ error: { code: error.code, message } });
  }

  if (error instanceof HttpError) {
    return res.status(error.status).json({
      error: {
        code: error.code,
        message: error.message,
        ...(error.meta !== undefined ? { meta: error.meta } : {}),
      },
    });
  }

  if (error?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { code: 'INVALID_JSON', message: 'Invalid JSON body.' } });
  }

  console.error('Unhandled API error:', error);
  return res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'Something went wrong. Please try again.',
    },
  });
}
