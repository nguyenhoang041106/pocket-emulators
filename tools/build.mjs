// Puts the whole program into one HTML file that opens by double-clicking.
// A page opened from disk may not load modules, so every module becomes a
// function that hands its exports to the modules that need them.
// node tools/build.mjs

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const IMPORT = /^import\s*(?:\{([^}]*)\}|\*\s*as\s+([\w$]+))\s*from\s*'([^']+)';?[ \t]*$/gm;
const EXPORT = /^export\s+(?=(?:async\s+)?(?:class|function|const|let)\s+([\w$]+))/gm;
const EXPORT_LIST = /^export\s*\{([^}]*)\};?[ \t]*$/gm;

const names = (list) => list.split(',').map((s) => s.trim()).filter(Boolean).map((s) => s.split(/\s+as\s+/));

export function bundle(entry) {
  const done = new Map();
  const gives = new Map(); // what each module exports
  const parts = [];
  const add = (file) => {
    if (done.has(file)) return done.get(file);
    done.set(file, null);
    const out = [];
    let code = fs.readFileSync(file, 'utf8').replace(IMPORT, (_, list, whole, from) => {
      const id = add(path.resolve(path.dirname(file), from));
      if (!id) throw new Error(`${file} and ${from} import each other`);
      if (whole) return `const ${whole} = ${id};`;
      for (const [name] of names(list)) if (!gives.get(id).has(name)) throw new Error(`${file}: ${from} does not export ${name}`);
      return `const { ${names(list).map(([a, b]) => (b ? `${a}: ${b}` : a)).join(', ')} } = ${id};`;
    });
    code = code.replace(EXPORT, (_, name) => { out.push(name); return ''; });
    code = code.replace(EXPORT_LIST, (_, list) => { for (const [a, b] of names(list)) out.push(b ? `${b}: ${a}` : a); return ''; });
    const left = code.match(/^(import|export)\b.*$/m);
    if (left) throw new Error(`${file}: cannot bundle "${left[0]}"`);
    const id = `module${parts.length + 1}`;
    parts.push(`// ${path.relative(root, file).replaceAll('\\', '/')}\nconst ${id} = (() => {\n${code.trim()}\nreturn { ${out.join(', ')} };\n})();`);
    done.set(file, id);
    gives.set(id, new Set(out.map((name) => name.split(':')[0])));
    return id;
  };
  add(entry);
  return `'use strict';\n${parts.join('\n\n')}\n`;
}

export function buildPage() {
  const read = (name) => fs.readFileSync(path.join(root, 'src/app', name), 'utf8');
  const code = (name) => bundle(path.join(root, 'src/app', name)).replaceAll('</script', '<\\/script');
  return read('page.html')
    .replace('<!-- GUIDE -->', () => read('guide.html').trim())
    .replace('/* STYLE */', () => read('style.css').trim())
    .replace('/* CODE */', () => code('main.js'));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = path.join(root, 'pocket-emulators.html');
  const html = buildPage();
  fs.writeFileSync(out, html);
  console.log(`${path.relative(root, out)}: ${Math.round(html.length / 1024)} kB`);
}
