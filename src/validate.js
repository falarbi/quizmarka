// Checks a quiz sent by the lecturer and returns a clean copy (or an error message).

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export function validateQuiz(body) {
  if (!body || typeof body !== 'object') return { error: 'Bad request.' };
  const title = str(body.title, 120);
  if (!title) return { error: 'Give the quiz a title.' };
  const minutes = Number(body.minutes);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 180) {
    return { error: 'Time limit must be a whole number of minutes from 1 to 180.' };
  }
  if (!Array.isArray(body.questions) || body.questions.length < 1 || body.questions.length > 100) {
    return { error: 'Add between 1 and 100 questions.' };
  }

  const questions = [];
  for (let i = 0; i < body.questions.length; i++) {
    const q = body.questions[i] || {};
    const n = i + 1;
    const text = str(q.text, 1000);
    if (!text) return { error: `Question ${n} has no text.` };
    const marks = Number(q.marks);
    if (!Number.isInteger(marks) || marks < 1 || marks > 20) {
      return { error: `Question ${n}: marks must be a whole number from 1 to 20.` };
    }
    if (q.type === 'mcq') {
      if (!Array.isArray(q.options) || q.options.length < 2 || q.options.length > 6) {
        return { error: `Question ${n} needs 2 to 6 options.` };
      }
      const options = q.options.map((o) => str(o, 300));
      if (options.some((o) => !o)) return { error: `Question ${n} has an empty option.` };
      if (!Number.isInteger(q.correct) || q.correct < 0 || q.correct >= options.length) {
        return { error: `Question ${n}: choose the correct option.` };
      }
      questions.push({ type: 'mcq', text, options, correct: q.correct, marks });
    } else if (q.type === 'short') {
      const accepted = (Array.isArray(q.accepted) ? q.accepted : []).map((a) => str(a, 300)).filter(Boolean);
      if (accepted.length < 1 || accepted.length > 20) {
        return { error: `Question ${n} needs at least one accepted answer.` };
      }
      questions.push({ type: 'short', text, accepted, marks });
    } else {
      return { error: `Question ${n} has an unknown type.` };
    }
  }

  return {
    quiz: {
      title,
      minutes,
      shuffle: body.shuffle ? 1 : 0,
      showScore: body.showScore ? 1 : 0,
      questions,
    },
  };
}
