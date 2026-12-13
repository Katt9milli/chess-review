# Game Review

A local web app that reviews your chess.com games move by move, in the style of a "game review":

- **Connects to your chess.com account** by username and loads your latest games automatically (public API, no password).
- **Move classifications:** Brilliant, Great, Best, Excellent, Good, Book, Forced, Inaccuracy, Mistake, Miss, Blunder.
- **An explanation for every move**, e.g. *"This hangs the queen on c1: Black can simply take it with bxc1=Q+"* or *"White missed the chance to win the queen with Rxf6"*, plus the best move, its line and the engine's top two lines.
- **Evaluation bar** next to the board, **evaluation graph** (click or hover to jump), **accuracy** per player and a **report** with counts for each classification.
- **Rating graph** of your recent games, with bullet / blitz / rapid / daily filters.
- **Try your own moves at any point**: drag a piece (or tap a piece, then a square) to explore a different line. The engine evaluates it live, and your moves get the same classifications and explanations. "Play engine's move" shows how the engine would answer; "Back to game" (or Esc) returns to the game.
- Review any other game by pasting its **PGN**.

Everything runs in your browser: Stockfish 18 (WebAssembly, the lite single-threaded build in `public/engine/`) analyses the game on your own CPU, using several workers in parallel. Finished reviews are cached in `localStorage`, so reopening a game is instant.

## Getting started (step by step)

1. **Install Node.js** (one time): download the **LTS** version from https://nodejs.org and install it with the default options. If a terminal or launcher was already open, close it afterwards so it picks up Node.js.
2. **Download this app**: on this GitHub page, click the green **Code** button, then **Download ZIP**, and unzip it somewhere easy (for example your Desktop).
3. **Start it by double-clicking**, inside the unzipped folder:
   - Windows: `start-windows.bat`. If Windows shows "Windows protected your PC", click **More info**, then **Run anyway**.
   - Mac: `start-mac.command`. If macOS says it can't be opened, right-click it, choose **Open**, then **Open** again.

   The first start installs what the app needs (about a minute). Then your browser opens http://localhost:5173 by itself. Keep the black window open while you use the app; close it to stop the app.

### Or from a terminal

You need [Node.js](https://nodejs.org) 18 or newer. In the app's folder (the one that contains `package.json`):

```bash
npm install
npm run dev
```

Then open http://localhost:5173.

To build an optimised version: `npm run build`, then `npm run preview` to serve it.

## Use it on your phone

**Anywhere (recommended):** the app is published as a website with GitHub Pages at
`https://<your-github-username>.github.io/chess-review/` (see [Deploying](#deploying-to-github-pages)).
Open that address on your phone. To get an app icon:

- iPhone (Safari): tap the Share button, then **Add to Home Screen**.
- Android (Chrome): tap the ⋮ menu, then **Add to Home screen** or **Install app**.

**On your home Wi-Fi, from your computer:** start the app with `npm run phone` instead of `npm run dev`.
It prints a `Network:` address such as `http://192.168.1.23:5173`; type that on your phone (same Wi-Fi).
On Windows, click **Allow access** if the firewall asks. This only works while the computer runs the app.

On a phone, swipe left or right on the board to move through the game; the move buttons stay at the bottom of the screen.

### Deploying to GitHub Pages

The workflow in `.github/workflows/pages.yml` builds and publishes the app on every push to `main`.
One-time setup: on GitHub open the repository's **Settings → Pages** and set **Source** to **GitHub Actions**.
(GitHub Pages needs a public repository on a free GitHub account.) The analysis engine runs on the
visitor's own device, so hosting costs nothing.

### If it doesn't start

- **`'npm' is not recognized` / `command not found: npm`**: Node.js isn't installed, or the window was opened before installing it. Install Node.js and open a new window.
- **`Could not read package.json` / `Missing script: "dev"`**: the terminal is in the wrong folder. Unzipping sometimes creates a folder inside a folder; go into the one that contains `package.json`.
- **`'vite' is not recognized`**: `npm install` didn't finish. Run it again and wait until it ends.
- **`running scripts is disabled on this system`** (Windows PowerShell): use `start-windows.bat`, or type `cmd` and press Enter first, then run the commands.
- **`Port 5173 is in use`**: the app is already running in another window, or another program uses that port; the app will pick the next free port and show its address.

### Keyboard

`←` / `→` step through moves (or through your own line) · `↑` / `Home` start · `↓` / `End` end · `Esc` leave your line · `f` flip the board · ⚑ jumps to the next key moment.

While exploring, the green arrow shows the better move you could have played, and the blue arrow the engine's best move in the position on the board. Pawns promote to a queen.

## How moves are classified

Each position is searched by Stockfish (default depth 16, MultiPV 2). Evaluations are converted to a win probability with a logistic curve, and every move is scored by the **expected points it loses** compared with the best move:

| Classification | Rule |
| --- | --- |
| Book | The position is in the opening book (lichess `chess-openings` data, about 8,000 positions), unless the move loses 10% or more (named traps such as Fool's Mate) or gives mate. |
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
  useLiveAnalysis.ts  live engine for the moves you try yourself
  components/      Home (account, rating graph, games), Review (board, eval bar, graph, coach, report)
  data/openings.json  opening book built by scripts/build-openings.mjs
```

## Notes

- The chess.com API serves games by month and only finished games; daily games show up once they end.
- If your browser blocks direct requests to `api.chess.com`, the app retries through the Vite dev-server proxy (`/chesscom`), so use `npm run dev` or `npm run preview`.
- Stockfish.js is GPL-3.0. Opening data is from [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings) (CC0).
