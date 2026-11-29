#!/usr/bin/env node
/**
 * Generates the live demo's photos: abstract landscapes drawn as SVG and rendered with sharp, so the repository
 * holds no image files and no real photos. Each gets a blurred copy, made the same way the server makes them.
 *
 *   node scripts/demo-assets.mjs <output-dir>
 */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const out = process.argv[2];
if (!out) {
  console.error('usage: node scripts/demo-assets.mjs <output-dir>');
  process.exit(2);
}

/** A ridge line of hills, deterministic for a given seed. */
function ridge(width, base, amp, seed) {
  let d = `M0 ${width} L0 ${base}`;
  for (let x = 0; x <= width; x += 60) {
    d += ` L${x} ${(base - amp * Math.abs(Math.sin((x + seed) / 260) + 0.4 * Math.sin((x + seed * 3) / 90))).toFixed(1)}`;
  }
  return `${d} L${width} 2000 L0 2000 Z`;
}

const SCENES = [
  {
    name: 'dusk',
    w: 1920,
    h: 1080,
    sky: ['#0b1d3a', '#3b4f8f', '#f3a26b'],
    hills: ['#2a2f55', '#1b1f3d', '#0e1128'],
    sun: [1250, 640, 80, '#ffd59a'],
  },
  {
    name: 'lagoon',
    w: 1920,
    h: 1080,
    sky: ['#06222b', '#11605f', '#9fd8c3'],
    hills: ['#174b4a', '#0f3534', '#082221'],
    sun: [480, 330, 55, '#e9fff4'],
  },
  {
    name: 'tall-pines',
    w: 1080,
    h: 1440,
    sky: ['#101a2e', '#2d4a6b', '#d8b4a0'],
    hills: ['#26364f', '#182438', '#0b1220'],
    sun: [700, 760, 70, '#ffe6c8'],
  },
  {
    name: 'ember',
    w: 1920,
    h: 1080,
    sky: ['#2b0f2e', '#7a2c57', '#ffb38a'],
    hills: ['#5a2448', '#3a1734', '#1f0c1d'],
    sun: [880, 600, 110, '#ffe0b0'],
  },
];

await mkdir(out, { recursive: true });
for (const [i, s] of SCENES.entries()) {
  const [cx, cy, r, c] = s.sun;
  const k = s.h / 1080;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${s.w}" height="${s.h}">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${s.sky[0]}"/><stop offset="0.55" stop-color="${s.sky[1]}"/><stop offset="1" stop-color="${s.sky[2]}"/></linearGradient>
    <radialGradient id="sun"><stop offset="0" stop-color="${c}"/><stop offset="0.35" stop-color="${c}" stop-opacity="0.6"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="${s.w}" height="${s.h}" fill="url(#g)"/>
  <circle cx="${cx}" cy="${cy}" r="${r * 4}" fill="url(#sun)"/><circle cx="${cx}" cy="${cy}" r="${r}" fill="${c}"/>
  <path d="${ridge(s.w, 700 * k, 220 * k, 40 + i * 300)}" fill="${s.hills[0]}"/>
  <path d="${ridge(s.w, 830 * k, 180 * k, 400 + i * 170)}" fill="${s.hills[1]}"/>
  <path d="${ridge(s.w, 960 * k, 120 * k, 900 + i * 90)}" fill="${s.hills[2]}"/>
</svg>`;
  const photo = await sharp(Buffer.from(svg)).jpeg({ quality: 85, mozjpeg: true }).toBuffer();
  await sharp(photo).toFile(path.join(out, `${s.name}.jpg`));
  // Same as the server's processing: 480 px, heavily blurred.
  await sharp(photo)
    .resize({ width: 480, height: 480, fit: 'inside' })
    .blur(18)
    .jpeg({ quality: 70 })
    .toFile(path.join(out, `${s.name}.blur.jpg`));
}
console.log(`✓ ${SCENES.length} demo photos in ${out}`);
