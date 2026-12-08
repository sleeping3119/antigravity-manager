import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const electronPath = require('electron');

const SIZES = [16, 24, 32, 48, 64, 128, 256, 512, 1024];
const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];
const ICNS_TYPES = new Map([
  [128, 'ic07'],
  [256, 'ic08'],
  [512, 'ic09'],
  [1024, 'ic10'],
]);

function buildIco(frames) {
  const headerSize = 6;
  const dirEntrySize = 16;
  const header = Buffer.alloc(headerSize);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type = 1 (ICO)
  header.writeUInt16LE(frames.length, 4);

  const dirEntries = [];
  let offset = headerSize + dirEntrySize * frames.length;

  for (const { size, png } of frames) {
    const entry = Buffer.alloc(dirEntrySize);
    entry.writeUInt8(size >= 256 ? 0 : size, 0);
    entry.writeUInt8(size >= 256 ? 0 : size, 1);
    entry.writeUInt8(0, 2); // palette
    entry.writeUInt8(0, 3); // reserved
    entry.writeUInt16LE(1, 4); // planes
    entry.writeUInt16LE(32, 6); // bpp
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    dirEntries.push(entry);
    offset += png.length;
  }

  return Buffer.concat([header, ...dirEntries, ...frames.map((f) => f.png)]);
}

function buildIcns(frames) {
  const chunks = [];
  let totalSize = 8;

  for (const { size, png } of frames) {
    const osType = ICNS_TYPES.get(size);
    if (!osType) continue;
    const chunkLen = 8 + png.length;
    const header = Buffer.alloc(8);
    header.write(osType, 0, 4, 'ascii');
    header.writeUInt32BE(chunkLen, 4);
    chunks.push(header, png);
    totalSize += chunkLen;
  }

  const fileHeader = Buffer.alloc(8);
  fileHeader.write('icns', 0, 4, 'ascii');
  fileHeader.writeUInt32BE(totalSize, 4);
  return Buffer.concat([fileHeader, ...chunks]);
}

async function renderSvgsWithElectron(svgText) {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agm-icon-gen-'));
  const runnerPath = path.join(tmpDir, 'render-icons.cjs');
  const outJsonPath = path.join(tmpDir, 'icons.json');

  const runnerCode = `
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');

const svgDataUrl = ${JSON.stringify('data:image/svg+xml;base64,' + Buffer.from(svgText, 'utf8').toString('base64'))};
const sizes = ${JSON.stringify(SIZES)};
const outJsonPath = ${JSON.stringify(outJsonPath)};

app.whenReady().then(() => {
  const win = new BrowserWindow({
    width: 1024,
    height: 1024,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.webContents.on('did-finish-load', async () => {
    try {
      const encoded = await win.webContents.executeJavaScript(\`(async () => {
        const img = new Image();
        img.src = \${JSON.stringify(svgDataUrl)};
        await img.decode();
        const results = {};
        for (const size of \${JSON.stringify(sizes)}) {
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          ctx.clearRect(0, 0, size, size);
          ctx.drawImage(img, 0, 0, size, size);
          const dataUrl = canvas.toDataURL('image/png');
          results[size] = dataUrl.split(',')[1];
        }
        return results;
      })()\`);
      fs.writeFileSync(outJsonPath, JSON.stringify(encoded), 'utf8');
      app.exit(0);
    } catch (err) {
      console.error(err);
      app.exit(1);
    }
  });

  win.loadURL('data:text/html,<!doctype html><html><body></body></html>');
});
`;

  try {
    await fs.writeFile(runnerPath, runnerCode, 'utf8');
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;

    await new Promise((resolve, reject) => {
      const child = spawn(electronPath, [runnerPath], { stdio: 'inherit', env });
      child.on('exit', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`Icon rasterizer Electron exited with code ${code}`));
      });
      child.on('error', reject);
    });

    const raw = JSON.parse(await fs.readFile(outJsonPath, 'utf8'));
    return new Map(
      Object.entries(raw).map(([k, b64]) => [Number(k), Buffer.from(b64, 'base64')]),
    );
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function main() {
  const buildDir = path.resolve('build');
  const svgPath = path.join(buildDir, 'icon.svg');
  const svgText = await fs.readFile(svgPath, 'utf8');

  const pngBySize = await renderSvgsWithElectron(svgText);

  const png1024 = pngBySize.get(1024);
  if (!png1024) throw new Error('Missing 1024x1024 PNG frame');
  await fs.writeFile(path.join(buildDir, 'icon.png'), png1024);

  const icoFrames = ICO_SIZES.map((size) => {
    const png = pngBySize.get(size);
    if (!png) throw new Error(`Missing ${size}px PNG frame`);
    return { size, png };
  });
  await fs.writeFile(path.join(buildDir, 'icon.ico'), buildIco(icoFrames));

  const icnsFrames = Array.from(ICNS_TYPES.keys()).map((size) => {
    const png = pngBySize.get(size);
    if (!png) throw new Error(`Missing ${size}px PNG frame`);
    return { size, png };
  });
  await fs.writeFile(path.join(buildDir, 'icon.icns'), buildIcns(icnsFrames));

  console.log('Generated build/icon.png, build/icon.ico, and build/icon.icns.');
}

await main();
