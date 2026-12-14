const test = require('node:test');
const assert = require('node:assert/strict');
const { parseCommand, summary, shouldRetainPreview } = require('../scripts/review/controller');
test('commands are explicit and reject trailing or ambiguous input', () => {
  assert.deepEqual(parseCommand('/review classify new a/manual'), { type: 'classify', lane: 'new', document: 'a/manual' });
  assert.equal(parseCommand('Please /review waive peer'), null);
  assert.deepEqual(parseCommand('/review waive director'), { type: 'waive', stage: 'director', reason: '' });
  assert.throws(() => parseCommand('/review assign peer person extra'));
});
test('Director preview survives closure and approval until deployment or cancellation', () => {
  assert.equal(shouldRetainPreview({ kind: 'director', session: '1' }, { status: 'approved' }), true);
  assert.equal(shouldRetainPreview({ kind: 'director', session: '1' }, { status: 'published' }), false);
  assert.equal(shouldRetainPreview({ kind: 'director', session: '1' }, { status: 'cancelled' }), false);
  assert.equal(shouldRetainPreview({ kind: 'content' }, null), false);
});
test('summary distinguishes waiver from approval and does not mention people', () => {
  const text = summary(
    { number: 1, lane: 'new', document: 'a/manual', stages: { peer: { status: 'waived', reviewer: 'alice' } }, authors: ['bob'] },
    null,
  );
  assert.match(text, /waived/i);
  assert.equal(text.includes('@alice'), false);
});

test('preview command takes on or off only', () => {
  assert.deepEqual(parseCommand('/review preview on'), { type: 'preview', mode: 'on' });
  assert.deepEqual(parseCommand('/review preview off'), { type: 'preview', mode: 'off' });
  assert.throws(() => parseCommand('/review preview maybe'));
  assert.throws(() => parseCommand('/review preview'));
});

test('preview defaults follow the PR type, and only code and Director PRs are fixed', () => {
  const { previewDefault, previewEnabled, checkPreviewChoice } = require('../scripts/review/previewPolicy');
  const doc = { documents: ['a/manual'] },
    none = { documents: [] },
    dev = { documents: ['dev/documentation-guide'] };
  assert.deepEqual(previewDefault({ kind: 'content' }, doc), { on: true });
  assert.deepEqual(previewDefault({ kind: 'content', lane: 'major', document: 'a/manual' }, null), { on: true });
  assert.deepEqual(previewDefault({ kind: 'content' }, none), { on: false, locked: 'off' });
  assert.deepEqual(previewDefault({ kind: 'content', lane: 'code' }, doc), { on: false, locked: 'off' });
  assert.deepEqual(previewDefault({ kind: 'content' }, dev), { on: false });
  assert.deepEqual(previewDefault({ kind: 'publication', document: 'a/manual' }, doc), { on: false });
  assert.deepEqual(previewDefault({ kind: 'director', document: 'a/manual' }, null), { on: true, locked: 'on' });
  assert.equal(previewEnabled({ kind: 'content', previewChoice: 'off' }, doc), false);
  assert.equal(previewEnabled({ kind: 'content', previewChoice: 'on' }, dev), true);
  assert.equal(previewEnabled({ kind: 'content', previewChoice: 'on' }, none), false);
  assert.equal(previewEnabled({ kind: 'director', document: 'a/manual', previewChoice: 'off' }, null), true);
  assert.throws(() => checkPreviewChoice({ kind: 'content' }, none, 'on'), /changes no document/);
  assert.throws(() => checkPreviewChoice({ kind: 'director', document: 'a/manual' }, null, 'off'), /always keeps/);
  checkPreviewChoice({ kind: 'content' }, doc, 'off');
  checkPreviewChoice({ kind: 'publication', document: 'a/manual' }, doc, 'on');
});

test('summary tells reviewers when a preview is off and how to turn it on', () => {
  const off = summary({ number: 1, lane: 'major', document: 'a/manual', stages: {}, authors: ['bob'], previewOn: false }, null);
  assert.match(off, /Preview:\*\* off\. .*`\/review preview on`/);
  const none = summary({ number: 1, lane: 'code', stages: {}, authors: ['bob'], previewOn: false, previewLocked: 'off' }, null);
  assert.match(none, /changes no document/);
});
