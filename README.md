# Game Review

A local web app that reviews your chess.com games move by move, in the style of a "game review":

- **Connects to your chess.com account** by username and loads your latest games automatically (public API, no password).
- **Move classifications:** Brilliant, Great, Best, Excellent, Good, Book, Forced, Inaccuracy, Mistake, Miss, Blunder.
- **An explanation for every move**, e.g. *"This hangs the queen on c1: Black can simply take it with bxc1=Q+"* or *"White missed the chance to win the queen with Rxf6"*, plus the best move, its line and the engine's top two lines.
- **Evaluation bar** next to the board, **evaluation graph** (click or hover to jump), **accuracy** per player and a **report** with counts for each classification.
- **Rating graph** of your recent games, with bullet / blitz / rapid / daily filters.
- Review any other game by pasting its **PGN**.

Everything runs in your browser: Stockfish 18 (WebAssembly) analyses the game on your own CPU, using several workers in parallel. Finished reviews are cached in `localStorage`, so reopening a game is instant.

## Getting started (step by step)

1. **Install Node.js** (one time): download the "LTS" version from https://nodejs.org and install it with the default options.
2. **Download this app**: on this GitHub page, click the green **Code** button, then **Download ZIP**, and unzip it somewhere (for example your Desktop).
3. **Open a terminal in the unzipped folder**:
   - Windows: open the `chess-review` folder in File Explorer, click the address bar, type `cmd` and press Enter.
   - Mac: open Terminal, type `cd ` (with a space), drag the `chess-review` folder into the window and press Enter.
4. **Install** (first time only): type `npm install` and press Enter. Wait until it finishes.
5. **Start the app**: type `npm run dev` and press Enter, then open http://localhost:5173 in your browser.
6. Next time, only repeat steps 3 and 5. To stop the app, press `Ctrl + C` in the terminal.

## Run it

You need [Node.js](https://nodejs.org) 18 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:5173, type your chess.com username and click **Connect**.

`npm install` also copies the Stockfish engine into `public/engine/` (the `postinstall` script).

To build an optimised version: `npm run build`, then `npm run preview` to serve it.

### Keyboard

`←` / `→` step through moves · `↑` / `Home` start · `↓` / `End` end · `f` flip the board · ⚑ jumps to the next key moment.

## How moves are classified

Each position is searched by Stockfish (default depth 16, MultiPV 2). Evaluations are converted to a win probability with a logistic curve, and every move is scored by the **expected points it loses** compared with the best move:

| Classification | Rule |
| --- | --- |
| Book | The position is in the opening book (lichess `chess-openings` data, about 8,000 positions). |
| Forced | It was the only legal move. |
| Best | The engine's top move, or loses less than 0.3% win chance. |
| Excellent | Loses < 2% |
| Good | Loses < 5% |
| Inaccuracy | Loses < 10% |
| Mistake | Loses < 20% |
| Blunder | Loses ≥ 20%, or walks into a forced mate when the game was not already lost. |
| Brilliant | A best or excellent move that **sacrifices material**: after the move, a minor piece or better can be taken for a net gain (static exchange evaluation, crediting what the move itself captured). The position must stay good, and the player must not already be completely winning, unless the sacrifice forces mate. |
| Great | The engine's best move when the second-best move is at least 15% win chance worse: the only move that keeps the advantage or holds. Simple recaptures don't count. |
| Miss | The opponent's previous move was an error and this move didn't punish it: a forced mate that went unplayed, 3+ points of free material left on the table, or a large swing handed back. |

Accuracy uses the lichess formula: each move scores `103.17 · e^(−0.0435 · win%-drop) − 3.17`, and the game accuracy averages the mean and the harmonic mean.

> chess.com's own classifier and accuracy formula are proprietary. These rules are modelled on how they behave, so labels and numbers will be close to chess.com's but not identical. Deeper analysis (depth 20) gets closer.

## Project layout

```
src/
  engine.ts        Stockfish UCI wrapper + worker pool
  analysis.ts      game analysis, classification rules, accuracy
  explain.ts       the per-move explanations
  chessUtil.ts     static exchange evaluation, material counting, PV helpers
  chesscom.ts      chess.com public API client
  storage.ts       localStorage cache
  components/      Home (account, rating graph, games), Review (board, eval bar, graph, coach, report)
  data/openings.json  opening book built by scripts/build-openings.mjs
```

## Notes

- The chess.com API serves games by month and only finished games; daily games show up once they end.
- If your browser blocks direct requests to `api.chess.com`, the app retries through the Vite dev-server proxy (`/chesscom`), so use `npm run dev` or `npm run preview`.
- Stockfish.js is GPL-3.0. Opening data is from [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings) (CC0).
