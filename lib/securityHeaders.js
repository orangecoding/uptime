// Sent on every response, API and UI alike. The UI is a same-origin bundle without inline scripts
// or styles; data: is only for the grain textures of the sign-in page.
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const HEADERS = {
  'content-security-policy': CONTENT_SECURITY_POLICY,
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()',
};

export async function securityHeaders(req, reply, payload) {
  reply.headers(HEADERS);
  if (req.url.startsWith('/api/')) {
    reply.header('cache-control', 'no-store');
  }
  return payload;
}
