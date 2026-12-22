// Lecturer sign-in with a 6-digit code sent by email (Brevo). No passwords.
// Needs two Cloudflare secrets: BREVO_API_KEY and SENDER_EMAIL. Without them sign-in stays hidden.

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const CODE_LIFE = 10 * MINUTE;
const SESSION_DAYS = 30;
const MAX_GUESSES = 5;
const LIMITS = { perEmail: 5, perAddress: 20, everyone: 200 }; // codes sent per 24 hours

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers },
  });
const fail = (message, status = 400) => json({ error: message }, status);

export const signInReady = (env) => !!(env.BREVO_API_KEY && env.SENDER_EMAIL);

async function sha256(text) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const randomHex = (bytes) =>
  [...crypto.getRandomValues(new Uint8Array(bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
const randomCode = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0');

export const cleanEmail = (value) => {
  const email = String(value ?? '').trim().toLowerCase();
  return email.length <= 120 && /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(email) ? email : '';
};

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

async function sendCode(env, email, code) {
  const res = await fetch(env.BREVO_URL || 'https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      sender: { name: 'QuizMarka', email: env.SENDER_EMAIL },
      to: [{ email }],
      subject: `${code} is your QuizMarka sign-in code`,
      textContent: `Your QuizMarka sign-in code is ${code}. It works for 10 minutes.\n\nIf you did not ask for it, ignore this email.`,
    }),
  });
  if (!res.ok) console.error('Brevo refused the email', res.status, await res.text());
  return res.ok;
}

// Handles /api/auth/*. `body` is the parsed JSON for POST requests.
export async function handleAuth(request, env, action, body) {
  const method = request.method;

  if (action === 'me' && method === 'GET') {
    return json({ available: signInReady(env), email: await signedInEmail(request, env) });
  }

  if (action === 'sign-out' && method === 'POST') {
    const token = readToken(request);
    if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
    return json({ email: null }, 200, { 'set-cookie': cookie('', 0) });
  }

  if (!signInReady(env)) return fail('Sign-in is not set up yet.', 503);
  const email = cleanEmail(body.email);
  if (!email) return fail('Enter a valid email address.');
  const now = Date.now();

  if (action === 'code' && method === 'POST') {
    const address = await sha256(request.headers.get('cf-connecting-ip') || 'local');
    const sent = await env.DB.prepare(
      `SELECT COUNT(*) AS everyone,
              COALESCE(SUM(email = ?1), 0) AS perEmail,
              COALESCE(SUM(address = ?2), 0) AS perAddress,
              COALESCE(MAX(CASE WHEN email = ?1 THEN sent_at END), 0) AS last
       FROM code_sends WHERE sent_at > ?3`,
    )
      .bind(email, address, now - DAY)
      .first();
    if (now - sent.last < MINUTE) return fail('A code was just sent. Wait a minute before asking again.', 429);
    if (Object.keys(LIMITS).some((k) => sent[k] >= LIMITS[k])) {
      return fail('Too many codes have been requested today. Try again tomorrow.', 429);
    }
    const code = randomCode();
    await env.DB.batch([
      env.DB.prepare('INSERT INTO code_sends (email, address, sent_at) VALUES (?,?,?)').bind(email, address, now),
      env.DB.prepare('INSERT OR REPLACE INTO login_codes (email, code_hash, expires_at, guesses) VALUES (?,?,?,0)')
        .bind(email, await sha256(`${email}:${code}`), now + CODE_LIFE),
      env.DB.prepare('DELETE FROM code_sends WHERE sent_at <= ?').bind(now - DAY),
      env.DB.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now),
    ]);
    if (!(await sendCode(env, email, code))) return fail('The email could not be sent. Try again later.', 502);
    return json({ sent: true });
  }

  if (action === 'verify' && method === 'POST') {
    // Count the guess first, so many guesses sent at once cannot slip past the limit.
    const used = await env.DB.prepare(
      'UPDATE login_codes SET guesses = guesses + 1 WHERE email = ? AND guesses < ? AND expires_at > ?',
    )
      .bind(email, MAX_GUESSES, now)
      .run();
    if (!used.meta.changes) return fail('That code has expired. Ask for a new one.', 401);
    const code = String(body.code ?? '').replace(/\s+/g, '');
    const match = await env.DB.prepare('DELETE FROM login_codes WHERE email = ? AND code_hash = ?')
      .bind(email, await sha256(`${email}:${code}`))
      .run();
    if (!match.meta.changes) return fail('Wrong code. Check the email and try again.', 401);
    const token = randomHex(32);
    await env.DB.prepare('INSERT INTO sessions (token_hash, email, expires_at) VALUES (?,?,?)')
      .bind(await sha256(token), email, now + SESSION_DAYS * DAY)
      .run();
    return json({ email }, 200, { 'set-cookie': cookie(token, SESSION_DAYS * 24 * 60 * 60) });
  }

  return fail('Not found.', 404);
}
