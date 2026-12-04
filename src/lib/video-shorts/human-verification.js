import crypto from 'crypto';

export const HUMAN_COOKIE_NAME = 'aut_human_verified';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const CHALLENGE_TTL_MS = 15 * 60 * 1000; // 15 minutes

function getSigningSecret() {
  return (
    process.env.HUMAN_VERIFICATION_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    'all-useful-tools-human-verification-v1'
  );
}

function signPayload(payloadB64) {
  return crypto
    .createHmac('sha256', getSigningSecret())
    .update(payloadB64)
    .digest('base64url');
}

function encodeSignedToken(data) {
  const payloadB64 = Buffer.from(JSON.stringify(data), 'utf-8').toString(
    'base64url'
  );
  const sig = signPayload(payloadB64);
  return `${payloadB64}.${sig}`;
}

function decodeSignedToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [payloadB64, sig] = token.split('.');
  if (!payloadB64 || !sig) return null;

  const expectedSig = signPayload(payloadB64);
  try {
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }
    return JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8'));
  } catch {
    return null;
  }
}

export function isTurnstileConfigured() {
  return Boolean(
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY &&
    process.env.TURNSTILE_SECRET_KEY
  );
}

export function createChallengeToken() {
  return encodeSignedToken({
    type: 'aut_challenge',
    nonce: crypto.randomBytes(16).toString('hex'),
    iat: Date.now(),
  });
}

export function verifyChallengeToken(token) {
  const decoded = decodeSignedToken(token);
  if (!decoded || decoded.type !== 'aut_challenge') return false;
  const age = Date.now() - Number(decoded.iat || 0);
  if (age < 0 || age > CHALLENGE_TTL_MS) return false;
  return true;
}

export function createVerifiedSessionToken() {
  return encodeSignedToken({
    type: 'aut_human_session',
    iat: Date.now(),
    exp: Date.now() + SESSION_TTL_MS,
  });
}

export function verifySessionToken(token) {
  const decoded = decodeSignedToken(token);
  if (!decoded || decoded.type !== 'aut_human_session') return false;
  if (!decoded.exp || Date.now() > Number(decoded.exp)) return false;
  return true;
}

export async function verifyTurnstileWithCloudflare(token, remoteIp = null) {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret || !token) return { success: false, error: 'Missing token.' };

  const form = new URLSearchParams();
  form.append('secret', secret);
  form.append('response', token);
  if (remoteIp) form.append('remoteip', remoteIp);

  const res = await fetch(
    'https://challenges.cloudflare.com/turnstile/v0/siteverify',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    }
  );

  const data = await res.json();
  return {
    success: Boolean(data.success),
    error: data['error-codes']?.join(', ') || null,
  };
}

function parseCookies(cookieHeader) {
  const result = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) result[key] = decodeURIComponent(val);
  }
  return result;
}

export function isHumanVerifiedRequest(request, { forceCheck = false } = {}) {
  if (!forceCheck && process.env.VITEST) {
    return true;
  }

  try {
    const cookieHeader = request.headers.get('cookie') || '';
    const cookies = parseCookies(cookieHeader);
    const sessionToken =
      cookies[HUMAN_COOKIE_NAME] || request.headers.get('x-human-token');
    return verifySessionToken(sessionToken);
  } catch {
    return false;
  }
}
