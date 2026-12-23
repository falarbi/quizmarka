// Import questions from an Excel or CSV file. Uses h() from index.html and the Excel readers in classfile.js.

// CSV with quoted cells. Some Excel settings separate with ";" instead of ",".
function parseCsv(text) {
  text = text.replace(/^\ufeff/, '');
  const head = text.split('\n')[0];
  const sep = head.split(';').length > head.split(',').length ? ';' : ',';
  const rows = [[]];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (ch === '"' && !cell) quoted = true;
    else if (ch === sep) { rows.at(-1).push(cell); cell = ''; }
    else if (ch === '\n') { rows.at(-1).push(cell); cell = ''; rows.push([]); }
    else if (ch !== '\r') cell += ch;
  }
  rows.at(-1).push(cell);
  return rows;
}

// Headings: Question, Option A … Option F, Answer, Marks.
// With options it is multiple choice (answer is a letter or the option's text). Without, it is short answer.
function questionsFromRows(rows) {
  const clean = (v) => String(v ?? '').trim();
  const top = rows.findIndex((r) => r.some((c) => /^question$/i.test(clean(c))));
  if (top < 0) throw new Error('The file needs a heading row with "Question" and "Answer". Download the sample file to see the layout.');
  const heads = rows[top].map((c) => clean(c).toLowerCase());
  const at = (name) => heads.indexOf(name);
  const optionAt = ['a', 'b', 'c', 'd', 'e', 'f'].map((l) => at('option ' + l));
  if (at('answer') < 0) throw new Error('The heading row needs an "Answer" column.');

  const out = [];
  rows.slice(top + 1).forEach((row, i) => {
    if (row.every((c) => !clean(c))) return;
    const line = top + i + 2;
    const fail = (why) => { throw new Error(`Row ${line}: ${why}`); };
    const text = clean(row[at('question')]);
    const answer = clean(row[at('answer')]);
    const marksText = at('marks') < 0 ? '' : clean(row[at('marks')]);
    const marks = marksText ? Number(marksText) : 1;
    if (!text) fail('the question is empty.');
    if (!answer) fail('the answer is empty.');
    if (!Number.isInteger(marks) || marks < 1 || marks > 20) fail('marks must be a whole number from 1 to 20.');
    const options = optionAt.map((k) => (k < 0 ? '' : clean(row[k])));
    while (options.length && !options.at(-1)) options.pop();
    if (!options.length) {
      const accepted = answer.split(/[;|]/).map((a) => a.trim()).filter(Boolean);
      return out.push({ type: 'short', text, accepted, marks });
    }
    if (options.length < 2 || options.some((o) => !o)) fail('fill the options from A without gaps, at least two.');
    let correct = options.findIndex((o) => o.toLowerCase() === answer.toLowerCase());
    if (correct < 0 && /^[a-f]$/i.test(answer)) correct = answer.toLowerCase().charCodeAt(0) - 97;
    if (correct < 0 || correct >= options.length) fail('the answer must be an option letter, or match one option exactly.');
    out.push({ type: 'mcq', text, options, correct, marks });
  });
  if (!out.length) throw new Error('No questions were found under the headings.');
  if (out.length > 100) throw new Error('A quiz can have at most 100 questions.');
  return out;
}

// The "Import from a file" button. onQuestions receives the list.
function questionImport(onQuestions) {
  const problem = h('div', { class: 'err', role: 'alert' });
  const file = h('input', {
    type: 'file', class: 'vh', accept: '.xlsx,.xls,.csv', 'aria-label': 'Import questions from a file',
    onchange: async () => {
      const chosen = file.files[0];
      file.value = '';
      if (!chosen) return;
      problem.textContent = '';
      try {
        const name = chosen.name.toLowerCase();
        if (!/\.(xlsx|xls|csv)$/.test(name)) throw new Error('Choose an Excel or CSV file.');
        if (chosen.size > 5 * 1024 * 1024) throw new Error('That file is over 5 MB.');
        const rows = name.endsWith('.csv') ? parseCsv(await chosen.text())
          : await (name.endsWith('.xls') ? readXlsRows(chosen) : readXlsxRows(chosen));
        onQuestions(questionsFromRows(rows));
      } catch (e) { problem.textContent = e.message; }
    },
  });
  return h('div', { class: 'stack' },
    h('label', { class: 'drop' }, file, h('strong', {}, 'Import questions'), h('span', { class: 'muted' }, 'Excel or CSV file')),
    h('a', { class: 'muted hint', href: '/sample-questions.csv', download: 'QuizMarka sample questions.csv' }, 'Download a sample file to fill in'),
    problem);
}
