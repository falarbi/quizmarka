// Lecturer review: per-question statistics, re-marking and hand-set marks.
// Uses h() and api() from index.html. All text is inserted as text, never as HTML.
const fmtNum = (n) => String(Math.round(n * 10) / 10);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function createReview({ id, key, onChange }) {
  const questionsBox = h('div', { class: 'stack' });
  const studentsBox = h('div', { class: 'stack' });
  const flashBox = h('div', { role: 'status' });
  let data = null;

  const flash = (text, bad) => {
    flashBox.className = text ? (bad ? 'notice err' : 'notice ok') : '';
    flashBox.textContent = text;
  };
  const post = (path, body) =>
    api(`/api/quizzes/${id}/${path}?key=${key}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

  async function load() {
    if (!data) {
      questionsBox.replaceChildren(h('p', { class: 'muted' }, 'Loading…'));
      studentsBox.replaceChildren(h('p', { class: 'muted' }, 'Loading…'));
    }
    try {
      data = await api(`/api/quizzes/${id}/review?key=${key}`);
      draw();
    } catch (e) {
      flash(e.message, true);
    }
  }

  async function changeScheme(body) {
    try {
      const out = await post('scheme', body);
      flash(`Saved. ${plural(out.updated, 'student')} re-marked.`);
      onChange();
    } catch (e) {
      flash(e.message, true);
    }
    await load();
  }

  function draw() {
    const refresh = () => h('button', { class: 'small', onclick: () => { flash(''); load(); } }, 'Refresh');
    const s = data.summary;
    const max = Math.max(1, ...s.histogram);
    const summary = h('div', { class: 'card' },
      h('div', { class: 'row between' }, h('h2', {}, 'Class summary'), refresh()),
      s.count
        ? [
            h('div', {}, `${s.count} submitted · average ${fmtNum(s.average)} out of ${data.total} · highest ${fmtNum(s.highest)} · lowest ${fmtNum(s.lowest)}`),
            h('div', { class: 'hist', role: 'img', 'aria-label': 'Students in each 10 percent score band: ' + s.histogram.join(', ') },
              s.histogram.map((c, k) => h('div', {}, h('span', {}, c || ''), h('i', { style: `height:${(c / max) * 70}px` }), h('span', {}, `${k * 10}%`)))),
          ]
        : h('p', { class: 'muted' }, 'No submissions yet.'));
    questionsBox.replaceChildren(summary, ...data.questions.map(questionCard));

    const search = h('input', { type: 'text', placeholder: 'Search by name or index number', 'aria-label': 'Search students' });
    const items = data.students.map((st) => ({ st, el: studentItem(st) }));
    search.addEventListener('input', () => {
      const t = search.value.trim().toLowerCase();
      for (const { st, el } of items) el.hidden = !!t && !`${st.name} ${st.idx}`.toLowerCase().includes(t);
    });
    studentsBox.replaceChildren(h('div', { class: 'card' },
      h('div', { class: 'row between' }, h('h2', {}, 'Students'), refresh()),
      items.length ? [search, items.map((x) => x.el)] : h('p', { class: 'muted' }, 'No students yet.')));
  }

  function questionCard(q, i) {
    const st = q.stats;
    let body;
    if (q.type === 'mcq') {
      body = [
        h('div', { class: 'muted' }, 'Tick every option that should earn the marks.'),
        q.options.map((option, j) =>
          h('label', { class: 'check' },
            h('input', {
              type: 'checkbox',
              checked: q.correctSet.includes(j),
              onchange: (e) => {
                const set = e.target.checked ? [...q.correctSet, j] : q.correctSet.filter((n) => n !== j);
                changeScheme({ question: i, action: 'correct', set });
              },
            }),
            h('span', {}, option, h('span', { class: 'muted' }, ` · ${plural(st.options[j], 'student')}`)))),
      ];
    } else {
      body = [
        h('div', { class: 'row' }, h('span', { class: 'muted' }, 'Accepted:'),
          q.accepted.map((a) => h('span', { class: 'chip' }, a,
            h('button', { 'aria-label': `Remove accepted answer ${a}`, onclick: () => changeScheme({ question: i, action: 'unaccept', value: a }) }, '×')))),
        st.groups.length
          ? h('div', { class: 'table-box' }, h('table', {},
              h('thead', {}, h('tr', {}, h('th', {}, 'What students wrote'), h('th', {}, 'Students'), h('th', {}, 'Marking'))),
              h('tbody', {}, st.groups.map((g) => h('tr', {},
                h('td', {}, g.text),
                h('td', {}, g.count),
                h('td', {}, g.ok
                  ? h('span', { class: 'ok' }, '✓ Accepted')
                  : h('button', { class: 'small', onclick: () => changeScheme({ question: i, action: 'accept', value: g.text }) }, 'Accept'))))))) 
          : h('div', { class: 'muted' }, 'No answers yet.'),
        st.more > 0 && h('div', { class: 'muted' }, `${st.more} less common answers not shown. Use the Students tab to mark them by hand.`),
      ];
    }
    return h('div', { class: 'card' },
      h('div', { class: 'row between' },
        h('strong', {}, `Question ${i + 1} · ${plural(q.marks, 'mark')}`),
        h('span', { class: 'muted' }, `${st.pct}% correct · ${st.blank} blank`)),
      h('div', {}, q.text),
      h('div', { class: 'pbar' }, h('i', { style: `width:${st.pct}%` })),
      body,
      h('label', { class: 'check' },
        h('input', { type: 'checkbox', checked: q.free, onchange: (e) => changeScheme({ question: i, action: 'free', free: e.target.checked }) }),
        'Give everyone full marks for this question'));
  }

  function studentItem(st) {
    const summary = h('summary', {});
    const label = () => {
      summary.textContent = `${st.name} (${st.idx}) · ${st.submitted ? `${fmtNum(st.score)} / ${st.total}` : 'not submitted'}${st.late ? ' · late' : ''}${st.awayCount ? ` · ⚠ left page ${st.awayCount}× (${st.awaySeconds} s)` : ''}`;
    };
    label();
    const body = h('div', { class: 'stack' }, !st.submitted && h('p', { class: 'muted' }, 'This student has not submitted yet.'));
    const el = h('details', { class: 'student' }, summary, body);
    let loaded = false;
    el.addEventListener('toggle', async () => {
      if (!el.open || loaded || !st.submitted) return;
      loaded = true;
      body.textContent = 'Loading…';
      try {
        draw1(await api(`/api/quizzes/${id}/students/${st.id}?key=${key}`));
      } catch (e) {
        body.textContent = e.message;
        loaded = false;
      }
    });

    function draw1(d) {
      body.replaceChildren(...data.questions.map((q, j) => {
        const m = d.detail[j];
        const a = d.answers[j];
        const shown = q.type === 'mcq'
          ? (Number.isInteger(a) && q.options[a] != null ? q.options[a] : '(no answer)')
          : (a && String(a).trim() ? String(a) : '(blank)');
        const right = q.type === 'mcq' ? q.correctSet.map((n) => q.options[n]).join(' or ') : q.accepted.join(' or ');
        const marks = h('input', { type: 'number', min: '0', max: String(q.marks), step: '0.5', value: m.marks, style: 'width:80px', 'aria-label': `Marks for question ${j + 1}` });
        const note = h('input', { type: 'text', placeholder: 'Note (optional)', value: m.note, 'aria-label': `Note for question ${j + 1}`, style: 'flex:1 1 160px;width:auto' });
        const send = async (value) => {
          try {
            const out = await post('override', { attempt: st.id, question: j, marks: value, note: note.value });
            st.score = out.score;
            st.total = out.total;
            label();
            draw1({ answers: d.answers, detail: out.detail });
            flash(value === null ? 'Mark reset to automatic.' : `Mark saved for ${st.name}.`);
            onChange();
            const fresh = await api(`/api/quizzes/${id}/review?key=${key}`);
            data.summary = fresh.summary;
          } catch (e) {
            flash(e.message, true);
          }
        };
        return h('div', { class: 'qrow' },
          h('div', {}, h('strong', {}, `Q${j + 1}. `), q.text),
          h('div', {}, m.ok ? h('span', { class: 'ok' }, '✓ ') : h('span', { class: 'err' }, '✗ '), `Answered: ${shown}`),
          h('div', { class: 'muted' }, `Marking scheme: ${right}`),
          h('div', { class: 'row' }, marks, `/ ${q.marks}`, note,
            h('button', { class: 'small', onclick: () => (marks.value === '' ? flash('Type a mark first.', true) : send(Number(marks.value))) }, 'Save mark'),
            m.overridden && h('button', { class: 'small', onclick: () => send(null) }, 'Reset'),
            m.overridden && h('span', { class: 'muted' }, 'Set by you')));
      }));
    }
    return el;
  }

  return { questionsBox, studentsBox, flashBox, load, flash };
}
