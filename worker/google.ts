/**
 * Verify a Google Sign-In ID token (a JWT signed by Google, RS256) with
 * WebCrypto. Google's public keys are fetched from its JWKS endpoint and kept
 * for as long as Google's Cache-Control says.
 */
const CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];

export interface GoogleProfile { sub: string; email: string; name: string }

interface Jwk { kid: string; kty: string; n: string; e: string; alg?: string }

let certs: { keys: Jwk[]; until: number } | null = null;

async function googleKeys(force = false): Promise<Jwk[]> {
  if (!force && certs && certs.until > Date.now()) return certs.keys;
  const res = await fetch(CERTS_URL);
  if (!res.ok) throw new Error('google certs ' + res.status);
  const age = Number(/max-age=(\d+)/.exec(res.headers.get('Cache-Control') || '')?.[1] || 3600);
  const body = (await res.json()) as { keys: Jwk[] };
  certs = { keys: body.keys, until: Date.now() + Math.min(age, 86400) * 1000 };
  return certs.keys;
}

function b64url(s: string): Uint8Array<ArrayBuffer> {
  const p = s.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(p + '='.repeat((4 - (p.length % 4)) % 4)), (c) => c.charCodeAt(0));
}
const json = (s: string) => JSON.parse(new TextDecoder().decode(b64url(s)));

/** The verified profile, or null if the token is not a valid one for this app. */
export async function verifyGoogleToken(token: string, clientId: string): Promise<GoogleProfile | null> {
  const parts = String(token).split('.');
  if (parts.length !== 3 || !clientId) return null;
  let header: { alg?: string; kid?: string };
  let payload: { iss?: string; aud?: string; exp?: number; sub?: string; email?: string; email_verified?: boolean | string; name?: string };
  try { header = json(parts[0]); payload = json(parts[1]); } catch { return null; }
  if (header.alg !== 'RS256' || !header.kid) return null;

  let jwk = (await googleKeys()).find((k) => k.kid === header.kid);
  if (!jwk) jwk = (await googleKeys(true)).find((k) => k.kid === header.kid); // keys rotated
  if (!jwk) return null;
  const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64url(parts[2]), new TextEncoder().encode(parts[0] + '.' + parts[1]));
  if (!ok) return null;

  if (!ISSUERS.includes(payload.iss || '') || payload.aud !== clientId) return null;
  if (!payload.exp || payload.exp * 1000 < Date.now() - 60_000) return null;
  if (!payload.sub || !payload.email || !(payload.email_verified === true || payload.email_verified === 'true')) return null;
  return { sub: payload.sub, email: payload.email.toLowerCase(), name: payload.name || payload.email.split('@')[0] };
}
