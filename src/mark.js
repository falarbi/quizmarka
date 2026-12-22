// Marking logic. Pure functions, no database, easy to test.

// Lower-case, drop punctuation, collapse spaces so "Supply  chain management." matches "supply chain management".
export const norm = (s) =>
  String(s ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

// Builds a marker for one quiz. Normalised text is remembered, so marking a big class stays cheap.
//   question fields used: type, marks, correct + alsoCorrect (mcq), accepted (short), free (everyone gets the marks)
//   overrides: { [questionIndex]: { marks, note } } set by hand by the lecturer
export function makeMarker(questions) {
  const prepared = questions.map((q) =>
    q.type === 'short' ? { ...q, accepted: new Set(q.accepted.map(norm)) } : q,
  );
  const cache = new Map();
  const n = (s) => {
    const key = typeof s === 'string' ? s : String(s ?? '');
    let v = cache.get(key);
    if (v === undefined) {
      v = norm(key);
      cache.set(key, v);
    }
    return v;
  };

  // raw = true ignores the "everyone gets the marks" switch, so statistics show what students really answered.
  const isCorrect = (i, a, raw = false) => {
    const q = prepared[i];
    if (q.free && !raw) return true;
    if (q.type === 'mcq') {
      return Number.isInteger(a) && (a === q.correct || (q.alsoCorrect || []).includes(a));
    }
    const t = n(a);
    return t !== '' && q.accepted.has(t);
  };

  const mark = (answers, overrides) => {
    let score = 0;
    let total = 0;
    const detail = [];
    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      total += q.marks;
      const ok = isCorrect(i, Array.isArray(answers) ? answers[i] : undefined);
      let marks = ok ? q.marks : 0;
      let overridden = false;
      let note = '';
      const o = overrides && overrides[i];
      if (o && typeof o.marks === 'number') {
        marks = o.marks;
        overridden = true;
        note = o.note || '';
      }
      score += marks;
      detail.push({ ok, marks, overridden, note });
    }
    return { score, total, detail };
  };

  return { isCorrect, mark, norm: n };
}

export function markAnswers(questions, answers, overrides) {
  return makeMarker(questions).mark(answers, overrides);
}
