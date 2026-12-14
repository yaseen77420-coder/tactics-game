// Hand-in program: copies game/ + screenshots/ to /output and writes
// dossier.json describing the entry. Run with: node main.ts
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const here = dirname(fileURLToPath(import.meta.url));
const out = process.env.OUTPUT_DIR || '/output';

const TITLE = 'Mirelight Covenant';
const DESCRIPTION =
  'Turn-based tactics in a lantern-lit haunted marsh. Command five distinct ' +
  'lantern-bearers (warden, reed archer, lantern mender, bulwark, skitter scout) ' +
  'through three escalating missions against husks, spore spitters, mire wraiths ' +
  'and the Hollow Keeper. Initiative turn order, movement and weapon-range ' +
  'overlays with damage previews, terrain that matters (reed cover, high stone, ' +
  'shallows, healing lantern shrines, impassable deep water), a planning enemy AI ' +
  'that heals, focuses wounded heroes and seeks cover, a rising-tide round limit, ' +
  'synthesized WebAudio sound, and victory/defeat ledgers. Mouse and keyboard.';

for (const dir of ['game', 'screenshots']) {
  if (!existsSync(join(here, dir))) throw new Error(`missing ${dir}/ — cannot hand in`);
}
const shots = readdirSync(join(here, 'screenshots')).filter((f) => /\.jpe?g$/i.test(f)).sort();
if (shots.length < 3) throw new Error(`need at least 3 screenshots, found ${shots.length}`);
for (const shot of shots) {
  const size = statSync(join(here, 'screenshots', shot)).size;
  if (size >= 256 * 1024) throw new Error(`screenshot ${shot} is ${size} bytes (limit 256KiB)`);
}

mkdirSync(out, { recursive: true });
// Clear only our own output subtrees so stale files never ride along.
for (const dir of ['game', 'screenshots']) rmSync(join(out, dir), { recursive: true, force: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });

// The kit builder scans this entry (game sources + screenshots) and
// returns the dossier document as bytes; caps bound its text outline.
const caps = process.env.DOSSIER_CAPS
  ? JSON.parse(process.env.DOSSIER_CAPS)
  : { text_max_bytes: 200_000 };
const dossier = buildDossier(here, caps);
writeFileSync(join(out, 'dossier.json'), dossier);
const parsed = JSON.parse(Buffer.from(dossier).toString('utf8'));
if (!Array.isArray(parsed.images) || parsed.images.length !== shots.length) {
  throw new Error(`dossier holds ${parsed.images?.length} images, expected ${shots.length}`);
}
console.log(`Handed in "${TITLE}": game/ + ${shots.length} screenshots + dossier.json (${dossier.length} bytes, cover ${parsed.images[parsed.cover]?.name}) -> ${out}`);
