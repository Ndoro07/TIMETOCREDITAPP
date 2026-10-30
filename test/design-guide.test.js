'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const root = join(__dirname, '..');
const read = (file) => readFileSync(join(root, file), 'utf8');

test('user guide includes accessible landmarks and all four roles', () => {
  const guide = read('frontend/guide.html');
  assert.match(guide, /<main id="main">/);
  assert.match(guide, /class="skip-link" href="#main"/);
  for (const role of ['administrator', 'librarian', 'volunteer', 'library-user']) {
    assert.match(guide, new RegExp('id="' + role + '"'));
  }
  assert.match(guide, /aria-label="Choose your role"/);
});

test('home and protected workspace include a discoverable guide link', () => {
  const home = read('frontend/index.html');
  const workspace = read('backend/pages/admin.html');
  assert.match(home, /href="\/guide\.html"/);
  assert.match(workspace, /href="\/guide\.html"/);
  assert.match(workspace, /rel="noopener noreferrer"/);
  assert.match(workspace, /href="\/design-accessibility\.css"/);
});

test('service guide distinguishes enabled features from completed credits', () => {
  const guide = read('frontend/guide.html');
  assert.match(guide, /Joining a meeting link alone does not count as verified attendance/);
  assert.match(guide, /when the required approvals and session-creation capability are available/);
  assert.match(guide, /When enabled and supported by verified records/);
});

test('guide is responsive and honours reduced-motion preferences', () => {
  assert.match(read('frontend/guide.css'), /@media\(max-width:730px\)/);
  assert.match(read('frontend/guide.css'), /prefers-reduced-motion:reduce/);
  assert.match(read('frontend/design-accessibility.css'), /:focus-visible/);
});
