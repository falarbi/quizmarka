import { markAnswers, makeMarker } from './mark.js';
import { editScheme, buildReview, buildCsv, safeParse } from './review.js';
import { validateQuiz } from './validate.js';
import { parseGeo, checkLocation } from './geo.js';
import { parseRoster, nameMatches, normalizeIndex } from './roster.js';
import { handleAuth, signedInEmail, signInReady } from './auth.js';
import { generateQuestions, LEVELS, DIFFICULTIES } from './generate.js';

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
const fail = (message, status = 400) => json({ error: message }, status);

const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const randomId = (n) => {
  const bytes = new Uint8Array(n);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join('');
};

// Compare secrets without leaking where they differ.
const sameSecret = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
};

const GRACE_MS = 60 * 1000; // allow a minute for slow phones before flagging a late submission

// The phone sends running totals, so keep the larger number if messages arrive twice or out of order.
function saveAway(env, attemptId, away) {
  const whole = (v, max) => (Number.isInteger(v) && v > 0 ? Math.min(v, max) : 0);
  return env.DB.prepare(
    'UPDATE attempts SET away_count = MAX(away_count, ?), away_seconds = MAX(away_seconds, ?) WHERE id = ? AND submitted_at IS NULL',
  )
    .bind(whole(away?.count, 999), whole(away?.seconds, 86400), attemptId)
    .run();
}

async function readBody(request) {
  const text = await request.text();
  if (text.length > 300000) throw new Error('Request too large.');
  return JSON.parse(text);
}

// What a student may see: no answers.
function publicQuestions(questions) {
  return questions.map((q) =>
    q.type === 'mcq'
      ? { type: 'mcq', text: q.text, options: q.options, marks: q.marks }
      : { type: 'short', text: q.text, marks: q.marks },
  );
}

async function getQuiz(env, id) {
  return env.DB.prepare('SELECT * FROM quizzes WHERE id = ?').bind(id).first();
}

async function requireAdmin(env, id, key) {
  const quiz = await getQuiz(env, id);
  if (!quiz) return { response: fail('Quiz not found.', 404) };
  if (!sameSecret(quiz.admin_key, key || '')) return { response: fail('Wrong lecturer key.', 403) };
  return { quiz };
}

function attemptView(attempt, quiz) {
  const questions = JSON.parse(quiz.data);
  const deadline = attempt.started_at + quiz.minutes * 60 * 1000;
  const view = {
    attemptId: attempt.id,
    title: quiz.title,
    shuffle: !!quiz.shuffle,
    deadline,
    serverNow: Date.now(),
    submitted: !!attempt.submitted_at,
    questions: publicQuestions(questions),
  };
  if (attempt.submitted_at && quiz.show_score) {
    view.score = attempt.score;
    view.total = attempt.total;
  }
  return view;
}

const DAILY_GENERATIONS = 10; // per lecturer, in any 24 hours

async function generate(request, env, email) {
  const body = await readBody(request);
  const text = String(body.text ?? '').trim();
  const count = body.count;
  // Either notes from slides, or just a topic.
  let topic = null;
  if (body.topic !== undefined) {
    topic = {
      topic: String(body.topic).trim().slice(0, 200),
      level: LEVELS.includes(body.level) ? body.level : LEVELS[0],
      difficulty: DIFFICULTIES.includes(body.difficulty) ? body.difficulty : 'medium',
      note: String(body.note ?? '').trim().slice(0, 300),
    };
    if (topic.topic.length < 3) return fail('Type a topic first.');
  } else if (text.length < 200) return fail('Add your slides or paste more notes first.');
  if (!Number.isInteger(count) || count < 1 || count > 20) return fail('Choose from 1 to 20 questions.');
  const type = ['mcq', 'short', 'mix'].includes(body.type) ? body.type : 'mcq';
  if (!env.AI) return fail('Question generation is not set up yet.', 503);

  const who = email || request.headers.get('cf-connecting-ip') || 'local';
  const now = Date.now();
  // Record the use first (only if under the limit), so many requests at once cannot slip past it.
  const slot = await env.DB.prepare(
    'INSERT INTO ai_uses (who, used_at) SELECT ?1, ?2 WHERE (SELECT COUNT(*) FROM ai_uses WHERE who = ?1 AND used_at > ?3) < ?4',
  )
    .bind(who, now, now - 24 * 60 * 60 * 1000, DAILY_GENERATIONS)
    .run();
  if (!slot.meta.changes) return fail(`You can generate ${DAILY_GENERATIONS} times a day. Try again tomorrow.`, 429);
  const giveBack = () => env.DB.prepare('DELETE FROM ai_uses WHERE who = ? AND used_at = ?').bind(who, now).run();

  try {
    const questions = await generateQuestions(env, { text, topic, type, count: topic ? count + 3 : count });
    if (questions.length) return json({ questions });
    await giveBack();
    return fail('The AI did not return usable questions. Try again, or add more detailed notes.', 502);
  } catch (e) {
    console.error(e);
    await giveBack();
    return /neuron|allocation|4006|3036/i.test(String(e?.message))
      ? fail("Today's free AI allowance is used up. It resets at midnight GMT.", 429)
      : fail('The AI is not answering right now. Try again in a minute.', 502);
  }
}

async function handleApi(request, env, url) {
  const parts = url.pathname.split('/').filter(Boolean); // ['api', ...]
  const method = request.method;
  const key = url.searchParams.get('key') || request.headers.get('x-lecturer-key') || '';

  if (parts[1] === 'auth' && parts.length === 3) {
    return handleAuth(request, env, parts[2], method === 'POST' ? await readBody(request) : {});
  }

  // Draft questions from lecture notes
  if (parts[1] === 'generate' && parts.length === 2 && method === 'POST') {
    const email = await signedInEmail(request, env);
    if (!email && signInReady(env)) return fail('Sign in with Google first.', 401);
    return generate(request, env, email);
  }

  // The signed-in lecturer's quizzes
  if (parts[1] === 'my') {
    const email = await signedInEmail(request, env);
    if (!email) return fail('Sign in first.', 401);
    if (parts[2] === 'quizzes' && method === 'GET') {
      const rows = await env.DB.prepare(
        `SELECT id, title, admin_key AS key, created_at,
                (SELECT COUNT(*) FROM attempts WHERE quiz_id = quizzes.id AND submitted_at IS NOT NULL) AS submitted
         FROM quizzes WHERE owner = ? ORDER BY created_at DESC LIMIT 100`,
      )
        .bind(email)
        .all();
      return json({ quizzes: rows.results || [] });
    }
    // Marks book: every attempt on this lecturer's quizzes. The browser does the adding up.
    if (parts[2] === 'marks' && method === 'GET') {
      const [quizzes, attempts] = await env.DB.batch([
        env.DB.prepare('SELECT id, title, roster, created_at FROM quizzes WHERE owner = ? ORDER BY created_at LIMIT 200').bind(email),
        env.DB.prepare(
          `SELECT a.quiz_id, a.idx, a.name, a.score, a.total, a.submitted_at
           FROM quizzes q JOIN attempts a ON a.quiz_id = q.id WHERE q.owner = ? ORDER BY a.started_at`,
        ).bind(email),
      ]);
      return json({ quizzes: quizzes.results || [], attempts: attempts.results || [] });
    }
    // Which of the quizzes remembered on this device belong to nobody yet?
    if (parts[2] === 'claimable' && method === 'POST') {
      const body = await readBody(request);
      const ids = [];
      for (const item of (Array.isArray(body.quizzes) ? body.quizzes : []).slice(0, 30)) {
        const row = await env.DB.prepare('SELECT id FROM quizzes WHERE id = ? AND admin_key = ? AND owner IS NULL')
          .bind(String(item?.id ?? ''), String(item?.key ?? ''))
          .first();
        if (row) ids.push(row.id);
      }
      return json({ ids });
    }
    // Attach quizzes made before signing in. Knowing the lecturer key proves they are yours.
    if (parts[2] === 'claim' && method === 'POST') {
      const body = await readBody(request);
      let added = 0;
      for (const item of (Array.isArray(body.quizzes) ? body.quizzes : []).slice(0, 30)) {
        const done = await env.DB.prepare('UPDATE quizzes SET owner = ? WHERE id = ? AND admin_key = ? AND owner IS NULL')
          .bind(email, String(item?.id ?? ''), String(item?.key ?? ''))
          .run();
        added += done.meta.changes;
      }
      return json({ added });
    }
    return fail('Not found.', 404);
  }

  // Create a quiz
  if (parts.length === 2 && parts[1] === 'quizzes' && method === 'POST') {
    const owner = await signedInEmail(request, env);
    if (!owner && signInReady(env)) return fail('Sign in with Google before publishing. Use the "Your account" box.', 401);
    const body = await readBody(request);
    const { quiz, error } = validateQuiz(body);
    if (error) return fail(error);
    const list = parseRoster(body.roster);
    if (list.error) return fail(list.error);
    const place = parseGeo(body.geo);
    if (place.error) return fail(place.error);
    const id = randomId(6);
    const adminKey = randomId(24);
    await env.DB.prepare(
      'INSERT INTO quizzes (id, admin_key, title, minutes, shuffle, show_score, closed, data, created_at, owner, roster, geo) VALUES (?,?,?,?,?,?,0,?,?,?,?,?)',
    )
      .bind(id, adminKey, quiz.title, quiz.minutes, quiz.shuffle, quiz.showScore, JSON.stringify(quiz.questions), Date.now(), owner, list.roster && JSON.stringify(list.roster), place.geo && JSON.stringify(place.geo))
      .run();
    return json({ id, adminKey });
  }

  if (parts[1] === 'quizzes' && parts[2]) {
    const id = parts[2];

    // Public info for the student's first screen
    if (parts.length === 3 && method === 'GET') {
      const quiz = await getQuiz(env, id);
      if (!quiz) return fail('Quiz not found.', 404);
      return json({
        title: quiz.title,
        minutes: quiz.minutes,
        count: JSON.parse(quiz.data).length,
        closed: !!quiz.closed,
        classList: !!quiz.roster,
        location: !!quiz.geo,
      });
    }

    // Student starts: name + index number
    if (parts[3] === 'start' && method === 'POST') {
      const quiz = await getQuiz(env, id);
      if (!quiz) return fail('Quiz not found.', 404);
      if (quiz.closed) return fail('This quiz is closed.', 403);
      const body = await readBody(request);
      let name = String(body.name ?? '').trim().slice(0, 80);
      const index = normalizeIndex(body.index);
      if (!name || !index) return fail('Enter your name and index number.');
      if (quiz.geo) {
        const problem = checkLocation(safeParse(quiz.geo, {}), body.location);
        if (problem) return fail(problem, 403);
      }
      if (quiz.roster) {
        const roster = safeParse(quiz.roster, {});
        if (!Object.hasOwn(roster, index)) return fail('This index number is not on the class list. Check it, or tell your lecturer.', 403);
        if (!nameMatches(name, roster[index])) return fail('That name does not match this index number. Use your name as registered.', 403);
        name = roster[index];
      }
      const attemptId = randomId(16);
      const startedAt = Date.now();
      try {
        await env.DB.prepare(
          'INSERT INTO attempts (id, quiz_id, name, idx, started_at, late) VALUES (?,?,?,?,?,0)',
        )
          .bind(attemptId, id, name, index, startedAt)
          .run();
      } catch (e) {
        if (String(e.message).includes('UNIQUE')) {
          return fail('This index number has already started this quiz. Tell your lecturer if this is a mistake.', 409);
        }
        throw e;
      }
      const attempt = { id: attemptId, started_at: startedAt, submitted_at: null };
      return json(attemptView(attempt, quiz));
    }

    // Lecturer: results
    if (parts[3] === 'results' && method === 'GET') {
      const { quiz, response } = await requireAdmin(env, id, key);
      if (response) return response;
      const rows = await env.DB.prepare(
        'SELECT name, idx, started_at, submitted_at, score, total, late, away_count, away_seconds FROM attempts WHERE quiz_id = ? ORDER BY idx',
      )
        .bind(id)
        .all();
      const attempts = rows.results || [];
      const total = JSON.parse(quiz.data).reduce((s, q) => s + q.marks, 0);
      return json({ title: quiz.title, minutes: quiz.minutes, closed: !!quiz.closed, total, attempts });
    }

    if (parts[3] === 'results.csv' && method === 'GET') {
      const { quiz, response } = await requireAdmin(env, id, key);
      if (response) return response;
      const rows = await env.DB.prepare('SELECT * FROM attempts WHERE quiz_id = ? ORDER BY idx').bind(id).all();
      return new Response(buildCsv(JSON.parse(quiz.data), rows.results || [], safeParse(quiz.roster, {})), {
        headers: {
          'content-type': 'text/csv; charset=utf-8',
          'content-disposition': `attachment; filename="${quiz.id}-results.csv"`,
          'cache-control': 'no-store',
        },
      });
    }

    // Lecturer: view or change the location check
    if (parts[3] === 'location' && (method === 'GET' || method === 'POST')) {
      const { quiz, response } = await requireAdmin(env, id, key);
      if (response) return response;
      if (method === 'GET') return json({ geo: safeParse(quiz.geo, null) });
      const place = parseGeo((await readBody(request)).geo);
      if (place.error) return fail(place.error);
      await env.DB.prepare('UPDATE quizzes SET geo = ? WHERE id = ?')
        .bind(place.geo && JSON.stringify(place.geo), id)
        .run();
      return json({ geo: place.geo });
    }

    // Lecturer: view or replace the class list
    if (parts[3] === 'roster' && (method === 'GET' || method === 'POST')) {
      const { quiz, response } = await requireAdmin(env, id, key);
      if (response) return response;
      if (method === 'POST') {
        const list = parseRoster((await readBody(request)).text);
        if (list.error) return fail(list.error);
        await env.DB.prepare('UPDATE quizzes SET roster = ? WHERE id = ?')
          .bind(list.roster && JSON.stringify(list.roster), id)
          .run();
        return json({ count: list.count });
      }
      const rows = await env.DB.prepare('SELECT name, idx FROM attempts WHERE quiz_id = ?').bind(id).all();
      const students = Object.entries(safeParse(quiz.roster, {}))
        .map(([idx, name]) => ({ idx, name }))
        .sort((a, b) => a.idx.localeCompare(b.idx));
      return json({ students, started: rows.results || [] });
    }

    // Lecturer: class summary and per-question statistics
    if (parts[3] === 'review' && method === 'GET') {
      const { quiz, response } = await requireAdmin(env, id, key);
      if (response) return response;
      const rows = await env.DB.prepare(
        'SELECT id, name, idx, submitted_at, score, total, late, answers, away_count, away_seconds FROM attempts WHERE quiz_id = ? ORDER BY idx',
      )
        .bind(id)
        .all();
      return json(buildReview(JSON.parse(quiz.data), rows.results || []));
    }

    // Lecturer: the questions and class list, to start a new quiz from an old one
    if (parts[3] === 'copy' && method === 'GET') {
      const { quiz, response } = await requireAdmin(env, id, key);
      if (response) return response;
      const questions = JSON.parse(quiz.data).map(({ type, text, options, correct, accepted, marks }) =>
        type === 'mcq' ? { type, text, options, correct, marks } : { type, text, accepted, marks });
      const roster = Object.entries(safeParse(quiz.roster, {})).map(([idx, name]) => `${idx}, ${name}`).join('\n');
      return json({ title: quiz.title, minutes: quiz.minutes, shuffle: !!quiz.shuffle, showScore: !!quiz.show_score, questions, roster });
    }

    // Lecturer: one student's answers
    if (parts[3] === 'students' && parts[4] && method === 'GET') {
      const { quiz, response } = await requireAdmin(env, id, key);
      if (response) return response;
      const row = await env.DB.prepare('SELECT * FROM attempts WHERE id = ? AND quiz_id = ?').bind(parts[4], id).first();
      if (!row || !row.submitted_at) return fail('No submission found for this student.', 404);
      const answers = safeParse(row.answers, []);
      const { detail } = makeMarker(JSON.parse(quiz.data)).mark(answers, safeParse(row.overrides, {}));
      return json({ answers, detail, score: row.score, total: row.total });
    }

    // Lecturer: change the marking scheme, then re-mark everyone
    if (parts[3] === 'scheme' && method === 'POST') {
      const { quiz, response } = await requireAdmin(env, id, key);
      if (response) return response;
      const questions = JSON.parse(quiz.data);
      const problem = editScheme(questions, await readBody(request));
      if (problem) return fail(problem);
      const marker = makeMarker(questions);
      const rows = await env.DB.prepare(
        'SELECT id, answers, overrides FROM attempts WHERE quiz_id = ? AND submitted_at IS NOT NULL',
      )
        .bind(id)
        .all();
      // Save the new scheme and every new score together, so they cannot get out of step.
      const statements = [env.DB.prepare('UPDATE quizzes SET data = ? WHERE id = ?').bind(JSON.stringify(questions), id)];
      for (const r of rows.results || []) {
        const { score, total } = marker.mark(safeParse(r.answers, []), safeParse(r.overrides, {}));
        statements.push(env.DB.prepare('UPDATE attempts SET score = ?, total = ? WHERE id = ?').bind(score, total, r.id));
      }
      await env.DB.batch(statements);
      return json({ updated: statements.length - 1 });
    }

    // Lecturer: set (or reset) one mark by hand
    if (parts[3] === 'override' && method === 'POST') {
      const { quiz, response } = await requireAdmin(env, id, key);
      if (response) return response;
      const body = await readBody(request);
      const questions = JSON.parse(quiz.data);
      const i = body.question;
      if (!Number.isInteger(i) || i < 0 || i >= questions.length) return fail('Unknown question.');
      const row = await env.DB.prepare('SELECT * FROM attempts WHERE id = ? AND quiz_id = ?')
        .bind(String(body.attempt ?? ''), id)
        .first();
      if (!row || !row.submitted_at) return fail('No submission found for this student.', 404);
      const overrides = safeParse(row.overrides, {});
      if (body.marks === null) {
        delete overrides[i];
      } else {
        const m = body.marks;
        if (typeof m !== 'number' || !(m >= 0 && m <= questions[i].marks) || !Number.isInteger(m * 2)) {
          return fail(`Marks must be from 0 to ${questions[i].marks}, in steps of 0.5.`);
        }
        overrides[i] = { marks: m, note: String(body.note ?? '').trim().slice(0, 200) };
      }
      const answers = safeParse(row.answers, []);
      const result = makeMarker(questions).mark(answers, overrides);
      await env.DB.prepare('UPDATE attempts SET overrides = ?, score = ?, total = ? WHERE id = ?')
        .bind(JSON.stringify(overrides), result.score, result.total, row.id)
        .run();
      return json({ score: result.score, total: result.total, detail: result.detail });
    }

    // Lecturer: close / reopen
    if ((parts[3] === 'close' || parts[3] === 'open') && method === 'POST') {
      const { response } = await requireAdmin(env, id, key);
      if (response) return response;
      await env.DB.prepare('UPDATE quizzes SET closed = ? WHERE id = ?')
        .bind(parts[3] === 'close' ? 1 : 0, id)
        .run();
      return json({ closed: parts[3] === 'close' });
    }
  }

  if (parts[1] === 'attempts' && parts[2]) {
    const attempt = await env.DB.prepare('SELECT * FROM attempts WHERE id = ?').bind(parts[2]).first();
    if (!attempt) return fail('Attempt not found.', 404);
    const quiz = await getQuiz(env, attempt.quiz_id);

    // Reload after a refresh
    if (parts.length === 3 && method === 'GET') return json(attemptView(attempt, quiz));

    // Student left the page and came back
    if (parts[3] === 'away' && method === 'POST') {
      await saveAway(env, attempt.id, await readBody(request));
      return json({ ok: true });
    }

    // Student submits
    if (parts[3] === 'submit' && method === 'POST') {
      if (attempt.submitted_at) return json(attemptView(attempt, quiz));
      const body = await readBody(request);
      const questions = JSON.parse(quiz.data);
      const answers = (Array.isArray(body.answers) ? body.answers : []).slice(0, questions.length).map((a) =>
        typeof a === 'string' ? a.slice(0, 500) : Number.isInteger(a) ? a : null,
      );
      const { score, total } = markAnswers(questions, answers);
      const now = Date.now();
      const late = now > attempt.started_at + quiz.minutes * 60 * 1000 + GRACE_MS ? 1 : 0;
      await saveAway(env, attempt.id, body.away);
      await env.DB.prepare(
        'UPDATE attempts SET submitted_at = ?, answers = ?, score = ?, total = ?, late = ? WHERE id = ? AND submitted_at IS NULL',
      )
        .bind(now, JSON.stringify(answers), score, total, late, attempt.id)
        .run();
      const saved = await env.DB.prepare('SELECT * FROM attempts WHERE id = ?').bind(attempt.id).first();
      return json(attemptView(saved, quiz));
    }
  }

  return fail('Not found.', 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApi(request, env, url);
      } catch (e) {
        if (e instanceof SyntaxError) return fail('Bad request.');
        if (e && e.message === 'Request too large.') return fail(e.message, 413);
        console.error(e);
        return fail('Something went wrong on the server.', 500);
      }
    }
    return env.ASSETS.fetch(request);
  },
};
