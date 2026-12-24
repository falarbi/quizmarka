// Test page only: "Generate from topic". The AI writes questions from a topic, with no slides. Uses h() and api().
function createTopicGenerator({ onQuestions, locked }) {
  const form = { topic: '', level: 'First year', difficulty: 'medium', note: '', count: 10, type: 'mcq' };
  let spare = [];
  let batch = 0; // spares only fit questions from the same request
  const status = h('div', { role: 'status' });
  const say = (cls, message) => { status.className = cls; status.textContent = message; };

  const choices = (label, key, list) => {
    const buttons = list.map(([value, name]) => h('button', {
      type: 'button', class: 'small preset', 'aria-pressed': String(value === form[key]),
      onclick: (e) => { form[key] = value; buttons.forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget))); },
    }, name));
    return h('div', { class: 'field' }, label, h('div', { class: 'row' }, buttons));
  };
  const textField = (label, key, placeholder) => h('label', { class: 'field' }, label,
    h('input', { type: 'text', maxlength: key === 'topic' ? '200' : '300', placeholder, oninput: (e) => (form[key] = e.target.value) }));

  const go = h('button', {
    type: 'button', class: 'primary',
    onclick: async () => {
      if (locked()) return say('err', 'Sign in with Google first, in the "Your account" box.');
      if (form.topic.trim().length < 3) return say('err', 'Type a topic first.');
      go.disabled = true;
      go.textContent = 'Writing questions…';
      say('muted', 'This can take up to a minute. Keep this page open.');
      const asked = form.count;
      try {
        const { questions } = await api('/api/generate', {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(form),
        });
        const id = (batch = Date.now());
        const marked = questions.map((q) => ({ ...q, fromTopic: id }));
        spare = marked.slice(asked);
        say('', '');
        onQuestions(marked.slice(0, asked), asked);
      } catch (e) { say('err', e.message); }
      go.disabled = false;
      go.textContent = 'Generate questions';
    },
  }, 'Generate questions');

  const card = h('div', { class: 'card' },
    h('h2', {}, 'Generate from topic'),
    textField('Topic', 'topic', 'e.g. Economic order quantity'),
    choices('Level', 'level', ['First year', 'Second year', 'Third year', 'Final year', 'Postgraduate'].map((v) => [v, v])),
    choices('Difficulty', 'difficulty', [['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']]),
    choices('How many questions?', 'count', [[5, '5'], [10, '10'], [15, '15'], [20, '20']]),
    choices('What kind?', 'type', [['mcq', 'Multiple choice'], ['short', 'Short answer'], ['mix', 'Mix']]),
    textField('Anything else? (optional)', 'note', 'e.g. include calculations, use Ghanaian business examples'),
    go,
    status,
    h('div', { class: 'muted hint' }, 'The AI writes these from its own knowledge and can be wrong. Check every answer before you publish.'));

  return { card, spares: (id) => (id === batch ? spare.length : 0), take: () => spare.shift() };
}
