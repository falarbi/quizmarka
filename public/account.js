// The "Your account" card: sign in by email code and see your quizzes on any device.
// Uses h(), api() and loadSaved() from index.html.
function createAccount() {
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

  function askEmail() {
    const email = h('input', { type: 'email', autocomplete: 'email', class: 'text', 'aria-label': 'Email address', placeholder: 'you@example.com' });
    const box = message();
    show(
      h('p', { class: 'muted', style: 'margin:0' }, 'Sign in to keep your quizzes and see them on any device.'),
      email,
      button('Email me a code', '', box, async () => {
        await post('/api/auth/code', { email: email.value });
        askCode(email.value.trim());
      }),
      box);
  }

  function askCode(email) {
    const code = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '6', 'aria-label': '6-digit code', placeholder: '6-digit code' });
    const box = message();
    show(
      h('p', { class: 'muted', style: 'margin:0' }, `We sent a code to ${email}. Check your spam folder too.`),
      code,
      button('Sign in', 'primary', box, async () => {
        await post('/api/auth/verify', { email, code: code.value });
        await showQuizzes(email);
      }),
      h('button', { class: 'small', onclick: askEmail }, 'Use a different email'),
      box);
  }

  async function showQuizzes(email, note) {
    const box = message();
    const signOut = button('Sign out', 'small', box, async () => {
      await post('/api/auth/sign-out');
      askEmail();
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
      card.hidden = !me.available && !me.email;
      if (me.email) await showQuizzes(me.email);
      else askEmail();
    } catch { card.hidden = true; }
  }

  return { card, load };
}
