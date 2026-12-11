export class HttpError extends Error {
  /**
   * @param {number} statusCode
   * @param {string} code Machine-readable, e.g. `VALIDATION_FAILED`.
   * @param {string} message Shown to the user as is.
   * @param {Record<string, unknown>} [details] Extra fields for the error body.
   */
  constructor(statusCode, code, message, details) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export class BadRequestError extends HttpError {
  constructor(code, message) {
    super(400, code, message);
  }
}

export class UnauthorizedError extends HttpError {
  constructor(code = 'UNAUTHORIZED', message = 'Sign in first.', details) {
    super(401, code, message, details);
  }
}

export class ForbiddenError extends HttpError {
  constructor(code, message, details) {
    super(403, code, message, details);
  }
}

export class NotFoundError extends HttpError {
  constructor(message = 'Not Found') {
    super(404, 'NOT_FOUND', message);
  }
}

/** 403 for every API request from a client that failed to sign in too often. */
export class IpBannedError extends ForbiddenError {
  /** @param {number} until Epoch ms when the ban ends. */
  constructor(until) {
    super('IP_BANNED', 'Too many failed sign-ins. Your IP address is blocked for 48 hours.', {
      until,
    });
  }
}

/**
 * One line for an expected failure of another system: the message and its `cause` chain, e.g.
 * `fetch failed: connect ECONNREFUSED 127.0.0.1:9090`. A stack trace says nothing more here.
 * @param {unknown} err
 */
export function describeError(err) {
  const parts = [];
  let current = err;
  while (current && parts.length < 5) {
    const message = current instanceof Error ? current.message : String(current);
    if (message && !parts.includes(message)) parts.push(message);
    current = current instanceof Error ? current.cause : undefined;
  }
  return parts.join(': ') || 'Unknown error';
}
