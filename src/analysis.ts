import { Chess, type Color, type Square } from 'chess.js';
import type { AnalysisEngine, EngineLine, EngineResult } from './engine';
import { PIECE_VALUE, epd, hangingPieces, lineOutcome, other, pvToSan, uciToMove } from './chessUtil';
import openingsData from './data/openings.json';
import { explainMove, type Explanation } from './explain';

const OPENINGS = openingsData as unknown as Record<string, [string, string] | 0>;

export type Classification =
  | 'brilliant'
  | 'great'
  | 'best'
  | 'excellent'
  | 'good'
  | 'book'
  | 'forced'
  | 'inaccuracy'
  | 'mistake'
  | 'miss'
  | 'blunder';

export const CLASSIFICATIONS: Classification[] = [
  'brilliant',
  'great',
  'best',
  'excellent',
  'good',
  'book',
  'forced',
  'inaccuracy',
  'mistake',
  'miss',
  'blunder',
];

/** Evaluation from White's point of view. */
export interface Evaluation {
  cp?: number;
  /** Moves to mate: > 0 White mates, < 0 Black mates; 0 = the game is over by mate (see winner). */
  mate?: number;
  winner?: Color;
}

export interface Line {
  eval: Evaluation;
  pv: string[];
  san: string[];
}

export interface PositionInfo {
  fen: string;
  eval: Evaluation;
  lines: Line[];
  depth: number;
}

export interface MoveInfo {
  ply: number; // 1-based
  moveNumber: number;
  color: Color;
  san: string;
  uci: string;
  from: Square;
  to: Square;
  fenBefore: string;
  fenAfter: string;
  evalBefore: Evaluation;
  evalAfter: Evaluation;
  bestUci: string | null;
  bestSan: string | null;
  bestLineSan: string[];
  /** Opponent's best continuation after the move that was played. */
  replyLineSan: string[];
  /** Expected-points loss for the mover (0–1). */
  loss: number;
  winBefore: number; // mover's win chance before (0–1)
  winAfter: number; // mover's win chance after
  accuracy: number; // 0–100
  classification: Classification;
  opening?: { eco: string; name: string };
  explanation: Explanation;
}

export interface PlayerSummary {
  accuracy: number;
  counts: Record<Classification, number>;
}

export interface GameAnalysis {
  version: number;
  depth: number;
  headers: Record<string, string>;
  startFen: string;
  positions: PositionInfo[];
  moves: MoveInfo[];
  white: PlayerSummary;
  black: PlayerSummary;
  opening?: { eco: string; name: string };
}

export const ANALYSIS_VERSION = 3;

// ---------- evaluation helpers ----------

/** Win probability for White (0–1) from an evaluation. Same logistic curve lichess uses. */
export function whiteWinChance(e: Evaluation): number {
  if (e.mate !== undefined) {
    if (e.mate === 0) return e.winner === 'w' ? 1 : e.winner === 'b' ? 0 : 0.5;
    return e.mate > 0 ? 1 : 0;
  }
  const cp = Math.max(-2000, Math.min(2000, e.cp ?? 0));
  return 1 / (1 + Math.exp(-0.00368208 * cp));
}

export const winFor = (e: Evaluation, c: Color) => (c === 'w' ? whiteWinChance(e) : 1 - whiteWinChance(e));

export function formatEval(e: Evaluation): string {
  if (e.mate !== undefined) {
    if (e.mate === 0) return e.winner === 'w' ? '1-0' : e.winner === 'b' ? '0-1' : '½-½';
    return `${e.mate > 0 ? '' : '-'}M${Math.abs(e.mate)}`;
  }
  const v = (e.cp ?? 0) / 100;
  return `${v > 0 ? '+' : ''}${v.toFixed(2)}`;
}

/** Numeric value for graphs, in pawns, clamped. */
export function evalToNumber(e: Evaluation, clamp = 10): number {
  if (e.mate !== undefined) {
    if (e.mate === 0) return e.winner === 'w' ? clamp : e.winner === 'b' ? -clamp : 0;
    return e.mate > 0 ? clamp : -clamp;
  }
  return Math.max(-clamp, Math.min(clamp, (e.cp ?? 0) / 100));
}

function engineLineToEval(l: EngineLine, stm: Color): Evaluation {
  const sign = stm === 'w' ? 1 : -1;
  if (l.mate !== undefined) {
    if (l.mate === 0) return { mate: 0, winner: other(stm) };
    return { mate: sign * l.mate };
  }
  return { cp: sign * (l.cp ?? 0) };
}

/** Mate distance for the mover (positive = mover is mating), or undefined. */
function mateFor(e: Evaluation, c: Color): number | undefined {
  if (e.mate === undefined || e.mate === 0) return undefined;
  return c === 'w' ? e.mate : -e.mate;
}

export function moveAccuracy(winBefore: number, winAfter: number): number {
  // lichess-style accuracy from the drop in win percentage
  const drop = Math.max(0, (winBefore - winAfter) * 100);
  return Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * drop) - 3.1669));
}

function gameAccuracy(values: number[]): number {
  if (!values.length) return 100;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const harmonic = values.length / values.reduce((a, b) => a + 1 / Math.max(b, 1), 0);
  return (mean + harmonic) / 2;
}

// ---------- analysis ----------

export interface AnalyzeOptions {
  depth: number;
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
}

export function parseGame(pgn: string) {
  const chess = new Chess();
  chess.loadPgn(pgn);
  const headers = chess.getHeaders();
  const history = chess.history({ verbose: true });
  const startFen = history.length ? history[0].before : chess.fen();
  return { headers, history, startFen };
}

export async function analyzeGame(pgn: string, engine: AnalysisEngine, opts: AnalyzeOptions): Promise<GameAnalysis> {
  const { headers, history, startFen } = parseGame(pgn);
  const fens = [startFen, ...history.map((m) => m.after)];
  const positions: PositionInfo[] = new Array(fens.length);
  let done = 0;

  await engine.newGame();
  const analyzeOne = async (i: number) => {
    if (opts.signal?.aborted) throw new DOMException('Analysis cancelled', 'AbortError');
    const fen = fens[i];
    const terminal = terminalPosition(fen);
    if (terminal) {
      positions[i] = terminal;
    } else {
      const res = await engine.analyze(fen, opts.depth, 2);
      if (opts.signal?.aborted) throw new DOMException('Analysis cancelled', 'AbortError');
      positions[i] = toPositionInfo(fen, res, opts.depth);
    }
    opts.onProgress?.(++done, fens.length);
  };
  // One loop per engine in the pool; each takes the next unanalysed position.
  let next = 0;
  const worker = async () => {
    while (next < fens.length) await analyzeOne(next++);
  };
  await Promise.all(Array.from({ length: Math.max(1, engine.size ?? 1) }, worker));

  return buildAnalysis(headers, startFen, history, positions, opts.depth);
}

export type VerboseMove = ReturnType<typeof parseGame>['history'][number];

function buildAnalysis(
  headers: Record<string, string>,
  startFen: string,
  history: VerboseMove[],
  positions: PositionInfo[],
  depth: number,
): GameAnalysis {
  const moves: MoveInfo[] = [];
  let inBook = true;
  let opening: { eco: string; name: string } | undefined;
  const startPly = (Number(startFen.split(' ')[5]) - 1) * 2 + (startFen.split(' ')[1] === 'b' ? 1 : 0);

  history.forEach((m, i) => {
    const r = evaluateMove(m, positions[i], positions[i + 1], {
      ply: startPly + i + 1,
      inBookSoFar: inBook,
      opening,
      prevMove: moves[i - 1],
      prevVerbose: history[i - 1],
    });
    inBook = r.inBook;
    opening = r.opening;
    moves.push(r.info);
  });

  const summary = (c: Color): PlayerSummary => {
    const mine = moves.filter((m) => m.color === c);
    const counts = Object.fromEntries(CLASSIFICATIONS.map((k) => [k, 0])) as Record<Classification, number>;
    mine.forEach((m) => counts[m.classification]++);
    return { accuracy: gameAccuracy(mine.map((m) => m.accuracy)), counts };
  };

  return {
    version: ANALYSIS_VERSION,
    depth,
    headers,
    startFen,
    positions,
    moves,
    white: summary('w'),
    black: summary('b'),
    opening,
  };
}

export interface MoveContext {
  /** 1-based ply number of this move. */
  ply: number;
  /** Were all earlier moves book moves? */
  inBookSoFar: boolean;
  /** Opening reached so far. */
  opening?: { eco: string; name: string };
  /** Analysis of the previous move, if any (used for "miss"). */
  prevMove?: MoveInfo;
  /** The previous move itself (used to ignore simple recaptures). */
  prevVerbose?: { captured?: string; to: string };
}

/** Classifies and explains one move, given engine analysis of the positions before and after it. */
export function evaluateMove(
  m: VerboseMove,
  before: PositionInfo,
  after: PositionInfo,
  ctx: MoveContext,
): { info: MoveInfo; inBook: boolean; opening?: { eco: string; name: string } } {
  const color = m.color;
  const uci = m.lan;
  const best = before.lines[0];
  const second = before.lines[1];
  const bestUci = best?.pv[0] ?? null;
  const isBest = bestUci === uci;

  // Evaluation of the position after the played move. If the engine's best move was played we
  // use the "before" evaluation so search noise does not create artificial losses.
  const evalAfter = isBest && best ? best.eval : after.eval;
  const winBefore = winFor(before.eval, color);
  const winAfter = winFor(evalAfter, color);
  let loss = Math.max(0, winBefore - winAfter);

  const legalCount = new Chess(m.before).moves().length;
  const bookEntry = OPENINGS[epd(m.after)];
  // Opening theory, unless the move is a real error (some named "openings" are traps such as
  // Fool's Mate) or delivers mate.
  const inBook = ctx.inBookSoFar && bookEntry !== undefined && loss < 0.1 && !m.san.includes('#');
  const opening = inBook && bookEntry ? { eco: bookEntry[0], name: bookEntry[1] } : ctx.opening;

  let cls: Classification;
  if (inBook) {
    cls = 'book';
    loss = 0;
  } else if (legalCount === 1) {
    cls = 'forced';
    loss = 0;
  } else {
    cls = baseClassification(loss, isBest, before.eval, evalAfter, color);
    if (cls === 'best' || cls === 'excellent') {
      if (isBrilliant(m, before.eval, evalAfter, color)) cls = 'brilliant';
      else if (isBest && isGreat(m, ctx.prevVerbose, best, second, color)) cls = 'great';
    } else if (['good', 'inaccuracy', 'mistake', 'blunder'].includes(cls) && ctx.prevMove) {
      if (isMiss(ctx.prevMove, m, before, after, evalAfter, color, loss)) cls = 'miss';
    }
  }

  const info: MoveInfo = {
    ply: ctx.ply,
    moveNumber: Math.ceil(ctx.ply / 2),
    color,
    san: m.san,
    uci,
    from: m.from,
    to: m.to,
    fenBefore: m.before,
    fenAfter: m.after,
    evalBefore: before.eval,
    evalAfter: after.eval,
    bestUci,
    bestSan: best?.san[0] ?? null,
    bestLineSan: best?.san ?? [],
    replyLineSan: after.lines[0]?.san ?? [],
    loss,
    winBefore,
    winAfter,
    accuracy: cls === 'book' || cls === 'forced' ? 100 : moveAccuracy(winBefore, winAfter),
    classification: cls,
    opening: inBook ? opening : undefined,
    explanation: { title: '', lines: [] },
  };
  info.explanation = explainMove(info, before, after, inBook ? opening : undefined, ctx.prevMove);
  return { info, inBook, opening };
}

/** Analysis for a finished game position (mate / stalemate), which needs no engine. */
export function terminalPosition(fen: string): PositionInfo | null {
  const c = new Chess(fen);
  if (c.isCheckmate()) return { fen, eval: { mate: 0, winner: other(c.turn()) }, lines: [], depth: 99 };
  if (c.isStalemate() || c.isInsufficientMaterial()) return { fen, eval: { cp: 0 }, lines: [], depth: 99 };
  return null;
}

/** Converts raw engine output for a position into PositionInfo (White's point of view). */
export function toPositionInfo(fen: string, res: EngineResult, depth: number): PositionInfo {
  const stm = fen.split(' ')[1] as Color;
  const lines: Line[] = res.lines.map((l) => ({ eval: engineLineToEval(l, stm), pv: l.pv, san: pvToSan(fen, l.pv, 12) }));
  if (!lines.length && res.bestMove) lines.push({ eval: { cp: 0 }, pv: [res.bestMove], san: pvToSan(fen, [res.bestMove]) });
  return { fen, eval: lines[0]?.eval ?? { cp: 0 }, lines, depth };
}

// ---------- classification rules ----------

function baseClassification(loss: number, isBest: boolean, before: Evaluation, after: Evaluation, c: Color): Classification {
  const mateBefore = mateFor(before, c);
  const mateAfter = mateFor(after, c);
  // Still mating, just more slowly.
  if (!isBest && mateBefore !== undefined && mateBefore > 0 && mateAfter !== undefined && mateAfter > 0) {
    return mateAfter <= mateBefore + 1 ? 'excellent' : 'good';
  }
  // Had a forced mate, let it slip, but still winning comfortably.
  if (!isBest && mateBefore !== undefined && mateBefore > 0 && mateAfter === undefined) {
    const w = winFor(after, c);
    if (w > 0.97) return 'good';
    if (w > 0.9) return 'inaccuracy';
  }
  if (!isBest && mateAfter !== undefined && mateAfter < 0 && (mateBefore === undefined || mateBefore > 0) && winFor(before, c) >= 0.15)
    return 'blunder'; // walks into a forced mate
  if (isBest || loss < 0.003) return 'best';
  if (loss < 0.02) return 'excellent';
  if (loss < 0.05) return 'good';
  if (loss < 0.1) return 'inaccuracy';
  if (loss < 0.2) return 'mistake';
  return 'blunder';
}

/**
 * Brilliant: a (near-)best move that leaves material en prise (a real sacrifice) while the
 * position stays good, and the mover was not already completely winning.
 */
function isBrilliant(m: VerboseMove, before: Evaluation, after: Evaluation, c: Color): boolean {
  const winBefore = winFor(before, c);
  const winAfter = winFor(after, c);
  const mating = (mateFor(after, c) ?? 0) > 0;
  if (winAfter < 0.5) return false;
  if (winBefore > 0.96 && !mating) return false; // already completely winning, unless it forces mate
  if (m.promotion || m.san.includes('#')) return false;
  if (new Chess(m.before).inCheck()) return false;
  // A piece that was already hanging before the move and is simply still hanging does not count,
  // unless it is the piece that moved. What the move captured is credited against the sacrifice.
  const captured = m.captured ? PIECE_VALUE[m.captured] : 0;
  const hangingBefore = new Set(hangingPieces(m.before, c).map((h) => h.square));
  return hangingPieces(m.after, c).some(
    (h) => (h.square === m.to || !hangingBefore.has(h.square)) && h.loss - captured >= 1,
  );
}

/**
 * Great: the engine's best move, and it is the only one that keeps the evaluation — the
 * second-best move is clearly worse. Simple recaptures don't count.
 */
function isGreat(m: VerboseMove, prev: { captured?: string; to: string } | undefined, best: Line, second: Line | undefined, c: Color): boolean {
  if (!second) return false;
  const wBest = winFor(best.eval, c);
  const wSecond = winFor(second.eval, c);
  if (wBest - wSecond < 0.15) return false;
  if (wSecond > 0.9) return false; // other moves also win easily
  if (wBest < 0.35) return false; // the "only move" still loses
  if (prev && prev.captured && m.captured && m.to === prev.to) return false; // obvious recapture
  if (mateFor(best.eval, c) === 1) return false; // mate in one is just "best"
  return true;
}

/**
 * Miss: the opponent's last move was an error that created a chance (a mate, free material or a big
 * jump in winning chances) and this move did not take it, without being a disaster in itself.
 */
function isMiss(
  prevMove: MoveInfo,
  m: VerboseMove,
  before: PositionInfo,
  after: PositionInfo,
  evalAfter: Evaluation,
  c: Color,
  loss: number,
): boolean {
  if (!['inaccuracy', 'mistake', 'blunder', 'miss'].includes(prevMove.classification)) return false;
  const winBeforeOppError = 1 - prevMove.winBefore; // mover's chances before the opponent's move
  const winNow = winFor(evalAfter, c);
  const notWorseThanBefore = winNow >= winBeforeOppError - 0.05;

  // 1. A forced mate appeared after the opponent's move and was not played.
  const mateNowAvailable = (mateFor(before.eval, c) ?? 0) > 0;
  const hadMateBefore = (mateFor(prevMove.evalBefore, c) ?? 0) > 0;
  const stillMating = (mateFor(evalAfter, c) ?? 0) > 0;
  if (mateNowAvailable && !hadMateBefore && !stillMating) return true;

  // 2. Free material (3+ points) was left on the table.
  const best = before.lines[0];
  if (best && loss >= 0.03) {
    const bestGain = lineOutcome(m.before, best.pv, c).materialDelta;
    const playedGain = lineOutcome(m.before, [m.lan, ...(after.lines[0]?.pv ?? [])], c).materialDelta;
    if (bestGain >= 3 && bestGain - playedGain >= 3 && playedGain > -2) return true;
  }

  // 3. A large swing in winning chances was handed back.
  return loss >= 0.1 && winFor(before.eval, c) >= 0.6 && notWorseThanBefore;
}

export { uciToMove };
