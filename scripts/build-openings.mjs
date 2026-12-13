// Builds src/data/openings.json from the lichess chess-openings TSV files (CC0).
// Usage: node scripts/build-openings.mjs <dir-with-a..e.tsv>
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Chess } from 'chess.js';

const dir = process.argv[2];
const epd = (fen) => fen.split(' ').slice(0, 4).join(' ');
const named = new Map(); // epd -> [eco, name, plies]
const prefix = new Map(); // epd -> [eco, name, plies] (positions on the way to a named line)

for (const f of ['a', 'b', 'c', 'd', 'e']) {
  const rows = readFileSync(join(dir, `${f}.tsv`), 'utf8').trim().split('\n').slice(1);
  for (const row of rows) {
    const [eco, name, pgn] = row.split('\t');
    const chess = new Chess();
    const sans = pgn.replace(/\d+\.(\.\.)?/g, ' ').trim().split(/\s+/);
    sans.forEach((san, i) => {
      chess.move(san);
      const key = epd(chess.fen());
      const entry = [eco, name, i + 1];
      if (i === sans.length - 1) {
        const prev = named.get(key);
        if (!prev || prev[2] > entry[2]) named.set(key, entry);
      } else if (!prefix.has(key) || prefix.get(key)[2] < entry[2]) {
        // keep the shallowest named line that passes through here
        if (!prefix.has(key)) prefix.set(key, entry);
      }
    });
  }
}
const out = {};
for (const k of prefix.keys()) out[k] = 0; // book position without a name of its own
for (const [k, v] of named) out[k] = [v[0], v[1]];
writeFileSync(new URL('../src/data/openings.json', import.meta.url), JSON.stringify(out));
console.log('positions:', Object.keys(out).length);
