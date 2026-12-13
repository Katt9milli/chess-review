import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';

export const PIECE_VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
export const PIECE_NAME: Record<PieceSymbol, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};
export const colorName = (c: Color) => (c === 'w' ? 'White' : 'Black');
export const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');

export function epd(fen: string) {
  return fen.split(' ').slice(0, 4).join(' ');
}

export function uciToMove(uci: string) {
  return {
    from: uci.slice(0, 2) as Square,
    to: uci.slice(2, 4) as Square,
    promotion: (uci[4] as PieceSymbol | undefined) ?? undefined,
  };
}

/** Converts a UCI principal variation to SAN moves, stopping at the first illegal move. */
export function pvToSan(fen: string, pv: string[], max = 99): string[] {
  const c = new Chess(fen);
  const out: string[] = [];
  for (const uci of pv.slice(0, max)) {
    try {
      out.push(c.move(uciToMove(uci)).san);
    } catch {
      break;
    }
  }
  return out;
}

/** Material balance (sum of piece values, excluding kings) from `color`'s point of view. */
export function materialBalance(chess: Chess, color: Color) {
  let s = 0;
  for (const row of chess.board())
    for (const p of row) if (p && p.type !== 'k') s += (p.color === color ? 1 : -1) * PIECE_VALUE[p.type];
  return s;
}

export function pieceCounts(chess: Chess, color: Color) {
  const n: Record<PieceSymbol, number> = { p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 };
  for (const row of chess.board()) for (const p of row) if (p && p.color === color) n[p.type]++;
  return n;
}

/**
 * Static exchange evaluation: material `attacker` gains by starting a capture sequence on `sq`
 * (both sides recapture with their least valuable piece and may stop at any time). X-rays are
 * handled by recomputing attackers after each capture. Pins are ignored.
 */
export function see(fen: string, sq: Square, attacker: Color): number {
  const c = new Chess(fen, { skipValidation: true });
  const target = c.get(sq);
  if (!target || target.color === attacker) return 0;
  const gains: number[] = [];
  let side = attacker;
  let onSquare = PIECE_VALUE[target.type];
  let d = 0;
  for (;;) {
    const att = c.attackers(sq, side);
    if (!att.length) break;
    let best: Square = att[0];
    for (const a of att) if (PIECE_VALUE[c.get(a)!.type] < PIECE_VALUE[c.get(best)!.type]) best = a;
    const piece = c.get(best)!;
    gains[d] = onSquare - (d > 0 ? gains[d - 1] : 0);
    onSquare = PIECE_VALUE[piece.type];
    c.remove(sq);
    c.remove(best);
    c.put(piece, sq);
    side = other(side);
    d++;
    if (piece.type === 'k') break; // after the king captures, nothing can (legally) recapture
  }
  if (!gains.length) return 0;
  for (let i = gains.length - 1; i > 0; i--) gains[i - 1] = -Math.max(-gains[i - 1], gains[i]);
  return gains[0];
}

/** Pieces of `color` (minor or better) that the opponent can win material from by capturing. */
export function hangingPieces(fen: string, color: Color, minGain = 2): { square: Square; type: PieceSymbol; loss: number }[] {
  const c = new Chess(fen, { skipValidation: true });
  const out: { square: Square; type: PieceSymbol; loss: number }[] = [];
  for (const row of c.board())
    for (const p of row) {
      if (!p || p.color !== color || p.type === 'p' || p.type === 'k') continue;
      const gain = see(fen, p.square, other(color));
      if (gain >= minGain) out.push({ square: p.square, type: p.type, loss: gain });
    }
  return out;
}

export interface LineOutcome {
  /** Material change for `color` along the line once captures settle. */
  materialDelta: number;
  /** Biggest piece type `color` lost net, if any. */
  lostPiece?: PieceSymbol;
  /** Biggest piece type the opponent lost net, if any. */
  wonPiece?: PieceSymbol;
  plies: number;
}

/** Plays a PV and reports how material changes for `color` (stops when captures have settled). */
export function lineOutcome(fen: string, pv: string[], color: Color, minPlies = 4, maxPlies = 12): LineOutcome {
  const c = new Chess(fen);
  const start = materialBalance(c, color);
  const myStart = pieceCounts(c, color);
  const oppStart = pieceCounts(c, other(color));
  let plies = 0;
  for (let i = 0; i < Math.min(pv.length, maxPlies); i++) {
    if (i >= minPlies) {
      // stop once the next move is not a capture
      const m = uciToMove(pv[i]);
      if (!c.get(m.to) && !m.promotion) break;
    }
    try {
      c.move(uciToMove(pv[i]));
      plies++;
    } catch {
      break;
    }
  }
  const myEnd = pieceCounts(c, color);
  const oppEnd = pieceCounts(c, other(color));
  // net losses per piece type, so a queen trade is not reported as "winning the queen"
  const net = (t: PieceSymbol) => oppStart[t] - oppEnd[t] - (myStart[t] - myEnd[t]);
  const order: PieceSymbol[] = ['q', 'r', 'b', 'n', 'p'];
  return {
    materialDelta: materialBalance(c, color) - start,
    lostPiece: order.find((t) => net(t) < 0),
    wonPiece: order.find((t) => net(t) > 0),
    plies,
  };
}

export function materialWord(delta: number, piece?: PieceSymbol) {
  if (piece === 'q') return 'the queen';
  if (piece === 'r' && delta <= 3) return 'the exchange';
  if (piece) return `a ${PIECE_NAME[piece]}`;
  return delta === 1 ? 'a pawn' : `${delta} points of material`;
}
