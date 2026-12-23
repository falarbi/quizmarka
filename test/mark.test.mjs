import test from 'node:test';
import assert from 'node:assert/strict';
import { markAnswers, norm } from '../src/mark.js';
import { validateQuiz } from '../src/validate.js';
import { editScheme, buildReview, buildCsv } from '../src/review.js';
import { parseRoster, nameMatches } from '../src/roster.js';
import { parseGeo, checkLocation } from '../src/geo.js';
import { verifyGoogle } from '../src/auth.js';
import { generateQuestions, parseQuestions, sampleText } from '../src/generate.js';

const questions = [
  { type: 'mcq', text: 'q1', options: ['a', 'b', 'c'], correct: 0, marks: 1 },
  { type: 'short', text: 'q2', accepted: ['Supply Chain Management', 'SCM'], marks: 2 },
];

test('norm ignores case, punctuation and extra spaces', () => {
  assert.equal(norm('  Supply   Chain, Management. '), 'supply chain management');
});

test('all correct', () => {
  const r = markAnswers(questions, [0, 'scm']);
  assert.deepEqual([r.score, r.total], [3, 3]);
});

test('wrong and missing answers score zero', () => {
  const r = markAnswers(questions, [1, '']);
  assert.deepEqual([r.score, r.total], [0, 3]);
  assert.deepEqual(markAnswers(questions, undefined).score, 0);
});

test('mcq answer must be the right number, not a string', () => {
  assert.equal(markAnswers(questions, ['0', 'x']).score, 0);
});

test('short answer accepts any listed form', () => {
  assert.equal(markAnswers(questions, [1, 'supply chain management!']).score, 2);
});

test('validateQuiz accepts a good quiz and rejects bad ones', () => {
  const good = { title: 'T', minutes: 10, questions };
  assert.ok(validateQuiz(good).quiz);
  assert.ok(validateQuiz({ ...good, minutes: 0 }).error);
  assert.ok(validateQuiz({ ...good, title: ' ' }).error);
  assert.ok(validateQuiz({ ...good, questions: [{ type: 'mcq', text: 'x', options: ['a'], correct: 0, marks: 1 }] }).error);
  assert.ok(validateQuiz({ ...good, questions: [{ type: 'mcq', text: 'x', options: ['a', 'b'], correct: 5, marks: 1 }] }).error);
  assert.ok(validateQuiz({ ...good, questions: [{ type: 'short', text: 'x', accepted: [], marks: 1 }] }).error);
});

test('two correct options and "everyone gets the marks"', () => {
  const two = [{ ...questions[0], alsoCorrect: [2] }, questions[1]];
  assert.equal(markAnswers(two, [2, '']).score, 1);
  const free = [questions[0], { ...questions[1], free: true }];
  assert.equal(markAnswers(free, [1, '']).score, 2);
});

test('a mark set by hand wins, including half marks', () => {
  const r = markAnswers(questions, [0, 'wrong'], { 1: { marks: 1.5, note: 'partly right' } });
  assert.equal(r.score, 2.5);
  assert.equal(r.detail[1].overridden, true);
});

test('accepting an answer changes the scheme, and the last one cannot be removed', () => {
  const qs = structuredClone(questions);
  assert.equal(editScheme(qs, { question: 1, action: 'accept', value: 'Supply Chain Mgmt' }), null);
  assert.equal(markAnswers(qs, [1, 'supply chain mgmt.']).score, 2);
  qs[1].accepted = ['SCM'];
  assert.ok(editScheme(qs, { question: 1, action: 'unaccept', value: 'scm' }));
  assert.ok(editScheme(qs, { question: 0, action: 'correct', set: [] }));
  assert.ok(editScheme(qs, { question: 9, action: 'free' }));
});

test('review statistics and CSV', () => {
  const rows = [
    { id: 'a', name: 'A', idx: '1', submitted_at: 1, score: 3, total: 3, answers: '[0,"scm"]' },
    { id: 'b', name: '=B', idx: '2', submitted_at: 1, score: 0, total: 3, answers: '[1,"logistics"]' },
    { id: 'c', name: 'C', idx: '3', submitted_at: null },
  ];
  const r = buildReview(questions, rows);
  assert.equal(r.summary.count, 2);
  assert.equal(r.summary.average, 1.5);
  assert.equal(r.questions[0].stats.pct, 50);
  assert.deepEqual(r.questions[0].stats.options, [1, 1, 0]);
  assert.equal(r.questions[1].stats.groups.length, 2);
  const csv = buildCsv(questions, rows);
  assert.match(csv, /"Q1 \(1\)","Q2 \(2\)"/);
  assert.match(csv, /"'=B"/);
});

test('class list accepts common layouts and rejects bad lines', () => {
  const r = parseRoster('Name,Index number\n1234 567, Ama Mensah\nKofi Boateng\t999\n3,"Esi Owusu",5550001\n777 Yaw Addo\nMensah, Akua, 888');
  assert.deepEqual(r.roster, { 1234567: 'Ama Mensah', 999: 'Kofi Boateng', 5550001: 'Esi Owusu', 777: 'Yaw Addo', 888: 'Mensah Akua' });
  assert.equal(parseRoster('').roster, null);
  assert.ok(parseRoster('1, A B\n1, C D').error);
  assert.ok(parseRoster('12 Ama\nKofi').error);
  assert.ok(nameMatches('mensah ama', 'Ama K. Mensah'));
  assert.ok(!nameMatches('Kofi Boateng', 'Ama Mensah'));
});

test('location check: near passes, far and vague fail', () => {
  const room = { lat: 6.6745, lng: -1.5716, radius: 100 };
  const at = (north, accuracy = 20) => ({ lat: room.lat + north / 111195, lng: room.lng, accuracy });
  assert.equal(checkLocation(room, at(50)), null);
  assert.equal(checkLocation(room, at(180, 90)), null);
  assert.match(checkLocation(room, at(400)), /out of range: about 400 m/);
  assert.match(checkLocation(room, at(0, 3000)), /not precise/);
  assert.ok(checkLocation(room, undefined));
  assert.ok(parseGeo({ lat: 1, lng: 2, radius: 5 }).error);
  assert.equal(parseGeo(null).geo, null);
});

test('Google sign-in token: only a genuine, current token for this app is accepted', async () => {
  const rsa = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) };
  const pair = await crypto.subtle.generateKey(rsa, true, ['sign', 'verify']);
  const keys = [{ ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'k1' }];
  const part = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
  const good = { iss: 'https://accounts.google.com', aud: 'me', exp: Date.now() / 1000 + 600, email: 'A@Uni.edu', email_verified: true };
  const make = async (claims) => {
    const data = `${part({ alg: 'RS256', kid: 'k1' })}.${part(claims)}`;
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(data));
    return `${data}.${Buffer.from(sig).toString('base64url')}`;
  };
  assert.equal(await verifyGoogle(await make(good), 'me', keys), 'a@uni.edu');
  for (const bad of [{ aud: 'other' }, { exp: 1 }, { iss: 'evil' }, { email_verified: false }]) {
    assert.equal(await verifyGoogle(await make({ ...good, ...bad }), 'me', keys), null);
  }
  const [head, , sig] = (await make(good)).split('.');
  assert.equal(await verifyGoogle(`${head}.${part({ ...good, email: 'x@y.com' })}.${sig}`, 'me', keys), null);
  assert.equal(await verifyGoogle('junk', 'me', keys), null);
});

test('generated questions: broken ones are dropped and the right option stays right', () => {
  const reply = { response: { questions: [
    { type: 'mcq', text: 'Good?', options: ['right', 'b', 'c', 'd'], correct: 0 },
    { type: 'mcq', text: 'Three options', options: ['a', 'b', 'c'], correct: 0 },
    { type: 'mcq', text: 'Repeated', options: ['a', 'A', 'c', 'd'], correct: 0 },
    { type: 'mcq', text: 'No answer', options: ['a', 'b', 'c', 'd'], correct: 7 },
    { type: 'short', text: 'Term?', accepted: ['SCM', 'scm', 'Supply chain management'] },
    { type: 'short', text: 'Nothing accepted', accepted: [] },
  ] } };
  const out = parseQuestions(reply, 10, () => 0);
  assert.deepEqual(out.map((q) => q.text), ['Good?', 'Term?']);
  assert.equal(out[0].options[out[0].correct], 'right');
  assert.notEqual(out[0].correct, 0);
  assert.equal(out[1].accepted.length, 2);
  assert.equal(parseQuestions({ response: 'Sure! {"questions":[{"type":"short","text":"q","accepted":["a"]}]}' }, 5).length, 1);
  assert.equal(parseQuestions({ response: 'no json' }, 5).length, 0);
  assert.ok(sampleText('x'.repeat(100000)).length <= 30000);
  assert.ok(sampleText('a'.repeat(50000) + 'END').endsWith('END'));
});

test('generation retries without strict mode when the model cannot meet it', async () => {
  const calls = [];
  const AI = { run: async (model, input) => {
    calls.push(!!input.response_format);
    if (input.response_format) throw new Error("JSON Mode couldn't be met");
    return { response: '{"questions":[{"type":"short","text":"q","accepted":["a"]}]}' };
  } };
  assert.equal((await generateQuestions({ AI }, { text: 'notes', count: 5, type: 'mix' })).length, 1);
  assert.deepEqual(calls, [true, false]);
});

test('class list files: finds index and name in PDF lines and spreadsheet rows', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../public/classfile.js', import.meta.url), 'utf8');
  const { studentFromLine, studentsFromRows } = new Function(`${src}; return { studentFromLine, studentsFromRows };`)();
  assert.equal(studentFromLine('3  10234567  MENSAH, Ama Serwaa  F'), '10234567, MENSAH Ama Serwaa');
  assert.equal(studentFromLine('1. Kofi Boateng BA/2023/014'), 'BA/2023/014, Kofi Boateng');
  for (const junk of ['Page 1 of 3', 'Printed 23/12/2026', 'No. Index Number Name', 'BSc Business Administration 2026']) {
    assert.equal(studentFromLine(junk), null, junk);
  }
  assert.deepEqual(studentsFromRows([
    ['Class of 2026'],
    ['S/N', 'Surname', 'Other Names', 'Phone Number', 'Index Number', 'Programme Name'],
    ['1', 'Mensah', 'Ama', '0244000000', '10234567', 'BSc Admin'],
    ['', '', '', '', '', ''],
  ]), ['10234567, Mensah Ama']);
  assert.deepEqual(studentsFromRows([['10234568', 'Kofi Boateng', 'kofi1234@uni.edu']]), ['10234568, Kofi Boateng']);
});

test('marks book: best N, missed quizzes, class list names and safe CSV', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../public/marks.js', import.meta.url), 'utf8');
  const { computeMarks, marksCsv } = new Function(`${src}; return { computeMarks, marksCsv };`)();
  const quizzes = [{ id: 'a', title: 'One', roster: '{"101":"Ama Mensah","103":"Esi Owusu"}' }, { id: 'b', title: 'Two' }, { id: 'c', title: 'Three' }];
  const done = (quiz_id, idx, name, score) => ({ quiz_id, idx, name, score, total: 10, submitted_at: 1 });
  const attempts = [done('a', '101', 'ama', 8), done('b', '101', 'ama', 6), done('c', '101', 'ama', 2), done('a', '102', '=HACK()', 10),
    { quiz_id: 'b', idx: '102', name: '=HACK()', score: null, total: null, submitted_at: null }, done('zz', '999', 'other', 10)];
  const out = computeMarks(quizzes, attempts, { best: 2, outOf: 30 });
  assert.deepEqual(out.map((s) => [s.idx, s.name, s.mark, s.taken]), [['101', 'Ama Mensah', 21, 3], ['102', '=HACK()', 15, 1], ['103', 'Esi Owusu', 0, 0]]);
  assert.equal(computeMarks(quizzes, attempts, { best: 0, outOf: 30 })[0].mark, 16);
  const csv = marksCsv(quizzes, out, 30);
  assert.ok(csv.includes(`"'=HACK()"`));
  assert.ok(csv.startsWith('"Index number","Name","One (%)"'));
});

test('question file: reads multiple choice and short answer, and names the bad row', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
  const { parseCsv, questionsFromRows } = new Function(`${read('../public/questionfile.js')}; return { parseCsv, questionsFromRows };`)();
  const sample = questionsFromRows(parseCsv(read('../public/sample-questions.csv')));
  assert.equal(sample.length, 10);
  assert.equal(sample[1].options[sample[1].correct], 'Demand swings');
  assert.deepEqual(sample[8], { type: 'short', text: sample[8].text, accepted: ['3PL'], marks: 1 });
  const rows = parseCsv('Question;Option A;Option B;Answer;Marks\r\n"Say ""hi""; ok?";yes;no;no;3\r\n');
  assert.deepEqual(questionsFromRows(rows), [{ type: 'mcq', text: 'Say "hi"; ok?', options: ['yes', 'no'], correct: 1, marks: 3 }]);
  assert.throws(() => questionsFromRows([['Question', 'Option A', 'Option B', 'Answer'], ['q', 'x', 'y', 'C']]), /Row 2/);
  assert.throws(() => questionsFromRows([['Name', 'Mark']]), /heading row/);
});
