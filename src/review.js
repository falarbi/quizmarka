// Lecturer-side helpers: editing the marking scheme, class statistics and the CSV file.
import { makeMarker, norm } from './mark.js';

export const safeParse = (text, fallback) => {
  try {
    return JSON.parse(text) ?? fallback;
  } catch {
    return fallback;
  }
};

// Changes `questions` in place. Returns an error message, or null if the change was made.
export function editScheme(questions, body) {
  const q = Number.isInteger(body?.question) ? questions[body.question] : undefined;
  if (!q) return 'Unknown question.';

  if (body.action === 'free') {
    if (body.free) q.free = true;
    else delete q.free;
    return null;
  }

  if (body.action === 'correct') {
    if (q.type !== 'mcq') return 'That question is not multiple choice.';
    const set = [...new Set(Array.isArray(body.set) ? body.set : [])];
    if (!set.length || !set.every((n) => Number.isInteger(n) && n >= 0 && n < q.options.length)) {
      return 'Keep at least one correct option.';
    }
    [q.correct] = set;
    q.alsoCorrect = set.slice(1);
    return null;
  }

  if (body.action === 'accept' || body.action === 'unaccept') {
    if (q.type !== 'short') return 'That question is not a short answer.';
    const value = String(body.value ?? '').trim().slice(0, 300);
    if (!norm(value)) return 'That answer is empty.';
    const same = (x) => norm(x) === norm(value);
    if (body.action === 'accept') {
      if (q.accepted.some(same)) return null;
      if (q.accepted.length >= 50) return 'This question already has 50 accepted answers.';
      q.accepted.push(value);
    } else {
      const rest = q.accepted.filter((x) => !same(x));
      if (!rest.length) return 'A question needs at least one accepted answer.';
      q.accepted = rest;
    }
    return null;
  }

  return 'Unknown change.';
}

export function buildReview(questions, rows) {
  const marker = makeMarker(questions);
  const submitted = rows.filter((r) => r.submitted_at);
  const stats = questions.map((q) => ({
    correct: 0,
    blank: 0,
    options: q.type === 'mcq' ? q.options.map(() => 0) : undefined,
    groups: new Map(),
  }));

  for (const r of submitted) {
    const answers = safeParse(r.answers, []);
    questions.forEach((q, i) => {
      const a = answers[i];
      const st = stats[i];
      const key = q.type === 'mcq' ? a : marker.norm(a);
      if (q.type === 'mcq' ? !Number.isInteger(a) : !key) {
        st.blank++;
        return;
      }
      const ok = marker.isCorrect(i, a, true);
      if (ok) st.correct++;
      if (q.type === 'mcq') {
        if (a >= 0 && a < q.options.length) st.options[a]++;
        return;
      }
      const group = st.groups.get(key);
      if (group) group.count++;
      else st.groups.set(key, { text: String(a).trim().slice(0, 300), count: 1, ok });
    });
  }

  const scores = submitted.map((r) => r.score);
  const histogram = Array(10).fill(0);
  for (const r of submitted) histogram[Math.min(9, Math.floor((r.score / r.total) * 10))]++;

  return {
    total: questions.reduce((s, q) => s + q.marks, 0),
    summary: {
      count: submitted.length,
      average: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : 0,
      highest: scores.length ? Math.max(...scores) : 0,
      lowest: scores.length ? Math.min(...scores) : 0,
      histogram,
    },
    questions: questions.map((q, i) => {
      const st = stats[i];
      const groups = [...st.groups.values()].sort((a, b) => b.count - a.count);
      return {
        type: q.type,
        text: q.text,
        marks: q.marks,
        free: !!q.free,
        options: q.options,
        correctSet: q.type === 'mcq' ? [q.correct, ...(q.alsoCorrect || [])] : undefined,
        accepted: q.accepted,
        stats: {
          pct: submitted.length ? Math.round((100 * st.correct) / submitted.length) : 0,
          blank: st.blank,
          options: st.options,
          groups: q.type === 'short' ? groups.slice(0, 40) : undefined,
          more: Math.max(0, groups.length - 40),
        },
      };
    }),
    students: rows.map((r) => ({
      id: r.id,
      name: r.name,
      idx: r.idx,
      submitted: !!r.submitted_at,
      late: !!r.late,
      score: r.score,
      total: r.total,
      awayCount: r.away_count || 0,
      awaySeconds: r.away_seconds || 0,
    })),
  };
}

const csvCell = (v) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // stop spreadsheet formula injection
  return '"' + s.replace(/"/g, '""') + '"';
};

export function buildCsv(questions, rows, roster = {}) {
  const marker = makeMarker(questions);
  const header = ['Name', 'Index number', 'Score', 'Out of', 'Status', ...questions.map((q, i) => `Q${i + 1} (${q.marks})`), 'Times left page', 'Seconds away'];
  const lines = [header];
  for (const r of rows) {
    const done = !!r.submitted_at;
    const detail = done ? marker.mark(safeParse(r.answers, []), safeParse(r.overrides, {})).detail : [];
    lines.push([
      r.name,
      r.idx,
      done ? r.score : '',
      done ? r.total : '',
      !done ? 'Not submitted' : r.late ? 'Submitted late' : 'Submitted',
      ...questions.map((q, i) => (done ? detail[i].marks : '')),
      r.away_count || 0,
      r.away_seconds || 0,
    ]);
  }
  const started = new Set(rows.map((r) => r.idx));
  for (const [idx, name] of Object.entries(roster)) {
    if (!started.has(idx)) lines.push([name, idx, '', '', 'Did not start', ...questions.map(() => ''), '', '']);
  }
  return lines.map((l) => l.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
