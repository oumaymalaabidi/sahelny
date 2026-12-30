export class HttpError extends Error {
  constructor(status, code, message, meta = undefined) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.meta = meta;
  }
}

export function badRequest(message, code = 'BAD_REQUEST', meta) {
  return new HttpError(400, code, message, meta);
}

export function unauthorized(message = 'Authentication required.') {
  return new HttpError(401, 'UNAUTHORIZED', message);
}

export function forbidden(message = 'You do not have permission to perform this action.') {
  return new HttpError(403, 'FORBIDDEN', message);
}

export function notFound(message = 'Resource not found.', code = 'NOT_FOUND') {
  return new HttpError(404, code, message);
}

export function unprocessable(message, code = 'UNPROCESSABLE', meta) {
  return new HttpError(422, code, message, meta);
}
