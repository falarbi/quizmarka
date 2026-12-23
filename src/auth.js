// Lecturer sign-in with Google. No passwords and no emails to send.
// Needs GOOGLE_CLIENT_ID (public, set in wrangler.toml). While it is empty, sign-in stays hidden
// and anyone can create a quiz. Once it is set, only signed-in lecturers can.

const DAY = 24 * 60 * 60 * 1000;
const SESSION_DAYS = 30;
const CERTS = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers },
  });
const fail = (message, status = 400) => json({ error: message }, status);

export const signInReady = (env) => !!env.GOOGLE_CLIENT_ID;

async function sha256(text) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const randomHex = (bytes) =>
  [...crypto.getRandomValues(new Uint8Array(bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');

const cookie = (value, maxAge) => `qm_session=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
const readToken = (request) => /(?:^|;\s*)qm_session=([0-9a-f]{64})(?:;|$)/.exec(request.headers.get('cookie') || '')?.[1];

// The signed-in lecturer's email, or null.
export async function signedInEmail(request, env) {
  const token = readToken(request);
  if (!token) return null;
  const row = await env.DB.prepare('SELECT email FROM sessions WHERE token_hash = ? AND expires_at > ?')
    .bind(await sha256(token), Date.now())
    .first();
  return row ? row.email : null;
}

const fromBase64Url = (text) =>
  Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const decodePart = (text) => JSON.parse(new TextDecoder().decode(fromBase64Url(text)));

// Returns the verified email in a Google ID token, or null. `keys` is Google's public key list.
export async function verifyGoogle(token, clientId, keys, now = Date.now()) {
  try {
    const [head, body, signature, extra] = String(token).split('.');
    if (!signature || extra !== undefined) return null;
    const { alg, kid } = decodePart(head);
    const jwk = keys.find((k) => k.kid === kid);
    if (alg !== 'RS256' || !jwk) return null;
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const genuine = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5', key, fromBase64Url(signature), new TextEncoder().encode(`${head}.${body}`));
    if (!genuine) return null;
    const claims = decodePart(body);
    if (!ISSUERS.includes(claims.iss) || claims.aud !== clientId) return null;
    if (!(claims.exp * 1000 > now) || claims.email_verified !== true) return null;
    return String(claims.email || '').toLowerCase() || null;
  } catch {
    return null;
  }
}

// Handles /api/auth/*. `body` is the parsed JSON for POST requests.
export async function handleAuth(request, env, action, body) {
  const method = request.method;

  if (action === 'me' && method === 'GET') {
    const available = signInReady(env);
    return json({ available, clientId: available ? env.GOOGLE_CLIENT_ID : null, email: await signedInEmail(request, env) });
  }

  if (action === 'sign-out' && method === 'POST') {
    const token = readToken(request);
    if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
    return json({ email: null }, 200, { 'set-cookie': cookie('', 0) });
  }

  if (action === 'google' && method === 'POST') {
    if (!signInReady(env)) return fail('Sign-in is not set up yet.', 503);
    // Another website cannot send this content type here, so it cannot sign you in as someone else.
    if (!(request.headers.get('content-type') || '').startsWith('application/json')) return fail('Bad request.');
    const res = await fetch(env.GOOGLE_CERTS_URL || CERTS);
    if (!res.ok) return fail('Could not reach Google. Try again.', 502);
    const email = await verifyGoogle(body.credential, env.GOOGLE_CLIENT_ID, (await res.json()).keys);
    if (!email) return fail('Google sign-in did not work. Try again.', 401);
    const token = randomHex(32);
    const now = Date.now();
    await env.DB.batch([
      env.DB.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now),
      env.DB.prepare('INSERT INTO sessions (token_hash, email, expires_at) VALUES (?,?,?)')
        .bind(await sha256(token), email, now + SESSION_DAYS * DAY),
    ]);
    return json({ email }, 200, { 'set-cookie': cookie(token, SESSION_DAYS * 24 * 60 * 60) });
  }

  return fail('Not found.', 404);
}
