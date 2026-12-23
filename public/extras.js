// Time savers for lecturers: the unfinished quiz saves itself, and the classroom screen.
// Uses h() and api() from index.html.

const draftKey = (owner) => (window.DRAFT_PREFIX || 'qm:draft:') + owner; // the test page keeps its own drafts
const FIELDS = ['title', 'minutes', 'shuffle', 'showScore', 'questions']; // the class list is never stored here

function readDraft(owner) {
  try {
    const d = JSON.parse(localStorage.getItem(draftKey(owner)) || 'null');
    return d && Array.isArray(d.questions) && d.questions.length ? d : null;
  } catch { return null; }
}
function writeDraft(owner, state) {
  try { localStorage.setItem(draftKey(owner), JSON.stringify(Object.fromEntries(FIELDS.map((f) => [f, state[f]])))); } catch { /* storage may be blocked */ }
}
function dropDraft(owner) {
  try { localStorage.removeItem(draftKey(owner)); } catch { /* storage may be blocked */ }
}

// A full-screen page for the projector: a big code and live counts. No names, scores or lecturer link.
function openClassroomScreen({ title, url, minutes }) {
  const qr = h('div', { class: 'qr' });
  const started = h('strong', {}, '0');
  const submitted = h('strong', {}, '0');
  const back = location.pathname + location.search;
  const close = () => {
    history.replaceState(null, '', back);
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('fullscreenchange', onFull);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    screen.remove();
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  let wasFull = false;
  const onFull = () => { if (document.fullscreenElement) wasFull = true; else if (wasFull) close(); };
  const button = h('button', { type: 'button', onclick: close }, 'Close');
  const screen = h('div', { class: 'projector', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Classroom screen' },
    button,
    h('h1', {}, title || 'Quiz'),
    h('p', {}, minutes ? `Scan to start · ${minutes} minutes` : 'Scan to start'),
    qr,
    h('div', { class: 'mono' }, url),
    h('div', { class: 'counts' },
      h('div', {}, started, h('span', {}, 'joined')),
      h('div', {}, submitted, h('span', {}, 'submitted'))));
  document.body.append(screen);
  history.replaceState(null, '', '/?screen'); // keeps the private lecturer link off the projector
  if (window.QRCode) new QRCode(qr, { text: url, width: 640, height: 640 });
  else qr.append('Open the link below.');
  document.addEventListener('keydown', onKey);
  document.addEventListener('fullscreenchange', onFull);
  screen.requestFullscreen?.().catch(() => {});
  button.focus();
  return {
    update(attempts) {
      started.textContent = attempts.length;
      submitted.textContent = attempts.filter((a) => a.submitted_at).length;
    },
  };
}
