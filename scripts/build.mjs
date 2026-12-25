import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let esbuild;
try {
  esbuild = require('esbuild');
} catch {
  esbuild = require(path.resolve('../ChromePlugins/node_modules/esbuild'));
}

const root = process.cwd();
const outDir = path.join(root, 'extension');

function copyFile(srcRel, destRel) {
  const src = path.join(root, srcRel);
  const dest = path.join(outDir, destRel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

// Clean old template worker.js if present
const legacyWorker = path.join(outDir, 'worker.js');
if (fs.existsSync(legacyWorker)) fs.unlinkSync(legacyWorker);

// Bundle JS entrypoints
await Promise.all([
  esbuild.build({
    entryPoints: [path.join(root, 'src/background/service-worker.js')],
    outfile: path.join(outDir, 'background/service-worker.js'),
    bundle: true,
    format: 'esm',
    target: 'chrome120',
    minify: false
  }),
  esbuild.build({
    entryPoints: [path.join(root, 'src/content/runner.js')],
    outfile: path.join(outDir, 'content/runner.js'),
    bundle: true,
    format: 'iife',
    target: 'chrome120',
    minify: false
  }),
  esbuild.build({
    entryPoints: [path.join(root, 'src/popup/popup.js')],
    outfile: path.join(outDir, 'popup/popup.js'),
    bundle: true,
    format: 'esm',
    target: 'chrome120',
    minify: false
  }),
  esbuild.build({
    entryPoints: [path.join(root, 'src/options/options.js')],
    outfile: path.join(outDir, 'options/options.js'),
    bundle: true,
    format: 'esm',
    target: 'chrome120',
    minify: false
  })
]);

// Copy static assets
copyFile('src/manifest.json', 'manifest.json');
copyFile('src/popup/popup.html', 'popup/popup.html');
copyFile('src/popup/popup.css', 'popup/popup.css');
copyFile('src/options/options.html', 'options/options.html');
copyFile('src/options/options.css', 'options/options.css');

console.log('AutoFlow build complete -> extension/');
