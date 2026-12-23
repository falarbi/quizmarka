// "Generate from slides": reads the file in the browser and sends only its text. Uses h() and api().
const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/';
const JSZIP = 'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js';

const loadScript = (src) => new Promise((resolve, reject) => {
  const tag = document.createElement('script');
  tag.src = src;
  tag.onload = resolve;
  tag.onerror = () => { tag.remove(); reject(new Error('Could not load the file reader. Check your internet and try again.')); };
  document.head.append(tag);
});

// Calls onPage with the text items of each page.
async function openPdf(file, onPage) {
  const pdfjs = await import(PDFJS + 'pdf.min.mjs');
  // A worker cannot be started straight from another website, so start a local one that imports it.
  pdfjs.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([`import '${PDFJS}pdf.worker.min.mjs';`], { type: 'text/javascript' }));
  const task = pdfjs.getDocument({ data: await file.arrayBuffer() });
  const doc = await task.promise;
  for (let n = 1; n <= Math.min(doc.numPages, 300); n++) onPage((await (await doc.getPage(n)).getTextContent()).items);
  await task.destroy();
}

async function readPdf(file) {
  const pages = [];
  await openPdf(file, (items) => pages.push(items.map((i) => i.str + (i.hasEOL ? '\n' : '')).join(' ')));
  return pages.join('\n\n');
}

async function readPptx(file) {
  if (!window.JSZip) await loadScript(JSZIP);
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const number = (name) => Number(name.match(/(\d+)\.xml$/)[1]);
  const names = Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => number(a) - number(b));
  const slides = [];
  for (const name of names) {
    const xml = new DOMParser().parseFromString(await zip.files[name].async('string'), 'application/xml');
    slides.push([...xml.getElementsByTagName('a:p')]
      .map((p) => [...p.getElementsByTagName('a:t')].map((t) => t.textContent).join(''))
      .filter((line) => line.trim())
      .join('\n'));
  }
  return slides.join('\n\n');
}

async function readNotes(file) {
  if (file.size > 25 * 1024 * 1024) throw new Error('That file is over 25 MB. Save a smaller copy, or paste the text.');
  const name = file.name.toLowerCase();
  if (name.endsWith('.pdf')) return readPdf(file);
  if (name.endsWith('.pptx')) return readPptx(file);
  if (name.endsWith('.txt')) return file.text();
  throw new Error('Choose a PDF, PowerPoint (.pptx) or text file. For an old .ppt, open it and save it as .pptx.');
}

// onQuestions receives the drafted questions. locked() is true while sign-in is needed.
function createGenerator({ onQuestions, locked }) {
  let text = '';
  let count = 10;
  let type = 'mcq';
  const status = h('div', { role: 'status' });
  const say = (cls, message) => { status.className = cls; status.textContent = message; };
  const area = h('textarea', { 'aria-label': 'Lecture notes', rows: '8', placeholder: 'The text from your slides appears here. You can also paste notes.', oninput: () => { text = area.value; size(); } });
  const sizeLine = h('div', { class: 'muted hint' });
  const size = () => {
    sizeLine.textContent = !text.trim() ? '' : text.length > 30000
      ? 'These notes are long, so questions will be drawn from parts spread across them.'
      : `${text.trim().split(/\s+/).length} words`;
  };

  async function read(file) {
    if (!file) return;
    say('muted', `Reading ${file.name}…`);
    try {
      const out = (await readNotes(file)).trim();
      if (out.length < 200) throw new Error('Hardly any text was found. Slides that are only pictures or scans cannot be read. Paste the text instead.');
      text = area.value = out;
      size();
      say('ok', `Read ${file.name}. Now choose how many questions.`);
    } catch (e) { say('err', e.message || 'That file could not be read.'); }
  }

  const input = h('input', {
    type: 'file', class: 'vh', accept: '.pdf,.pptx,.txt', 'aria-label': 'Upload your slides',
    onchange: async () => { await read(input.files[0]); input.value = ''; },
  });
  const drop = h('label', {
    class: 'drop',
    ondragover: (e) => { e.preventDefault(); drop.classList.add('over'); },
    ondragleave: () => drop.classList.remove('over'),
    ondrop: (e) => { e.preventDefault(); drop.classList.remove('over'); read(e.dataTransfer.files[0]); },
  }, input, h('strong', {}, 'Upload your slides'), h('span', { class: 'muted' }, 'PDF or PowerPoint (.pptx)'));

  const choices = (label, list, current, pick) => {
    const buttons = list.map(([value, name]) => h('button', {
      type: 'button', class: 'small preset', 'aria-pressed': String(value === current),
      onclick: () => { pick(value); buttons.forEach((b) => b.setAttribute('aria-pressed', String(b === buttons[list.findIndex((x) => x[0] === value)]))); },
    }, name));
    return h('div', { class: 'field' }, label, h('div', { class: 'row' }, buttons));
  };

  const go = h('button', {
    type: 'button', class: 'primary',
    onclick: async () => {
      if (locked()) return say('err', 'Sign in with Google first, in the "Your account" box.');
      if (text.trim().length < 200) return say('err', 'Add your slides or paste more notes first.');
      go.disabled = true;
      go.textContent = 'Writing questions…';
      say('muted', 'This can take up to a minute. Keep this page open.');
      try {
        const { questions } = await api('/api/generate', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ text: text.slice(0, 120000), count, type }),
        });
        say('', '');
        onQuestions(questions, count);
      } catch (e) { say('err', e.message); }
      go.disabled = false;
      go.textContent = 'Generate questions';
    },
  }, 'Generate questions');

  const card = h('div', { class: 'card' },
    h('h2', {}, 'Generate from slides'),
    drop,
    area,
    sizeLine,
    choices('How many questions?', [[5, '5'], [10, '10'], [15, '15'], [20, '20']], count, (v) => (count = v)),
    choices('What kind?', [['mcq', 'Multiple choice'], ['short', 'Short answer'], ['mix', 'Mix']], type, (v) => (type = v)),
    go,
    status,
    h('div', { class: 'muted hint' }, 'The text is sent to Cloudflare\'s AI to write the questions, and QuizMarka does not save it. AI can make mistakes, so check every answer.'));
  return { card };
}
