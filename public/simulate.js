// Test page only: pretend students join the quiz and answer it, some of them wrongly,
// then compare the scores the app gave with the scores they should have got.
function simulatorCard({ id, key }) {
  const count = h('input', { type: 'number', min: '1', max: '50', value: 10, 'aria-label': 'Number of students' });
  const button = h('button', { class: 'primary' }, 'Simulate students');
  const status = h('div', { class: 'muted', role: 'status' });
  const report = h('div', {});
  const call = async (path, body) => {
    const r = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : undefined);
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(data.error || 'Something went wrong.'), { status: r.status });
    return data;
  };
  const pick = (list) => list[Math.floor(Math.random() * list.length)];

  // One student's answers. `skill` is the chance of getting each question right.
  function answer(questions, skill) {
    let expected = 0;
    const answers = questions.map((q) => {
      const right = Math.random() < skill;
      if (right) expected += q.marks;
      if (!right && Math.random() < 0.15) return null; // left blank
      if (q.type === 'short') return right ? pick(q.accepted) : 'wrong answer';
      return right ? q.correct : pick([...q.options.keys()].filter((i) => i !== q.correct)) ?? null;
    });
    return { answers, expected };
  }

  async function run() {
    button.disabled = true; report.replaceChildren(); status.textContent = 'Starting…';
    try {
      const quiz = await call(`/api/quizzes/${id}/copy?key=${key}`);
      let students = quiz.roster.split('\n').filter(Boolean).map((line) => {
        const at = line.indexOf(', ');
        return { index: line.slice(0, at), name: line.slice(at + 2) };
      });
      if (!students.length) students = Array.from({ length: 50 }, (_, i) => ({ index: 'SIM' + (i + 1), name: 'Test Student ' + (i + 1) }));
      const wanted = Math.max(1, Math.min(50, Math.floor(Number(count.value)) || 10));
      const done = [];
      let skipped = 0;
      for (const s of students) {
        if (done.length === wanted) break;
        let view;
        try { view = await call(`/api/quizzes/${id}/start`, s); } catch (e) {
          if (e.status === 409) { skipped++; continue; } // already took this quiz
          throw e;
        }
        status.textContent = `${s.name} is answering (${done.length + 1})…`;
        const { answers, expected } = answer(quiz.questions, pick([1, 0.8, 0.6, 0.4, 0.2]));
        await new Promise((resolve) => setTimeout(resolve, 700)); // slow enough to watch the live results
        await call(`/api/attempts/${view.attemptId}/submit`, { answers });
        done.push({ ...s, expected, attemptId: view.attemptId });
      }
      if (!done.length) { status.textContent = 'Everyone on the class list has already taken this quiz.'; return; }
      const review = await call(`/api/quizzes/${id}/results?key=${key}`);
      let matched = 0;
      const rows = done.map((s) => {
        const got = review.attempts.find((a) => a.idx === s.index)?.score;
        const ok = got === s.expected;
        if (ok) matched++;
        return h('tr', {}, h('td', {}, s.name), h('td', {}, s.index), h('td', {}, String(s.expected)), h('td', {}, String(got)), h('td', {}, ok ? 'Yes' : 'NO'));
      });
      status.textContent = `${done.length} student${done.length === 1 ? '' : 's'} submitted. ${matched} of ${done.length} scores are correct.${skipped ? ` Skipped ${skipped} who had already taken it.` : ''}`;
      report.replaceChildren(h('table', { style: 'width:100%;text-align:left' },
        h('tr', {}, ['Name', 'Index number', 'Should get', 'App gave', 'Match'].map((t) => h('th', {}, t))), rows));
    } catch (e) {
      status.textContent = e.message;
    } finally { button.disabled = false; }
  }
  button.onclick = run;

  return h('div', { class: 'card' },
    h('h2', {}, 'Test: simulate students'),
    h('p', { class: 'muted', style: 'margin:0' }, 'Pretend students from your class list join and answer, some wrongly. Turn the location check off for this.'),
    h('label', { class: 'field' }, 'How many students', count),
    button, status, report);
}
