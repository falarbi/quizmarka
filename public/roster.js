// Class list: the paste box, and the lecturer's "Class list" tab. Uses h() and api() from index.html.
function rosterInput(value, onInput) {
  const count = h('span', { class: 'count', role: 'status' });
  const problem = h('div', { class: 'err', role: 'alert' });
  const note = h('div', { class: 'ok', role: 'status' });
  const clear = h('button', { type: 'button', class: 'small', onclick: () => set('') }, 'Clear');
  const area = h('textarea', { 'aria-label': 'Class list', rows: '6', placeholder: '1234567, Ama Mensah\n1234568, Kofi Boateng', value, oninput: () => changed() });

  // Lines with a number in them, so a "Name, Index number" heading is not counted.
  function changed() {
    const n = area.value.split('\n').filter((line) => /\d/.test(line)).length;
    count.textContent = n === 1 ? '1 student' : `${n} students`;
    count.classList.toggle('some', n > 0);
    clear.hidden = !area.value;
    problem.textContent = '';
    onInput(area.value);
  }
  function set(text) { area.value = text; changed(); }
  async function read(chosen) {
    if (!chosen) return;
    note.textContent = `Reading ${chosen.name}…`;
    problem.textContent = '';
    try {
      set(await readClassFile(chosen));
      note.textContent = /\.(xlsx|xls|pdf)$/i.test(chosen.name) ? 'Check the names and index numbers below before you publish or save.' : '';
    } catch (e) { note.textContent = ''; problem.textContent = e.message; }
  }

  const file = h('input', {
    type: 'file', class: 'vh', accept: '.xlsx,.xls,.pdf,.csv,.txt', 'aria-label': 'Upload a class list',
    onchange: async () => { await read(file.files[0]); file.value = ''; },
  });
  const drop = h('label', {
    class: 'drop',
    ondragover: (e) => { e.preventDefault(); drop.classList.add('over'); },
    ondragleave: () => drop.classList.remove('over'),
    ondrop: (e) => { e.preventDefault(); drop.classList.remove('over'); read(e.dataTransfer.files[0]); },
  }, file, h('strong', {}, 'Upload a class list'), h('span', { class: 'muted' }, 'Excel, PDF or CSV'));

  changed();
  return h('div', { class: 'stack' },
    h('div', { class: 'muted' }, 'Only the students on this list will be able to start the quiz.'),
    drop,
    note,
    h('div', { class: 'or muted' }, 'or paste the list'),
    area,
    h('div', { class: 'row between' }, count, clear),
    h('div', { class: 'muted hint' }, 'One student per line: index number, then name.'),
    problem);
}

function createRoster({ id, key }) {
  const box = h('div', { class: 'stack' });
  const path = `/api/quizzes/${id}/roster?key=${key}`;

  async function load(note) {
    let data;
    try { data = await api(path); } catch (e) { box.replaceChildren(h('p', { class: 'err' }, e.message)); return; }
    const started = new Set(data.started.map((s) => s.idx));
    const listed = new Set(data.students.map((s) => s.idx));
    const absent = data.students.filter((s) => !started.has(s.idx));
    const strangers = data.students.length ? data.started.filter((s) => !listed.has(s.idx)) : [];
    let text = data.students.map((s) => `${s.idx}, ${s.name}`).join('\n');
    const message = h('div', { role: 'status', class: note ? 'ok' : 'err' }, note || '');
    const save = h('button', {
      class: 'primary',
      onclick: async () => {
        save.disabled = true;
        try {
          const out = await api(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
          await load(out.count ? `Saved ${out.count} students.` : 'List removed. Anyone with the link can take the quiz.');
          return;
        } catch (e) { message.className = 'err'; message.textContent = e.message; }
        save.disabled = false;
      },
    }, 'Save class list');
    const people = (title, list) => list.length > 0 && h('div', { class: 'card' },
      h('h2', {}, `${title} (${list.length})`), list.map((s) => h('div', {}, `${s.name} (${s.idx})`)));

    box.replaceChildren(
      h('div', { class: 'card' },
        h('h2', {}, 'Class list'),
        h('p', { class: 'muted', style: 'margin:0' }, data.students.length
          ? `${data.students.length} students. Only they can start this quiz. Empty the box and save to remove the list.`
          : 'No list yet, so anyone with the link can take this quiz.'),
        rosterInput(text, (v) => (text = v)), save, message),
      ...[people('Not started', absent), people('Took it but not on the list', strangers)].filter(Boolean));
  }
  return { box, load };
}
