// docs/schema.md, written from the registry: `npm run docs:schema`.
//
// The content model lives in `packages/content/schema.js` and nowhere else, so
// the document describing it is generated rather than kept by hand. A test fails
// when the two disagree.

import { BLOCK_TYPES, COLLECTIONS } from '../packages/content/schema.js';

const code = (s) => `\`${s}\``;
const out = [];
const line = (s = '') => out.push(s);

line('# Content schema');
line();
line('Generated from `packages/content/schema.js` by `npm run docs:schema`. Edit the');
line('registry, not this file.');
line();
line('Every entry is one row in `entries`: its slug, title, date, body, published flag,');
line('parent and order. A collection with fields of its own adds a detail table keyed by');
line('`entry_id`. A reference to another entry is a foreign key into `entries(id)` —');
line('nothing stores a slug except the entry itself, so a rename is one column update and');
line('a delete that would leave a reference dangling is refused. `incoming` is a view');
line('listing everything that points at an entry.');
line();
line('`File keys` is the order the importer and the export write a content file in, which');
line('is what the round trip checks. `Editor order` is the order the CMS shows the fields');
line('in, where it differs.');
line();
line('## Collections');

for (const [name, c] of Object.entries(COLLECTIONS)) {
  line();
  line(`### ${code(name)}`);
  line();
  line(`- Files: ${code(`content/${c.dir}/`)}${c.dated ? ` — ${code('YYYY-MM-DD-{slug}')}` : ` — ${code('{slug}')}`}, ${c.formats.map((f) => code(`.${f}`)).join(' or ')}`);
  line(`- Detail table: ${c.detail ? code(c.detail) : 'none'}`);
  line(`- File keys: ${c.order.map(code).join(', ')}`);
  if (c.form) line(`- Editor order: ${c.form.map(code).join(', ')}`);
  line(`- List columns: ${c.list.length ? c.list.map(code).join(', ') : 'none (the page tree)'}; sorted by ${code(c.sort)}`);
  line(`- Searchable: ${c.searchable.map(code).join(', ')}`);
  if (c.bodyLabel) line(`- Body: ${c.bodyLabel}`);
  line();
  line('| Field | Stored in | Kind | Label | Notes |');
  line('| --- | --- | --- | --- | --- |');
  for (const [path, f] of Object.entries(c.fields)) {
    const notes = [
      f.required && 'required',
      f.ref && `references ${code(f.ref)}`,
      f.child && `list in ${code(f.child)}`,
      f.placeholder && `placeholder “${f.placeholder.replace(/\|/g, '\\|')}”`,
    ].filter(Boolean).join('; ');
    line(`| ${code(path)} | ${f.col ? code(f.col) : f.child ? code(f.child) : ''} | ${f.kind ?? 'text'} | ${f.label ?? ''} | ${notes} |`);
  }
}

line();
line('## Page blocks');
line();
line('A page\'s `optional_content` is an ordered list of blocks in `blocks`, keyed by');
line('`page_id` and `position`. A block\'s references are rows in `block_refs`, its files');
line('rows in `block_files` and its photos rows in `block_photos`.');
line();
line('| Type | Label | Fields | References | Rows |');
line('| --- | --- | --- | --- | --- |');
for (const [type, t] of Object.entries(BLOCK_TYPES)) {
  const scalars = t.payload.filter((k) => t.cols?.[k]).map((k) => `${code(k)}${t.labels?.[k] ? ` (${t.labels[k]})` : ''}`).join(', ');
  const refs = t.refs ? `${code(t.refs.key)} → ${code(t.refs.ref)}${t.refs.pull ? ', with a pull flag' : ''}` : '';
  const rows = t.rows ? `${code(t.rows.key)} in ${code(t.rows.table)}` : '';
  line(`| ${code(type)} | ${t.label ?? ''} | ${scalars} | ${refs} | ${rows} |`);
}

process.stdout.write(`${out.join('\n')}\n`);
