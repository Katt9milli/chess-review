import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chessboard } from 'react-chessboard';
import { Chess, type Square } from 'chess.js';
import {
  analyzeGame,
  CLASSIFICATIONS,
  evaluateMove,
  formatEval,
  type GameAnalysis,
  type MoveInfo,
  type PositionInfo,
  type VerboseMove,
} from '../analysis';
import type { AnalysisEngine, Engine } from '../engine';
import { loadAnalysis, saveAnalysis } from '../storage';
import { useLiveAnalysis } from '../useLiveAnalysis';
import { CLASS_META, ClassIcon } from './ClassIcon';
import { EvalBar } from './EvalBar';
import { EvalGraph } from './EvalGraph';

export interface ReviewGame {
  id: string;
  pgn: string;
  url?: string;
  /** Which side to show at the bottom of the board. */
  orientation?: 'white' | 'black';
}

const KEY_MOMENTS = new Set(['brilliant', 'great', 'miss', 'mistake', 'blunder']);
const NO_ARROW = new Set(['book', 'forced', 'best', 'brilliant', 'great']);

/** Loads (or runs) the analysis of a game, then shows the review. */
export function Review({
  game,
  engine,
  liveEngine,
  depth,
  onBack,
}: {
  game: ReviewGame;
  engine: AnalysisEngine;
  liveEngine: () => Engine;
  depth: number;
  onBack: () => void;
}) {
  const [analysis, setAnalysis] = useState<GameAnalysis | null>(() => loadAnalysis(game.id, depth));
  const [progress, setProgress] = useState<[number, number]>([0, 0]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (analysis) return;
    const ctrl = new AbortController();
    analyzeGame(game.pgn, engine, { depth, signal: ctrl.signal, onProgress: (d, t) => setProgress([d, t]) })
      .then((a) => {
        saveAnalysis(game.id, a);
        setAnalysis(a);
      })
      .catch((e) => {
        if (e?.name !== 'AbortError') setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      ctrl.abort();
      engine.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.id, depth]);

  if (error) {
    return (
      <div className="page narrow">
        <button className="btn ghost" onClick={onBack}>← Back</button>
        <div className="panel error-box">
          <h2>Analysis failed</h2>
          <p>{error}</p>
        </div>
      </div>
    );
  }

  if (!analysis) {
    const [done, all] = progress;
    const pct = all ? Math.round((done / all) * 100) : 0;
    return (
      <div className="page narrow">
        <button className="btn ghost" onClick={onBack}>← Back</button>
        <div className="panel analyzing">
          <h2>Reviewing the game…</h2>
          <p className="muted">
            Stockfish is checking every position at depth {depth}. {all ? `Position ${done} of ${all}.` : 'Loading the engine…'}
          </p>
          <div className="progress">
            <div style={{ width: `${pct}%` }} />
          </div>
          <p className="muted small">The engine runs in your browser. Finished reviews are saved, so opening this game again is instant.</p>
        </div>
      </div>
    );
  }

  return <ReviewView analysis={analysis} game={game} liveEngine={liveEngine()} onBack={onBack} />;
}

/** A line of moves the user tries from some point of the game. */
interface Variation {
  /** Game ply the line starts from (0 = starting position). */
  basePly: number;
  moves: VerboseMove[];
  /** How many of the line's moves are on the board (0 = the starting point). */
  index: number;
}

function ReviewView({ analysis, game, liveEngine, onBack }: { analysis: GameAnalysis; game: ReviewGame; liveEngine: Engine; onBack: () => void }) {
  const [ply, setPly] = useState(0);
  const [tab, setTab] = useState<'report' | 'review'>('report');
  const [flipped, setFlipped] = useState(game.orientation === 'black');
  const [showBest, setShowBest] = useState(true);
  const [variation, setVariation] = useState<Variation | null>(null);
  const [selected, setSelected] = useState<Square | null>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const dragging = useRef(false);

  const total = analysis.moves.length;
  const go = useCallback(
    (p: number) => {
      setVariation(null);
      setSelected(null);
      setPly(Math.max(0, Math.min(total, p)));
    },
    [total],
  );

  // ----- what is on the board -----
  const baseFen = variation ? analysis.positions[variation.basePly].fen : analysis.positions[ply].fen;
  const fen = variation && variation.index > 0 ? variation.moves[variation.index - 1].after : baseFen;

  // Positions the live engine should look at: the one on the board first.
  const wanted = useMemo(() => {
    if (!variation) return [];
    const list = [fen];
    if (variation.index > 0) list.push(variation.moves[variation.index - 1].before);
    for (const m of variation.moves) list.push(m.before, m.after);
    return [...new Set(list)];
  }, [variation, fen]);
  const live = useLiveAnalysis(liveEngine, wanted, analysis.depth, analysis.positions);

  // Classify the moves of the explored line as soon as both positions around a move are analysed.
  const variationInfos = useMemo(() => {
    if (!variation) return [];
    const out: (MoveInfo | undefined)[] = [];
    const baseMove = analysis.moves[variation.basePly - 1];
    // Opening reached in the game at the point where the line starts.
    const baseOpening = analysis.moves
      .slice(0, variation.basePly)
      .reverse()
      .find((x) => x.opening)?.opening;
    variation.moves.forEach((m, k) => {
      const before = live.get(m.before);
      const after = live.get(m.after);
      if (!before || !after || !live.isDone(m.before) || !live.isDone(m.after)) return out.push(undefined);
      const prevMove = k === 0 ? baseMove : out[k - 1];
      const [fullmove, turn] = [Number(m.before.split(' ')[5]), m.before.split(' ')[1]];
      out.push(
        evaluateMove(m, before, after, {
          ply: (fullmove - 1) * 2 + (turn === 'b' ? 1 : 0) + 1,
          inBookSoFar: k === 0 ? variation.basePly === 0 || baseMove?.classification === 'book' : out[k - 1]?.classification === 'book',
          opening: k === 0 ? baseOpening : (out[k - 1]?.opening ?? baseOpening),
          prevMove,
          prevVerbose: k === 0 ? (baseMove ? { to: baseMove.to, captured: baseMove.san.includes('x') ? 'x' : undefined } : undefined) : variation.moves[k - 1],
        }).info,
      );
    });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [variation, live.version, analysis]);

  const shownMove: MoveInfo | undefined = variation
    ? variation.index > 0
      ? variationInfos[variation.index - 1]
      : analysis.moves[variation.basePly - 1]
    : analysis.moves[ply - 1];
  const pendingMove = variation && variation.index > 0 && !shownMove ? variation.moves[variation.index - 1] : undefined;
  const position: PositionInfo | undefined = variation ? live.get(fen) : analysis.positions[ply];

  // ----- moving through the game / the line -----
  const step = useCallback(
    (dir: 1 | -1) => {
      setSelected(null);
      if (variation) {
        if (dir < 0 && variation.index === 0) return go(variation.basePly);
        const index = Math.max(0, Math.min(variation.moves.length, variation.index + dir));
        setVariation({ ...variation, index });
      } else go(ply + dir);
    },
    [variation, go, ply],
  );

  const nextKeyMoment = useCallback(() => {
    for (let p = ply + 1; p <= total; p++) if (KEY_MOMENTS.has(analysis.moves[p - 1].classification)) return go(p);
  }, [analysis, ply, total, go]);

  /** Plays a move on the board: follows the game if it is the game move, otherwise explores. */
  const tryMove = useCallback(
    (from: string, to: string): boolean => {
      const c = new Chess(fen);
      let mv: VerboseMove;
      try {
        mv = c.move({ from, to, promotion: 'q' });
      } catch {
        return false;
      }
      setSelected(null);
      setTab('review');
      if (!variation) {
        if (analysis.moves[ply]?.uci === mv.lan) go(ply + 1);
        else setVariation({ basePly: ply, moves: [mv], index: 1 });
        return true;
      }
      const { moves, index, basePly } = variation;
      if (index === 0 && analysis.moves[basePly]?.uci === mv.lan) go(basePly + 1);
      else if (moves[index]?.lan === mv.lan) setVariation({ ...variation, index: index + 1 });
      else setVariation({ basePly, moves: [...moves.slice(0, index), mv], index: index + 1 });
      return true;
    },
    [fen, variation, analysis, ply, go],
  );

  const playEngineMove = () => {
    const uci = position?.lines[0]?.pv[0];
    if (uci) tryMove(uci.slice(0, 2), uci.slice(2, 4));
  };

  // Tap a piece, then tap where it should go (works well on phones).
  const turn = fen.split(' ')[1];
  const targets = useMemo(() => {
    if (!selected) return [];
    return new Chess(fen).moves({ square: selected, verbose: true }).map((m) => m.to as string);
  }, [selected, fen]);
  const onSquareClick = (square: string, pieceType?: string) => {
    if (selected && targets.includes(square)) {
      tryMove(selected, square);
      return;
    }
    setSelected(pieceType && pieceType[0] === turn ? (square as Square) : null);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.key === 'ArrowLeft') step(-1);
      else if (e.key === 'ArrowRight') step(1);
      else if (e.key === 'ArrowUp' || e.key === 'Home') go(0);
      else if (e.key === 'ArrowDown' || e.key === 'End') go(total);
      else if (e.key === 'Escape' && variation) go(variation.basePly);
      else if (e.key === 'f') setFlipped((f) => !f);
      else return;
      e.preventDefault();
      setTab('review');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [step, go, total, variation]);

  const h = analysis.headers;
  const orientation = flipped ? 'black' : 'white';
  const players = {
    w: { name: h.White ?? 'White', elo: h.WhiteElo, acc: analysis.white.accuracy },
    b: { name: h.Black ?? 'Black', elo: h.BlackElo, acc: analysis.black.accuracy },
  };
  const top = flipped ? 'w' : 'b';
  const bottom = flipped ? 'b' : 'w';
  const shownPly = variation ? variation.basePly : ply;

  return (
    <div className="review">
      <div className="review-top">
        <button className="btn ghost" onClick={onBack}>← Games</button>
        <div className="review-title">
          <strong>{players.w.name}</strong> vs <strong>{players.b.name}</strong>
          <span className="muted"> · {h.Result ?? ''}{analysis.opening ? ` · ${analysis.opening.name}` : ''}</span>
        </div>
        {game.url && (
          <a className="btn ghost" href={game.url} target="_blank" rel="noreferrer">
            Open on chess.com ↗
          </a>
        )}
      </div>

      <div className="review-grid">
        <div className="board-col">
          <PlayerBar color={top} {...players[top]} />
          <div
            className="board-wrap"
            onTouchStart={(e) => {
              dragging.current = false;
              touchStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
            }}
            onTouchEnd={(e) => {
              // Swipe left/right on the board to go forward/back a move (not while dragging a piece).
              const start = touchStart.current;
              touchStart.current = null;
              if (!start || dragging.current) return;
              const dx = e.changedTouches[0].clientX - start.x;
              const dy = e.changedTouches[0].clientY - start.y;
              if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
              setTab('review');
              step(dx < 0 ? 1 : -1);
            }}
          >
            <EvalBar evaluation={position?.eval ?? { cp: 0 }} flipped={flipped} />
            <Board
              fen={fen}
              orientation={orientation}
              move={shownMove}
              pending={pendingMove}
              showBest={showBest}
              engineUci={variation ? position?.lines[0]?.pv[0] : undefined}
              selected={selected}
              targets={targets}
              turn={turn}
              onDrop={tryMove}
              onDragStart={() => {
                dragging.current = true;
                setSelected(null);
              }}
              onSquareClick={onSquareClick}
            />
          </div>
          <PlayerBar color={bottom} {...players[bottom]} />
        </div>

        <div className="side panel">
          <div className="tabs" role="tablist">
            <button role="tab" aria-selected={tab === 'report'} className={tab === 'report' ? 'on' : ''} onClick={() => setTab('report')}>
              Report
            </button>
            <button role="tab" aria-selected={tab === 'review'} className={tab === 'review' ? 'on' : ''} onClick={() => setTab('review')}>
              Moves
            </button>
          </div>

          {tab === 'report' ? (
            <Report
              analysis={analysis}
              players={players}
              onStart={() => {
                setTab('review');
                go(Math.max(ply, 1));
                window.scrollTo({ top: 0 });
              }}
              ply={shownPly}
              go={go}
            />
          ) : (
            <>
              {variation && (
                <VariationBar
                  analysis={analysis}
                  variation={variation}
                  infos={variationInfos}
                  onSelect={(index) => setVariation({ ...variation, index })}
                  onExit={() => go(variation.basePly)}
                  onEngineMove={position?.lines[0] ? playEngineMove : undefined}
                />
              )}
              <CoachCard
                analysis={analysis}
                move={shownMove}
                pending={pendingMove}
                position={position}
                exploring={!!variation}
                atStart={!variation && ply === 0}
                showBest={showBest}
                setShowBest={setShowBest}
              />
              <EvalGraph analysis={analysis} ply={shownPly} onSelect={go} height={72} />
              <MoveList moves={analysis.moves} ply={variation ? -1 : ply} onSelect={go} />
            </>
          )}

          <div className="controls">
            <button className="btn icon" onClick={() => go(0)} aria-label="First move" title="First move (↑)">⏮</button>
            <button className="btn icon" onClick={() => step(-1)} aria-label="Previous move" title="Previous (←)">◀</button>
            <button className="btn icon primary" onClick={() => { setTab('review'); step(1); }} aria-label="Next move" title="Next (→)">▶</button>
            <button className="btn icon" onClick={() => go(total)} aria-label="Last move" title="Last move (↓)">⏭</button>
            <button className="btn icon" onClick={() => { setTab('review'); nextKeyMoment(); }} title="Next key moment" aria-label="Next key moment">⚑</button>
            <button className="btn icon" onClick={() => setFlipped((f) => !f)} title="Flip board (f)" aria-label="Flip board">⇅</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function PlayerBar({ color, name, elo, acc }: { color: 'w' | 'b'; name: string; elo?: string; acc: number }) {
  return (
    <div className="player-bar">
      <span className={`dot ${color}`} />
      <strong>{name}</strong>
      {elo && <span className="muted">({elo})</span>}
      <span className="acc-chip" title="Accuracy">{acc.toFixed(1)}</span>
    </div>
  );
}

function Board({
  fen,
  orientation,
  move,
  pending,
  showBest,
  engineUci,
  selected,
  targets,
  turn,
  onDrop,
  onDragStart,
  onSquareClick,
}: {
  fen: string;
  orientation: 'white' | 'black';
  move?: MoveInfo;
  pending?: { from: string; to: string };
  showBest: boolean;
  engineUci?: string;
  selected: string | null;
  targets: string[];
  turn: string;
  onDrop: (from: string, to: string) => boolean;
  onDragStart: () => void;
  onSquareClick: (square: string, pieceType?: string) => void;
}) {
  const squareStyles = useMemo(() => {
    const s: Record<string, React.CSSProperties> = {};
    if (move) {
      const c = CLASS_META[move.classification].color;
      s[move.from] = { background: `${c}66` };
      s[move.to] = { background: `${c}88` };
    } else if (pending) {
      s[pending.from] = { background: 'rgba(255, 214, 79, 0.35)' };
      s[pending.to] = { background: 'rgba(255, 214, 79, 0.5)' };
    }
    if (selected) s[selected] = { background: 'rgba(79, 140, 255, 0.55)' };
    for (const t of targets) s[t] = { ...s[t], backgroundImage: 'radial-gradient(circle, rgba(20,20,30,0.35) 22%, transparent 24%)' };
    return s;
  }, [move, pending, selected, targets]);

  const arrows = useMemo(() => {
    const out: { startSquare: string; endSquare: string; color: string }[] = [];
    if (move && showBest && move.bestUci && move.bestUci !== move.uci && !NO_ARROW.has(move.classification))
      out.push({ startSquare: move.bestUci.slice(0, 2), endSquare: move.bestUci.slice(2, 4), color: 'rgba(110, 190, 90, 0.85)' });
    if (engineUci && showBest) out.push({ startSquare: engineUci.slice(0, 2), endSquare: engineUci.slice(2, 4), color: 'rgba(79, 140, 255, 0.8)' });
    return out;
  }, [move, showBest, engineUci]);

  const squareRenderer = useCallback(
    ({ square, children }: { square: string; children?: React.ReactNode }) => (
      <div style={{ width: '100%', height: '100%', position: 'relative', ...squareStyles[square] }}>
        {children}
        {move && square === move.to && (
          <div className="square-badge">
            <ClassIcon cls={move.classification} size={26} />
          </div>
        )}
        {!move && pending && square === pending.to && <div className="square-badge pending-badge" aria-label="Evaluating" />}
      </div>
    ),
    [move, pending, squareStyles],
  );

  return (
    <div className="board">
      <Chessboard
        options={{
          id: 'review-board',
          position: fen,
          boardOrientation: orientation,
          allowDragging: true,
          canDragPiece: ({ piece }) => piece.pieceType[0] === turn,
          onPieceDrag: onDragStart,
          onPieceDrop: ({ sourceSquare, targetSquare }) => (targetSquare ? onDrop(sourceSquare, targetSquare) : false),
          onSquareClick: ({ square, piece }) => onSquareClick(square, piece?.pieceType),
          allowDrawingArrows: true,
          arrows,
          animationDurationInMs: 160,
          lightSquareStyle: { backgroundColor: '#e4e8ee' },
          darkSquareStyle: { backgroundColor: '#7c90a8' },
          squareRenderer,
        }}
      />
    </div>
  );
}

function VariationBar({
  analysis,
  variation,
  infos,
  onSelect,
  onExit,
  onEngineMove,
}: {
  analysis: GameAnalysis;
  variation: Variation;
  infos: (MoveInfo | undefined)[];
  onSelect: (index: number) => void;
  onExit: () => void;
  onEngineMove?: () => void;
}) {
  const base = analysis.moves[variation.basePly - 1];
  return (
    <div className="variation">
      <div className="variation-head">
        <strong>Your line</strong>
        <span className="muted small">{base ? `after ${base.moveNumber}${base.color === 'w' ? '.' : '...'} ${base.san}` : 'from the start'}</span>
        <span className="grow" />
        <button className="btn small ghost" onClick={onExit} title="Back to the game (Esc)">
          Back to game ✕
        </button>
      </div>
      <div className="variation-moves">
        {variation.moves.map((m, k) => {
          const info = infos[k];
          const num = Number(m.before.split(' ')[5]);
          const label = m.color === 'w' ? `${num}.` : k === 0 ? `${num}...` : '';
          return (
            <button key={k} className={`mv ${k + 1 === variation.index ? 'on' : ''}`} onClick={() => onSelect(k + 1)}>
              {label && <span className="muted">{label}</span>}
              {info ? <ClassIcon cls={info.classification} size={16} /> : <span className="spinner" aria-label="Evaluating" />}
              <span>{m.san}</span>
            </button>
          );
        })}
      </div>
      {onEngineMove && (
        <button className="btn small" onClick={onEngineMove} title="Play the engine's best move from this position">
          Play engine's move
        </button>
      )}
    </div>
  );
}

function CoachCard({
  analysis,
  move,
  pending,
  position,
  exploring,
  atStart,
  showBest,
  setShowBest,
}: {
  analysis: GameAnalysis;
  move?: MoveInfo;
  pending?: VerboseMove;
  position?: PositionInfo;
  exploring: boolean;
  atStart: boolean;
  showBest: boolean;
  setShowBest: (b: boolean) => void;
}) {
  const engineLines = position && position.lines.length > 0 && (
    <div className="engine-lines">
      <span className="muted small">Engine lines from here{exploring ? ` (depth ${position.depth})` : ''}</span>
      {position.lines.map((l, i) => (
        <div key={i} className="engine-line">
          <span className="eval-pill small">{formatEval(l.eval)}</span>
          <span className="line-moves">{l.san.slice(0, 8).join(' ')}</span>
        </div>
      ))}
    </div>
  );

  if (pending) {
    return (
      <div className="coach">
        <div className="coach-head">
          <span className="spinner big" />
          <strong>Evaluating {pending.san}…</strong>
          {position && <EvalPill e={position.eval} />}
        </div>
        <p className="muted">The engine is looking at your move.</p>
        {engineLines}
      </div>
    );
  }

  if (!move || atStart) {
    return (
      <div className="coach">
        <div className="coach-head">
          <strong>{exploring ? 'Your line' : 'Start of the game'}</strong>
          {position && <EvalPill e={position.eval} />}
        </div>
        {!exploring && (
          <p>{analysis.opening ? `Opening: ${analysis.opening.name} (${analysis.opening.eco}).` : 'Step through the game to see each move explained.'}</p>
        )}
        <p className="muted small">Drag a piece, or tap a piece and then a square, to try your own moves at any point.</p>
        {exploring && engineLines}
      </div>
    );
  }

  const meta = CLASS_META[move.classification];
  const showBestButton = move.bestSan && move.bestUci !== move.uci && !['book', 'forced'].includes(move.classification);
  return (
    <div className="coach" style={{ borderColor: meta.color }}>
      <div className="coach-head">
        <ClassIcon cls={move.classification} size={28} />
        <strong style={{ color: meta.color }}>{move.explanation.title}</strong>
        {position && <EvalPill e={position.eval} />}
      </div>
      {move.explanation.lines.map((l, i) => (
        <p key={i}>{l}</p>
      ))}
      {showBestButton && (
        <div className="coach-best">
          <span>
            Best: <strong>{move.bestSan}</strong> <span className="muted">({formatEval(move.evalBefore)})</span>
          </span>
          <label className="toggle">
            <input type="checkbox" checked={showBest} onChange={(e) => setShowBest(e.target.checked)} /> Show arrows
          </label>
        </div>
      )}
      {exploring && <p className="muted small">Blue arrow: the engine's best move from here.</p>}
      {engineLines}
    </div>
  );
}

function EvalPill({ e }: { e: PositionInfo['eval'] }) {
  const neg = (e.cp ?? 0) < 0 || (e.mate ?? 0) < 0 || e.winner === 'b';
  return <span className={`eval-pill ${neg ? 'neg' : ''}`}>{formatEval(e)}</span>;
}

function MoveList({ moves, ply, onSelect }: { moves: MoveInfo[]; ply: number; onSelect: (p: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>('.mv.on');
    if (el && ref.current) {
      const box = ref.current;
      if (el.offsetTop < box.scrollTop || el.offsetTop > box.scrollTop + box.clientHeight - 40) box.scrollTop = el.offsetTop - box.clientHeight / 2;
    }
  }, [ply]);

  const rows: { n: number; w?: [MoveInfo, number]; b?: [MoveInfo, number] }[] = [];
  moves.forEach((m, i) => {
    if (m.color === 'w' || !rows.length) rows.push({ n: m.moveNumber });
    rows[rows.length - 1][m.color] = [m, i + 1];
  });
  const cell = (c?: [MoveInfo, number]) =>
    c ? (
      <button className={`mv ${c[1] === ply ? 'on' : ''}`} onClick={() => onSelect(c[1])}>
        <ClassIcon cls={c[0].classification} size={16} />
        <span>{c[0].san}</span>
      </button>
    ) : (
      <span />
    );
  return (
    <div className="movelist" ref={ref}>
      {rows.map((r) => (
        <div className="mrow" key={r.n}>
          <span className="mnum">{r.n}.</span>
          {cell(r.w)}
          {cell(r.b)}
        </div>
      ))}
    </div>
  );
}

function Report({
  analysis,
  players,
  onStart,
  ply,
  go,
}: {
  analysis: GameAnalysis;
  players: Record<'w' | 'b', { name: string; elo?: string; acc: number }>;
  onStart: () => void;
  ply: number;
  go: (p: number) => void;
}) {
  return (
    <div className="report">
      <div className="acc-row">
        {(['w', 'b'] as const).map((c) => (
          <div key={c} className={`acc-card ${c}`}>
            <span className="muted small">{players[c].name}</span>
            <span className="acc-big">{players[c].acc.toFixed(1)}</span>
            <span className="muted small">Accuracy</span>
          </div>
        ))}
      </div>
      <EvalGraph analysis={analysis} ply={ply} onSelect={go} height={90} />
      <table className="counts">
        <tbody>
          {CLASSIFICATIONS.map((k) => (
            <tr key={k}>
              <td className="num" style={{ color: CLASS_META[k].color }}>{analysis.white.counts[k]}</td>
              <td>
                <span className="count-label">
                  <ClassIcon cls={k} size={20} /> {CLASS_META[k].label}
                </span>
              </td>
              <td className="num" style={{ color: CLASS_META[k].color }}>{analysis.black.counts[k]}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {analysis.opening && (
        <p className="muted small center">
          {analysis.opening.eco} · {analysis.opening.name}
        </p>
      )}
      <button className="btn primary wide" onClick={onStart}>
        Start review
      </button>
    </div>
  );
}
