// Marking logic. Pure functions, no database, easy to test.

// Lower-case, drop punctuation, collapse spaces so "Supply  chain management." matches "supply chain management".
export const norm = (s) =>
  String(s ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

// questions: stored quiz questions (with answers). answers: array from the student, one entry per question.
export function markAnswers(questions, answers) {
  let score = 0;
  let total = 0;
  const detail = [];
  questions.forEach((q, i) => {
    total += q.marks;
    const a = Array.isArray(answers) ? answers[i] : undefined;
    let ok = false;
    if (q.type === 'mcq') {
      ok = Number.isInteger(a) && a === q.correct;
    } else if (q.type === 'short') {
      const n = norm(a);
      ok = n !== '' && q.accepted.some((x) => norm(x) === n);
    }
    if (ok) score += q.marks;
    detail.push(ok);
  });
  return { score, total, detail };
}
