import test from 'node:test';
import assert from 'node:assert/strict';
import { markAnswers, norm } from '../src/mark.js';
import { validateQuiz } from '../src/validate.js';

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
