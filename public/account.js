// The "Your account" card: sign in with Google and see your quizzes on any device.
// Uses h(), api(), loadSaved(), forget(), useAgain() and dropDraft().
function createAccount(onChange) {
  let signedEmail = null;
  let signedOut = false; // true only when sign-in is required and nobody is signed in
  let required = null; // null until the server has said whether sign-in is on
  const setSignedOut = (value) => { signedOut = value; onChange(); };
  const card = h('div', { class: 'card', hidden: true });
  const post = (path, body) =>
    api(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
  const show = (...kids) => card.replaceChildren(h('h2', {}, 'Your account'), ...kids.flat().filter(Boolean));
  const message = () => h('div', { role: 'status', class: 'err' });

  // Runs a button's job once at a time and shows any error under it.
  const button = (label, cls, box, job) =>
    h('button', {
      class: cls,
      onclick: async (e) => {
        const b = e.currentTarget;
        b.disabled = true;
        box.textContent = '';
        try { await job(); } catch (err) { box.textContent = err.message; }
        b.disabled = false;
      },
    }, label);

  let clientId = null;
  let googleScript = null;
  const loadGoogle = () => (googleScript ||= new Promise((resolve, reject) => {
    const tag = document.createElement('script');
    tag.src = 'https://accounts.google.com/gsi/client';
    tag.onload = resolve;
    tag.onerror = () => { googleScript = null; tag.remove(); reject(new Error('Could not load Google sign-in. Check your internet and refresh.')); };
    document.head.append(tag);
  }));

  async function askSignIn() {
    setSignedOut(true);
    const slot = h('div');
    const box = message();
    show(
      h('p', { class: 'muted', style: 'margin:0' }, 'Sign in to publish quizzes and see them on any device.'),
      slot,
      box);
    try {
      await loadGoogle();
      google.accounts.id.initialize({
        client_id: clientId,
        callback: async ({ credential }) => {
          box.textContent = '';
          try {
            const { email } = await post('/api/auth/google', { credential });
            await showQuizzes(email);
          } catch (err) { box.textContent = err.message; }
        },
      });
      google.accounts.id.renderButton(slot, { theme: 'outline', size: 'large', text: 'signin_with', width: 240 });
    } catch (err) { box.textContent = err.message; }
  }

  async function showQuizzes(email, note) {
    signedEmail = email;
    setSignedOut(false);
    const box = message();
    const signOut = button('Sign out', 'small', box, async () => {
      await post('/api/auth/sign-out');
      dropDraft(signedEmail); // leave nothing behind on a shared computer
      signedEmail = null;
      location.assign('/'); // start clean, so the next person does not see this draft or class list
    });
    let quizzes;
    try {
      ({ quizzes } = await api('/api/my/quizzes'));
    } catch (err) {
      box.textContent = err.message;
      return show(box, signOut);
    }
    // Only quizzes that nobody owns yet can be added, so another lecturer's are never offered.
    const device = loadSaved().map(({ id, key }) => ({ id, key }));
    let loose = [];
    if (device.length) {
      try {
        const { ids } = await post('/api/my/claimable', { quizzes: device });
        loose = device.filter((q) => ids.includes(q.id));
      } catch { /* the list below still works */ }
    }
    const day = (ms) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
    show(
      h('div', { class: 'muted' }, `Signed in as ${email}`),
      note && h('div', { class: 'ok' }, note),
      quizzes.length > 0 && h('button', { type: 'button', onclick: () => showMarks() }, 'Open marks book'),
      h('h2', {}, `My quizzes (${quizzes.length})`),
      quizzes.length
        ? quizzes.map((q) => h('div', {},
            h('a', { href: `/?quiz=${q.id}&key=${q.key}` }, q.title),
            h('div', { class: 'row between' },
              h('span', { class: 'muted hint' }, `${day(q.created_at)} · ${q.submitted} submitted`),
              h('button', { type: 'button', class: 'small', 'aria-label': `Use ${q.title} again`, onclick: () => useAgain(q.id, q.key) }, 'Use again'))))
        : h('p', { class: 'muted', style: 'margin:0' }, 'Quizzes you publish with this account appear here.'),
      loose.length > 0 && h('p', { class: 'muted hint', style: 'margin:0' }, 'Some quizzes made on this device are not on any account. Add them only if they are yours.'),
      loose.length > 0 && button(`Add ${loose.length} from this device`, '', box, async () => {
        const { added } = await post('/api/my/claim', { quizzes: loose });
        forget(loose.map((q) => q.id));
        await showQuizzes(email, `Added ${added}.`);
      }),
      signOut,
      box);
  }

  async function load() {
    try {
      const me = await api('/api/auth/me');
      clientId = me.clientId;
      required = me.available;
      signedEmail = me.email;
      onChange();
      card.hidden = !me.available;
      if (!me.available) return;
      if (me.email) await showQuizzes(me.email);
      else askSignIn();
    } catch { card.hidden = true; }
  }

  return { card, load, locked: () => signedOut, required: () => required, email: () => signedEmail };
}
