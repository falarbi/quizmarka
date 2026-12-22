// Class list: the paste box, and the lecturer's "Class list" tab. Uses h() and api() from index.html.
function rosterInput(value, onInput) {
  const area = h('textarea', { 'aria-label': 'Class list', placeholder: '1234567, Ama Mensah\n1234568, Kofi Boateng', value, oninput: () => onInput(area.value) });
  const file = h('input', {
    type: 'file', accept: '.csv,.txt,text/csv,text/plain', 'aria-label': 'Choose a CSV file',
    onchange: async () => {
      if (!file.files[0]) return;
      area.value = await file.files[0].text();
      onInput(area.value);
    },
  });
  return h('div', { class: 'stack' },
    h('div', { class: 'muted' }, 'One student per line: index number and name. Paste two columns from Excel, or choose a CSV file.'),
    area, file);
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
