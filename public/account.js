// The "Your account" card: sign in with Google and see your quizzes on any device.
// Uses h(), api() and loadSaved() from index.html.
function createAccount(onChange) {
  let signedOut = false; // true only when sign-in is required and nobody is signed in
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
    setSignedOut(false);
    const box = message();
    const signOut = button('Sign out', 'small', box, async () => {
      await post('/api/auth/sign-out');
      askSignIn();
    });
    let quizzes;
    try {
      ({ quizzes } = await api('/api/my/quizzes'));
    } catch (err) {
      box.textContent = err.message;
      return show(box, signOut);
    }
    const mine = new Set(quizzes.map((q) => q.id));
    const unclaimed = loadSaved().filter((s) => !mine.has(s.id));
    show(
      h('div', { class: 'muted' }, `Signed in as ${email}`),
      note && h('div', { class: 'ok' }, note),
      quizzes.length
        ? quizzes.map((q) => h('a', { href: `/?quiz=${q.id}&key=${q.key}` }, `${q.title} (${q.id})`))
        : h('p', { class: 'muted', style: 'margin:0' }, 'Quizzes you publish while signed in appear here.'),
      unclaimed.length > 0 && button(`Add ${unclaimed.length} from this device`, '', box, async () => {
        const { added } = await post('/api/my/claim', { quizzes: unclaimed.map(({ id, key }) => ({ id, key })) });
        await showQuizzes(email, added ? `Added ${added}.` : 'Those quizzes belong to another account or no longer exist.');
      }),
      signOut,
      box);
  }

  async function load() {
    try {
      const me = await api('/api/auth/me');
      clientId = me.clientId;
      card.hidden = !me.available;
      if (!me.available) return;
      if (me.email) await showQuizzes(me.email);
      else askSignIn();
    } catch { card.hidden = true; }
  }

  return { card, load, locked: () => signedOut };
}
