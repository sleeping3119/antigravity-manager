import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const outDir = path.resolve('dist-electron');
fs.mkdirSync(outDir, { recursive: true });

await esbuild.build({
  entryPoints: ['src/electron/main.ts'],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  outfile: path.join(outDir, 'main.cjs'),
  external: ['electron'],
  sourcemap: true,
});

await esbuild.build({
  entryPoints: ['src/electron/preload.ts'],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  outfile: path.join(outDir, 'preload.cjs'),
  external: ['electron'],
  sourcemap: true,
});

console.log('Built Electron main and preload bundles.');
