// Copies the Stockfish (lite, single-threaded WASM) engine into public/engine so the browser can load it as a Web Worker.
import { copyFileSync, mkdirSync } from 'node:fs';
const src = new URL('../node_modules/stockfish/bin/', import.meta.url);
const dst = new URL('../public/engine/', import.meta.url);
mkdirSync(dst, { recursive: true });
for (const ext of ['js', 'wasm']) copyFileSync(new URL(`stockfish-18-lite-single.${ext}`, src), new URL(`stockfish.${ext}`, dst));
console.log('Stockfish copied to public/engine/');
