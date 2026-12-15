const { buildNoteEditor } = require('../vendor/shared/scripts/build-note-editor.mjs');
const { readFileSync, writeFileSync, existsSync } = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const file = path.join(root, 'assets/note-editor.txt');
const script = buildNoteEditor(root);
if (!existsSync(file) || readFileSync(file, 'utf8') !== script) writeFileSync(file, script);
