import { isIP } from 'node:net';
import { BadRequestError } from '../errors.js';

// Codes and ranges as in Uptime Kuma: `200-299`, `200-299, 301`, `204`.
export const ACCEPTED_STATUS = /^\d{3}(-\d{3})?(\s*,\s*\d{3}(-\d{3})?)*$/;
const DEFAULT_ACCEPTED_STATUS = '200-299';

// RFC 1123 host names. Nothing may start with "-": the ping target ends up as an argument of the
// ping command, where it would be read as an option.
const HOSTNAME =
  /^(?=.{1,253}\.?$)[A-Za-z0-9_](?:[A-Za-z0-9_-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9_](?:[A-Za-z0-9_-]{0,61}[A-Za-z0-9])?)*\.?$/;

const invalid = (message) => new BadRequestError('VALIDATION_FAILED', message);

/** @param {string} host */
export function isHost(host) {
  return isIP(host) !== 0 || HOSTNAME.test(host);
}

/**
 * @param {string} spec e.g. `200-299, 301`
 * @param {number} code
 */
export function statusAccepted(spec, code) {
  return spec.split(',').some((part) => {
    const [from, to = from] = part.trim().split('-').map(Number);
    return code >= from && code <= to;
  });
}

/**
 * What the JSON schema cannot say: the target per type, the port, and that a check must end
 * before the next one is due.
 *
 * @param {object} body A request body that passed `monitorBodySchema`.
 * @returns {object} The monitor settings as they are stored.
 */
export function normalizeMonitor(body) {
  const name = body.name.trim();
  const target = body.target.trim();
  if (!name) throw invalid('Name is empty.');

  if (body.type === 'http') {
    let url;
    try {
      url = new URL(target);
    } catch {
      throw invalid('URL is not valid.');
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw invalid('URL must start with http:// or https://.');
    }
  } else if (!isHost(target)) {
    throw invalid('Hostname is not valid.');
  }

  if (body.type === 'tcp' && !body.port) throw invalid('Port is missing.');
  if (body.timeoutS > body.intervalS) {
    throw invalid('Timeout must not be longer than the check interval.');
  }

  const acceptedStatus = (body.acceptedStatus ?? '').trim() || DEFAULT_ACCEPTED_STATUS;
  if (body.type === 'http' && !ACCEPTED_STATUS.test(acceptedStatus)) {
    throw invalid('Accepted status codes must look like "200-299" or "200-299, 301".');
  }

  return {
    name,
    type: body.type,
    target,
    port: body.type === 'tcp' ? body.port : null,
    intervalS: body.intervalS,
    retryIntervalS: body.retryIntervalS,
    maxRetries: body.maxRetries,
    timeoutS: body.timeoutS,
    acceptedStatus: body.type === 'http' ? acceptedStatus : DEFAULT_ACCEPTED_STATUS,
  };
}
