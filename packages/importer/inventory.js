// Walk the old content tree and report, per collection, every key path that
// actually occurs, with counts, observed types and a sample. The registry gets
// written from this rather than from cms/collections.ts, which has drifted.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import YAML from 'yaml';

const ROOT = process.argv[2];

const parse = (raw, fmt) => {
  if (fmt === 'yaml') return { attrs: YAML.parse(raw) ?? {}, body: '' };
  const m = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return { attrs: {}, body: raw };
  return { attrs: YAML.parse(m[1]) ?? {}, body: m[2] ?? '' };
};

const typeOf = (v) =>
  v === null ? 'null'
  : Array.isArray(v) ? 'array'
  : v instanceof Date ? 'DATE'
  : typeof v;

const report = {};

for (const collection of readdirSync(ROOT).filter((d) => statSync(join(ROOT, d)).isDirectory())) {
  const dir = join(ROOT, collection);
  const files = readdirSync(dir).filter((f) => /\.(md|yaml)$/.test(f));
  const keys = new Map();
  const blockTypes = new Map();
  let md = 0, bodies = 0;

  for (const f of files) {
    const fmt = f.endsWith('.md') ? 'md' : 'yaml';
    if (fmt === 'md') md++;
    const { attrs, body } = parse(readFileSync(join(dir, f), 'utf8'), fmt);
    if (body.trim()) bodies++;

    const walk = (obj, prefix) => {
      for (const [k, v] of Object.entries(obj ?? {})) {
        const path = prefix ? `${prefix}.${k}` : k;
        if (path === 'optional_content') {
          for (const b of Array.isArray(v) ? v : []) {
            const t = b?.type ?? '??';
            const bt = blockTypes.get(t) ?? { n: 0, keys: new Set() };
            bt.n++;
            for (const bk of Object.keys(b ?? {})) bt.keys.add(`${bk}:${typeOf(b[bk])}`);
            blockTypes.set(t, bt);
          }
          continue;
        }
        const e = keys.get(path) ?? { n: 0, types: new Set(), sample: undefined, files: [] };
        e.n++;
        e.types.add(typeOf(v));
        if (e.sample === undefined && v !== null) e.sample = Array.isArray(v) ? v.slice(0, 2) : v;
        if (e.files.length < 2) e.files.push(f);
        keys.set(path, e);
        if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date)) walk(v, path);
      }
    };
    walk(attrs, '');
  }

  report[collection] = {
    files: files.length,
    md,
    yaml: files.length - md,
    withBody: bodies,
    keys: Object.fromEntries(
      [...keys.entries()]
        .sort((a, b) => b[1].n - a[1].n)
        .map(([k, v]) => [k, {
          n: v.n,
          types: [...v.types].join('|'),
          sample: typeof v.sample === 'string' ? v.sample.slice(0, 60) : v.sample,
        }]),
    ),
    ...(blockTypes.size
      ? { blocks: Object.fromEntries([...blockTypes].map(([t, b]) => [t, { n: b.n, keys: [...b.keys] }])) }
      : {}),
  };
}

console.log(JSON.stringify(report, null, 1));
