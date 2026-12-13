// Turns the raw engine numbers for a move into a short, human explanation.
import { Chess, type Color, type PieceSymbol } from 'chess.js';
import type { MoveInfo, PositionInfo, Evaluation } from './analysis';
import { formatEval, winFor } from './analysis';
import { PIECE_NAME, PIECE_VALUE, colorName, hangingPieces, lineOutcome, materialWord, other, uciToMove } from './chessUtil';

export interface Explanation {
  title: string;
  lines: string[];
}

type MoveCore = Omit<MoveInfo, 'explanation'>;

const TITLES: Record<MoveInfo['classification'], (san: string) => string> = {
  brilliant: (s) => `${s} is brilliant`,
  great: (s) => `${s} is a great move`,
  best: (s) => `${s} is best`,
  excellent: (s) => `${s} is excellent`,
  good: (s) => `${s} is good`,
  book: (s) => `${s} is a book move`,
  forced: (s) => `${s} is forced`,
  inaccuracy: (s) => `${s} is an inaccuracy`,
  mistake: (s) => `${s} is a mistake`,
  miss: (s) => `${s} is a miss`,
  blunder: (s) => `${s} is a blunder`,
};

const pick = <T,>(arr: T[], seed: number) => arr[seed % arr.length];

function mateFor(e: Evaluation, c: Color): number | undefined {
  if (e.mate === undefined || e.mate === 0) return undefined;
  return c === 'w' ? e.mate : -e.mate;
}

function capturedOnFirstMove(fen: string, uci?: string): { type: PieceSymbol; square: string } | null {
  if (!uci) return null;
  try {
    const c = new Chess(fen);
    const mv = c.move(uciToMove(uci));
    return mv.captured ? { type: mv.captured, square: mv.to } : null;
  } catch {
    return null;
  }
}

/** A sentence describing what the move itself does on the board. */
function moveFact(m: MoveCore, seed: number): string | null {
  if (m.san.includes('#')) return 'Checkmate! The game is over.';
  const c = new Chess(m.fenBefore);
  const mv = c.move(uciToMove(m.uci));
  if (mv.isKingsideCastle() || mv.isQueensideCastle())
    return 'Castling tucks the king away and brings the rook into the game.';
  if (mv.promotion) return `The pawn promotes to a ${PIECE_NAME[mv.promotion]}.`;
  if (mv.captured) return `This captures the ${PIECE_NAME[mv.captured]} on ${mv.to}.`;
  if (m.san.includes('+')) return pick(['A check that keeps the initiative.', 'This gives check and forces a reply.'], seed);
  const backRank = m.color === 'w' ? '1' : '8';
  if ((mv.piece === 'n' || mv.piece === 'b') && mv.from[1] === backRank && m.moveNumber <= 15)
    return `This develops the ${PIECE_NAME[mv.piece]} toward the center.`;
  return null;
}

function evalPhrase(win: number, c: Color): string {
  const me = colorName(c);
  const opp = colorName(other(c));
  if (win > 0.9) return `${me} is winning.`;
  if (win > 0.7) return `${me} has a clear advantage.`;
  if (win > 0.57) return `${me} is slightly better.`;
  if (win >= 0.43) return 'The position is roughly equal.';
  if (win >= 0.3) return `${opp} is slightly better.`;
  if (win >= 0.1) return `${opp} has a clear advantage.`;
  return `${opp} is winning.`;
}

export function explainMove(
  m: MoveCore,
  before: PositionInfo,
  after: PositionInfo,
  opening?: { eco: string; name: string },
  prev?: MoveCore,
): Explanation {
  const title = TITLES[m.classification](m.san);
  const lines: string[] = [];
  const me = colorName(m.color);
  const opp = colorName(other(m.color));
  const seed = m.ply;

  const best = before.lines[0];
  const reply = after.lines[0];
  const bestOutcome = best ? lineOutcome(m.fenBefore, best.pv, m.color) : undefined;
  const playedOutcome = lineOutcome(m.fenBefore, [m.uci, ...(reply?.pv ?? [])], m.color);
  const mateNow = mateFor(m.evalAfter, m.color);
  const myMateNow = mateNow !== undefined && mateNow > 0 ? mateNow : undefined;
  const oppMateNow = mateNow !== undefined && mateNow < 0 ? -mateNow : undefined;
  const mateBest = mateFor(m.evalBefore, m.color);
  const myMateBest = mateBest !== undefined && mateBest > 0 ? mateBest : undefined;
  const winNow = winFor(m.evalAfter, m.color);
  // Material actually won by this move, measured from before the opponent's last move so that
  // recapturing a piece is not reported as winning it.
  const gained = prev
    ? lineOutcome(prev.fenBefore, [prev.uci, m.uci, ...(reply?.pv ?? [])], m.color, 4, 9)
    : lineOutcome(m.fenBefore, [m.uci, ...(reply?.pv ?? [])], m.color, 3, 8);
  const fact = moveFact(m, seed);

  const bestBenefit = (): string => {
    if (myMateBest && myMateBest > 0) return `, forcing mate in ${myMateBest}`;
    if (bestOutcome && bestOutcome.materialDelta >= 1 && bestOutcome.materialDelta > playedOutcome.materialDelta)
      return `, winning ${materialWord(bestOutcome.materialDelta, bestOutcome.wonPiece)}`;
    if (bestOutcome && playedOutcome.materialDelta < 0 && bestOutcome.materialDelta >= 0) return ', keeping material level';
    return '';
  };
  const bestLine = () => (m.bestLineSan.length > 1 ? ` (${m.bestLineSan.slice(0, 4).join(' ')})` : '');

  switch (m.classification) {
    case 'book':
      lines.push(opening ? `A known opening move: ${opening.name} (${opening.eco}).` : 'A well-known opening move.');
      lines.push('Theory moves like this one are not scored against you.');
      break;

    case 'forced':
      lines.push('This was the only legal move.');
      if (fact) lines.push(fact);
      break;

    case 'brilliant': {
      const sac = hangingPieces(m.fenAfter, m.color).sort((a, b) => (a.square === m.to ? -1 : b.square === m.to ? 1 : b.loss - a.loss))[0];
      lines.push(
        sac
          ? `A brilliant sacrifice! ${me} offers the ${PIECE_NAME[sac.type]} on ${sac.square}.`
          : `A brilliant sacrifice by ${me}!`,
      );
      if (myMateNow) lines.push(`It forces checkmate in ${myMateNow}.`);
      else if (playedOutcome.materialDelta >= 0) lines.push(`If ${opp} accepts, ${me} wins the material back with interest.`);
      else lines.push(`The activity and attack ${me} gets are worth more than the material.`);
      lines.push(evalPhrase(winNow, m.color));
      break;
    }

    case 'great': {
      const second = before.lines[1];
      lines.push(pick(['The only good move here!', 'A great find — the only move that holds.', 'Precise! Every other move lets the opponent off the hook.'], seed));
      if (fact) lines.push(fact);
      if (second) {
        const w2 = winFor(second.eval, m.color);
        const effect = w2 < 0.35 ? `leave ${me} worse` : w2 < 0.6 ? 'throw the advantage away' : 'give up a large part of the advantage';
        lines.push(`The next best move, ${second.san[0]}, would ${effect} (${formatEval(second.eval)}).`);
      }
      break;
    }

    case 'best': {
      if (myMateNow && !m.san.includes('#')) lines.push(`${me} has a forced mate in ${myMateNow}.`);
      else if (oppMateNow) lines.push(`The best try, but ${opp} still has mate in ${oppMateNow}.`);
      else if (fact) lines.push(fact);
      if (!m.san.includes('#')) {
        if (gained.materialDelta >= 2 && (m.san.includes('x') || m.san.includes('+')) && !myMateNow && !oppMateNow)
          lines.push(`This wins ${materialWord(gained.materialDelta, gained.wonPiece)}.`);
        else if (!fact && !myMateNow && !oppMateNow)
          lines.push(pick(["This is the engine's top choice.", 'The strongest move in the position.', 'Exactly what the position calls for.'], seed));
        if (!myMateNow && !oppMateNow) lines.push(evalPhrase(winNow, m.color));
      }
      break;
    }

    case 'excellent':
    case 'good': {
      if (fact) lines.push(fact);
      lines.push(
        m.classification === 'excellent'
          ? pick(['A strong move, almost as good as the best.', 'Very close to the top engine move.'], seed)
          : pick(['A decent move, but there was something better.', 'A reasonable move that gives up a little.'], seed),
      );
      if (m.bestSan) lines.push(`The best move was ${m.bestSan}${bestBenefit()}.`);
      break;
    }

    case 'inaccuracy':
    case 'mistake':
    case 'blunder': {
      lines.push(describeProblem(m, after, playedOutcome, oppMateNow, myMateBest, myMateNow, winNow));
      if (m.bestSan) lines.push(`Better was ${m.bestSan}${bestBenefit()}${bestLine()}.`);
      if (!oppMateNow) lines.push(evalPhrase(winNow, m.color));
      break;
    }

    case 'miss': {
      if (myMateBest && myMateBest > 0) lines.push(`${me} missed a forced mate in ${myMateBest} starting with ${m.bestSan}.`);
      else if (bestOutcome && bestOutcome.materialDelta >= 1)
        lines.push(`${me} missed the chance to win ${materialWord(bestOutcome.materialDelta, bestOutcome.wonPiece)} with ${m.bestSan}.`);
      else lines.push(`${me} missed ${m.bestSan}, which punishes ${opp}'s last move.`);
      if (m.bestLineSan.length > 1) lines.push(`The idea: ${m.bestLineSan.slice(0, 5).join(' ')}.`);
      lines.push(`${opp} gets away with the previous error. ${evalPhrase(winNow, m.color)}`);
      break;
    }
  }
  return { title, lines: lines.filter(Boolean) };
}

function describeProblem(
  m: MoveCore,
  after: PositionInfo,
  played: ReturnType<typeof lineOutcome>,
  oppMate: number | undefined,
  myMateBest: number | undefined,
  myMateNow: number | undefined,
  winNow: number,
): string {
  const me = colorName(m.color);
  const opp = colorName(other(m.color));
  const reply = after.lines[0];
  const replySan = reply?.san ?? [];

  if (oppMate) {
    return `This allows ${opp} to force checkmate in ${oppMate}${replySan.length ? `, starting with ${replySan[0]}` : ''}.`;
  }
  if (myMateBest && myMateBest > 0 && !myMateNow) return `This lets a forced mate in ${myMateBest} slip away.`;

  const lostEnough = played.materialDelta <= -2 || (played.materialDelta <= -1 && m.winBefore - winNow < 0.2);
  if (lostEnough) {
    const cap = capturedOnFirstMove(m.fenAfter, reply?.pv[0]);
    const lost = materialWord(-played.materialDelta, played.lostPiece);
    if (cap && cap.type !== 'p') {
      const piece = PIECE_NAME[cap.type];
      if (cap.square === m.to) return `This hangs the ${piece} on ${m.to}: ${opp} can simply take it with ${replySan[0]}.`;
      const wasThreatened = hangingPieces(m.fenBefore, m.color).some((h) => h.square === cap.square);
      return wasThreatened
        ? `This ignores the threat to the ${piece} on ${cap.square}, and ${opp} takes it with ${replySan[0]}.`
        : `This leaves the ${piece} on ${cap.square} hanging, and ${opp} takes it with ${replySan[0]}.`;
    }
    return `After ${replySan.slice(0, 3).join(' ')}, ${opp} wins ${lost}.`;
  }
  const replyMove = replySan[0] ? describeReply(m.fenAfter, reply!.pv[0], replySan[0]) : null;
  if (replyMove && m.winBefore - winNow >= 0.15) return `This allows ${replyMove}, and ${opp} takes over: ${replySan.slice(0, 4).join(' ')}.`;

  const drop = m.winBefore - winNow;
  if (m.winBefore > 0.6 && winNow < 0.45) return `This throws away ${me}'s advantage.`;
  if (m.winBefore >= 0.4 && winNow < 0.3) return `This hands ${opp} the initiative and a clear edge.`;
  if (replyMove) {
    return drop > 0.1
      ? `This allows ${replyMove}, and ${opp}'s position improves considerably.`
      : `This allows ${replyMove}, giving ${opp} an easier game.`;
  }
  return `This weakens ${me}'s position.`;
}

/** "the strong reply fxg7, threatening to promote" style description of the opponent's best reply. */
function describeReply(fen: string, uci: string, san: string): string {
  try {
    const c = new Chess(fen);
    const mv = c.move(uciToMove(uci));
    if (mv.piece === 'p' && (mv.to[1] === '7' || mv.to[1] === '2')) return `${san}, with a pawn about to promote`;
    if (san.includes('+')) return `the check ${san}`;
    // attacks on two or more valuable pieces after the move: a fork
    const targets = c
      .board()
      .flat()
      .filter((p) => p && p.color !== mv.color && (p.type === 'k' || PIECE_VALUE[p.type] > PIECE_VALUE[mv.piece]) && c.attackers(p.square, mv.color).includes(mv.to));
    if (targets.length >= 2) return `${san}, attacking two pieces at once`;
  } catch {
    /* fall through */
  }
  return san;
}
