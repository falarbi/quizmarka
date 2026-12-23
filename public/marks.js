// Semester marks book: each student's scores across the lecturer's quizzes, as one mark.
// Uses h(), api() from index.html.

const indexOf = (v) => String(v ?? '').replace(/\s+/g, '').toUpperCase();
const round1 = (n) => Math.round(n * 10) / 10;

// quizzes: [{id, roster}], attempts: [{quiz_id, idx, name, score, total, submitted_at}] in time order.
// A quiz a student missed or did not submit counts as zero. best = 0 means count every quiz.
function computeMarks(quizzes, attempts, { best, outOf }) {
  const chosen = new Set(quizzes.map((q) => q.id));
  const count = best > 0 ? Math.min(best, quizzes.length) : quizzes.length;
  const students = new Map();
  const listed = new Set();
  const get = (idx) => {
    const key = indexOf(idx);
    if (!students.has(key)) students.set(key, { idx: key, name: '', scores: {} });
    return students.get(key);
  };
  for (const q of quizzes) {
    let roster = {};
    try { roster = JSON.parse(q.roster || '{}') || {}; } catch { /* no class list */ }
    for (const [idx, name] of Object.entries(roster)) {
      get(idx).name = name;
      listed.add(indexOf(idx));
    }
  }
  for (const a of attempts) {
    if (!chosen.has(a.quiz_id)) continue;
    const s = get(a.idx);
    if (!listed.has(s.idx)) s.name = a.name; // class list spelling wins; otherwise the latest
    if (a.submitted_at && a.total > 0) s.scores[a.quiz_id] = { score: a.score, total: a.total };
  }
  return [...students.values()].map((s) => {
    const ranked = quizzes.map((q) => ({ id: q.id, part: s.scores[q.id] ? s.scores[q.id].score / s.scores[q.id].total : 0 }))
      .sort((a, b) => b.part - a.part)
      .slice(0, count);
    const mark = count ? round1((ranked.reduce((sum, r) => sum + r.part, 0) / count) * outOf) : 0;
    return { ...s, mark, counted: ranked.map((r) => r.id), taken: Object.keys(s.scores).length };
  }).sort((a, b) => a.idx.localeCompare(b.idx, undefined, { numeric: true }));
}

function marksCsv(quizzes, students, outOf) {
  // Names are typed by students, so stop Excel reading any of them as a formula.
  const cell = (v) => {
    const s = String(v ?? '');
    return `"${(/^[=+\-@\t\r]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`;
  };
  const head = ['Index number', 'Name', ...quizzes.map((q) => `${q.title} (%)`), 'Quizzes taken', `Mark out of ${outOf}`];
  const rows = students.map((s) => [s.idx, s.name,
    ...quizzes.map((q) => (s.scores[q.id] ? round1((s.scores[q.id].score / s.scores[q.id].total) * 100) : '')),
    s.taken, s.mark]);
  return [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

// The page itself. `email` keeps each lecturer's choices apart.
function marksBook(email) {
  const box = h('section', { class: 'col-main marks' }, h('p', { class: 'muted' }, 'Loading your marks…'));
  const storeKey = 'qm:marks:' + email;
  let choice = { excluded: [], best: 0, outOf: 30 };
  try { Object.assign(choice, JSON.parse(localStorage.getItem(storeKey) || '{}')); } catch { /* use the defaults */ }
  const keep = () => { try { localStorage.setItem(storeKey, JSON.stringify(choice)); } catch { /* not essential */ } };

  async function load() {
    let data;
    try { data = await api('/api/my/marks'); } catch (e) { return box.replaceChildren(h('p', { class: 'err' }, e.message)); }
    if (!data.quizzes.length) {
      return box.replaceChildren(h('h1', {}, 'Marks book'), h('p', { class: 'muted' }, 'Publish a quiz first. Students’ marks will build up here.'));
    }
    const table = h('div');
    const summary = h('div', { class: 'muted', role: 'status' });
    let search = '';
    const selected = () => data.quizzes.filter((q) => !choice.excluded.includes(q.id));
    const settings = () => ({
      best: Number.isInteger(choice.best) && choice.best > 0 ? choice.best : 0,
      outOf: choice.outOf > 0 ? Number(choice.outOf) : 30,
    });

    function draw() {
      const quizzes = selected();
      const { best, outOf } = settings();
      const students = computeMarks(quizzes, data.attempts, { best, outOf });
      const average = students.length ? round1(students.reduce((s, x) => s + x.mark, 0) / students.length) : 0;
      summary.textContent = !quizzes.length ? 'Tick at least one quiz.'
        : `${students.length} student${students.length === 1 ? '' : 's'} · ${best && best < quizzes.length ? `best ${best} of ${quizzes.length}` : `all ${quizzes.length}`} quiz${quizzes.length === 1 ? '' : 'zes'} · class average ${average} out of ${outOf}`;
      download.disabled = !students.length || !quizzes.length;
      const wanted = search.trim().toLowerCase();
      const shown = students.filter((s) => !wanted || (s.idx + ' ' + s.name).toLowerCase().includes(wanted));
      table.replaceChildren(!quizzes.length ? '' : !students.length ? h('p', { class: 'muted' }, 'No students have taken these quizzes yet.')
        : h('div', { class: 'table-box' }, h('table', {},
            h('thead', {}, h('tr', {}, h('th', {}, 'Index number'), h('th', {}, 'Name'),
              quizzes.map((q, i) => h('th', { title: q.title }, `Q${i + 1}`)), h('th', {}, `Out of ${outOf}`))),
            h('tbody', {}, shown.map((s) => h('tr', {},
              h('td', {}, s.idx), h('td', {}, s.name),
              quizzes.map((q) => {
                const r = s.scores[q.id];
                return h('td', { class: s.counted.includes(q.id) ? '' : 'dropped' }, r ? `${r.score}/${r.total}` : '—');
              }),
              h('td', {}, h('strong', {}, s.mark))))))));
    }

    const download = h('button', {
      type: 'button', class: 'primary',
      onclick: () => {
        const quizzes = selected();
        const csv = marksCsv(quizzes, computeMarks(quizzes, data.attempts, settings()), settings().outOf);
        const url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
        h('a', { href: url, download: 'QuizMarka marks book.csv' }).click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
    }, 'Download for Excel (CSV)');

    const picks = data.quizzes.map((q) => h('label', { class: 'check' },
      h('input', {
        type: 'checkbox', checked: !choice.excluded.includes(q.id),
        onchange: (e) => {
          choice.excluded = choice.excluded.filter((id) => id !== q.id);
          if (!e.target.checked) choice.excluded.push(q.id);
          keep(); draw();
        },
      }),
      h('span', {}, q.title, h('span', { class: 'muted hint' },
        ` · ${new Date(q.created_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} · ${data.attempts.filter((a) => a.quiz_id === q.id && a.submitted_at).length} submitted`))));

    const number = (label, value, attrs, set) => h('label', { class: 'field' }, label,
      h('input', { type: 'number', value, ...attrs, oninput: (e) => { set(e.target.value); keep(); draw(); } }));

    box.replaceChildren(
      h('div', {}, h('h1', {}, 'Marks book'),
        h('p', { class: 'muted lead' }, 'Tick the quizzes for one course. Each quiz counts equally, and a missed quiz counts as zero.')),
      h('div', { class: 'card' }, h('h2', {}, 'Quizzes to include'), picks,
        h('div', { class: 'row' },
          number('Count the best (leave empty for all)', choice.best || '', { min: '1', step: '1' }, (v) => (choice.best = Math.floor(Number(v)) || 0)),
          number('Final mark out of', choice.outOf, { min: '1', max: '1000' }, (v) => (choice.outOf = Number(v))))),
      h('div', { class: 'card' }, summary,
        h('input', { type: 'search', placeholder: 'Find a student', 'aria-label': 'Find a student', oninput: (e) => { search = e.target.value; draw(); } }),
        table, download,
        h('div', { class: 'muted hint' }, 'Faded scores are not counted. A student who mistyped an index number can appear twice: a class list prevents this.')));
    draw();
  }
  load();
  return box;
}
