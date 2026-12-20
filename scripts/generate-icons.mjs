/**
 * Generates the FloatDock app icon, tray icons and multi-resolution Windows
 * .ico from one vector definition. Run with `npm run icons`.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0.1" y1="0" x2="0.9" y2="1">
      <stop offset="0" stop-color="#5472ff"/>
      <stop offset="0.52" stop-color="#2944f4"/>
      <stop offset="1" stop-color="#172dbb"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.2" cy="0.1" r="0.9">
      <stop offset="0" stop-color="#b7c5ff" stop-opacity="0.7"/>
      <stop offset="1" stop-color="#b7c5ff" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="dot" cx="0.35" cy="0.3" r="0.8">
      <stop offset="0" stop-color="#ffd9c2"/>
      <stop offset="1" stop-color="#ff9f6e"/>
    </radialGradient>
    <filter id="orbitShadow" x="-30%" y="-30%" width="160%" height="160%">
      <feDropShadow dx="0" dy="10" stdDeviation="11" flood-color="#0b1670" flood-opacity="0.34"/>
    </filter>
  </defs>
  <rect x="18" y="18" width="476" height="476" rx="116" fill="url(#bg)"/>
  <rect x="18" y="18" width="476" height="476" rx="116" fill="url(#glow)"/>
  <rect x="25" y="25" width="462" height="462" rx="110" fill="none" stroke="#ffffff" stroke-opacity="0.22" stroke-width="3"/>
  <g filter="url(#orbitShadow)">
    <path d="M256 140.8 A115.2 115.2 0 1 0 371.2 256" fill="none" stroke="#ffffff" stroke-width="43" stroke-linecap="round"/>
    <circle cx="337.4" cy="174.6" r="43" fill="url(#dot)"/>
  </g>
</svg>`;

const transparentSvg = svg.replace(
  /<rect x="18" y="18" width="476" height="476" rx="116" fill="url\(#glow\)"\/>/,
  ''
);

async function render(size, source = svg) {
  return sharp(Buffer.from(source)).resize(size, size).png().toBuffer();
}

/** Build a Vista+ style ICO container with PNG-compressed images. */
function buildIco(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);

  const entries = [];
  let offset = 6 + images.length * 16;
  for (const { size, png } of images) {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0);
    entry.writeUInt8(size >= 256 ? 0 : size, 1);
    entry.writeUInt8(0, 2);
    entry.writeUInt8(0, 3);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += png.length;
  }

  return Buffer.concat([header, ...entries, ...images.map((image) => image.png)]);
}

async function main() {
  await mkdir(resolve(root, 'build'), { recursive: true });
  await mkdir(resolve(root, 'resources'), { recursive: true });

  await writeFile(resolve(root, 'build/icon.png'), await render(512));
  await writeFile(resolve(root, 'resources/icon.png'), await render(256));

  await writeFile(resolve(root, 'resources/tray.png'), await render(32, svg));
  await writeFile(resolve(root, 'resources/tray@2x.png'), await render(64, svg));

  const icoSizes = [16, 24, 32, 48, 64, 128, 256];
  const icoImages = [];
  for (const size of icoSizes) {
    icoImages.push({ size, png: await render(size, size <= 32 ? transparentSvg : svg) });
  }
  const ico = buildIco(icoImages);
  await writeFile(resolve(root, 'build/icon.ico'), ico);

  // Tauri variant icons (same brand mark as the Electron build).
  const tauriIcons = resolve(root, 'tauri/src-tauri/icons');
  await mkdir(tauriIcons, { recursive: true });
  await writeFile(resolve(tauriIcons, 'icon.ico'), ico);
  await writeFile(resolve(tauriIcons, 'icon.png'), await render(512));
  await writeFile(resolve(tauriIcons, '32x32.png'), await render(32, transparentSvg));
  await writeFile(resolve(tauriIcons, '128x128.png'), await render(128));
  await writeFile(resolve(tauriIcons, '128x128@2x.png'), await render(256));

  console.log('Generated Electron + Tauri icons (icon.ico, PNGs, tray icons).');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
