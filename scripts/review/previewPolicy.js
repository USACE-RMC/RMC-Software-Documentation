'use strict';
// Whether a PR gets a review preview, and which document it shows.
//
// Previews exist so reviewers can read a document. A PR that changes no document has
// nothing to preview (developers build the site locally), and a Director Review PR
// always keeps its preview because the Director request waits for it. Otherwise the
// default follows the PR type, and the author or an administrator can switch it with
// /review preview on|off.

const REFUSE_ON = 'This PR changes no document, so it has no preview. Build the site locally to check site-code changes.';
const REFUSE_OFF = 'A Director Review PR always keeps its preview: the Director request waits for it.';

// scope: documentScope() result for the PR's changed files (null when unknown).
function previewDocument(state, scope) {
  if (state.document) return state.document;
  return scope?.documents?.length === 1 ? scope.documents[0] : null;
}

// Returns { on, locked, reason } where locked names the setting that can't be changed.
function previewDefault(state, scope) {
  if (state.kind === 'director') return { on: true, locked: 'on' };
  if (state.kind === 'publication') return { on: false };
  const document = previewDocument(state, scope);
  if (state.lane === 'code' || !document) return { on: false, locked: 'off' };
  if (state.lane === 'dev' || document.startsWith('dev/')) return { on: false };
  return { on: true };
}

function previewEnabled(state, scope) {
  const fallback = previewDefault(state, scope);
  if (fallback.locked) return fallback.locked === 'on';
  return state.previewChoice ? state.previewChoice === 'on' : fallback.on;
}

// Throws with a reader-facing reason when the requested setting isn't allowed.
function checkPreviewChoice(state, scope, mode) {
  const fallback = previewDefault(state, scope);
  if (fallback.locked === 'off' && mode === 'on') throw Error(REFUSE_ON);
  if (fallback.locked === 'on' && mode === 'off') throw Error(REFUSE_OFF);
}

module.exports = { previewDefault, previewEnabled, previewDocument, checkPreviewChoice, REFUSE_ON, REFUSE_OFF };
