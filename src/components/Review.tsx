import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chessboard } from 'react-chessboard';
import { analyzeGame, CLASSIFICATIONS, formatEval, type GameAnalysis, type MoveInfo } from '../analysis';
import type { AnalysisEngine } from '../engine';
import { loadAnalysis, saveAnalysis } from '../storage';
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

export function Review({ game, engine, depth, onBack }: { game: ReviewGame; engine: AnalysisEngine; depth: number; onBack: () => void }) {
  const [analysis, setAnalysis] = useState<GameAnalysis | null>(() => loadAnalysis(game.id, depth));
  const [progress, setProgress] = useState<[number, number]>([0, 0]);
  const [error, setError] = useState<string | null>(null);
  const [ply, setPly] = useState(0);
  const [tab, setTab] = useState<'report' | 'review'>('report');
  const [flipped, setFlipped] = useState(game.orientation === 'black');
  const [showBest, setShowBest] = useState(true);
  const touchStart = useRef<{ x: number; y: number } | null>(null);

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

  const total = analysis?.moves.length ?? 0;
  const go = useCallback((p: number) => setPly(Math.max(0, Math.min(total, p))), [total]);
  const nextKeyMoment = useCallback(
    (dir: 1 | -1) => {
      if (!analysis) return;
      for (let p = ply + dir; p >= 1 && p <= total; p += dir) {
        if (KEY_MOMENTS.has(analysis.moves[p - 1].classification)) return go(p);
      }
    },
    [analysis, ply, total, go],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.key === 'ArrowLeft') go(ply - 1);
      else if (e.key === 'ArrowRight') go(ply + 1);
      else if (e.key === 'ArrowUp' || e.key === 'Home') go(0);
      else if (e.key === 'ArrowDown' || e.key === 'End') go(total);
      else if (e.key === 'f') setFlipped((f) => !f);
      else return;
      e.preventDefault();
      if (tab === 'report' && analysis) setTab('review');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ply, total, go, tab, analysis]);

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

  const h = analysis.headers;
  const move: MoveInfo | undefined = analysis.moves[ply - 1];
  const position = analysis.positions[ply];
  const orientation = flipped ? 'black' : 'white';
  const players = {
    w: { name: h.White ?? 'White', elo: h.WhiteElo, acc: analysis.white.accuracy },
    b: { name: h.Black ?? 'Black', elo: h.BlackElo, acc: analysis.black.accuracy },
  };
  const top = flipped ? 'w' : 'b';
  const bottom = flipped ? 'b' : 'w';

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
            onTouchStart={(e) => (touchStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })}
            onTouchEnd={(e) => {
              // Swipe left/right on the board to go forward/back a move.
              const start = touchStart.current;
              touchStart.current = null;
              if (!start) return;
              const dx = e.changedTouches[0].clientX - start.x;
              const dy = e.changedTouches[0].clientY - start.y;
              if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
              setTab('review');
              go(dx < 0 ? ply + 1 : ply - 1);
            }}
          >
            <EvalBar evaluation={position.eval} flipped={flipped} />
            <Board move={move} fen={position.fen} orientation={orientation} showBest={showBest} />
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
            <Report analysis={analysis} players={players} onStart={() => { setTab('review'); go(Math.max(ply, 1)); window.scrollTo({ top: 0 }); }} ply={ply} go={go} />
          ) : (
            <>
              <CoachCard analysis={analysis} move={move} ply={ply} showBest={showBest} setShowBest={setShowBest} />
              <EvalGraph analysis={analysis} ply={ply} onSelect={go} height={72} />
              <MoveList moves={analysis.moves} ply={ply} onSelect={go} />
            </>
          )}

          <div className="controls">
            <button className="btn icon" onClick={() => go(0)} aria-label="First move" title="First move (↑)">⏮</button>
            <button className="btn icon" onClick={() => go(ply - 1)} aria-label="Previous move" title="Previous (←)">◀</button>
            <button className="btn icon primary" onClick={() => { setTab('review'); go(ply + 1); }} aria-label="Next move" title="Next (→)">▶</button>
            <button className="btn icon" onClick={() => go(total)} aria-label="Last move" title="Last move (↓)">⏭</button>
            <button className="btn icon" onClick={() => { setTab('review'); nextKeyMoment(1); }} title="Next key moment" aria-label="Next key moment">⚑</button>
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

function Board({ move, fen, orientation, showBest }: { move?: MoveInfo; fen: string; orientation: 'white' | 'black'; showBest: boolean }) {
  const squareStyles = useMemo(() => {
    const s: Record<string, React.CSSProperties> = {};
    if (move) {
      const c = CLASS_META[move.classification].color;
      s[move.from] = { background: `${c}66` };
      s[move.to] = { background: `${c}88` };
    }
    return s;
  }, [move]);

  const arrows = useMemo(() => {
    if (!move || !showBest || !move.bestUci || move.bestUci === move.uci || NO_ARROW.has(move.classification)) return [];
    return [{ startSquare: move.bestUci.slice(0, 2), endSquare: move.bestUci.slice(2, 4), color: 'rgba(110, 190, 90, 0.85)' }];
  }, [move, showBest]);

  const squareRenderer = useCallback(
    ({ square, children }: { square: string; children?: React.ReactNode }) => (
      <div style={{ width: '100%', height: '100%', position: 'relative', ...squareStyles[square] }}>
        {children}
        {move && square === move.to && (
          <div className="square-badge">
            <ClassIcon cls={move.classification} size={26} />
          </div>
        )}
      </div>
    ),
    [move, squareStyles],
  );

  return (
    <div className="board">
      <Chessboard
        options={{
          id: 'review-board',
          position: fen,
          boardOrientation: orientation,
          allowDragging: false,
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

function CoachCard({
  analysis,
  move,
  ply,
  showBest,
  setShowBest,
}: {
  analysis: GameAnalysis;
  move?: MoveInfo;
  ply: number;
  showBest: boolean;
  setShowBest: (b: boolean) => void;
}) {
  const position = analysis.positions[ply];
  if (!move) {
    return (
      <div className="coach">
        <div className="coach-head">
          <strong>Start of the game</strong>
        </div>
        <p>{analysis.opening ? `Opening: ${analysis.opening.name} (${analysis.opening.eco}).` : 'Step through the game to see each move explained.'}</p>
        <p className="muted small">Use ← → to move, ⚑ to jump to the next key moment.</p>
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
        <span className={`eval-pill ${(position.eval.cp ?? 0) < 0 || (position.eval.mate ?? 0) < 0 || position.eval.winner === 'b' ? 'neg' : ''}`}>
          {formatEval(position.eval)}
        </span>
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
            <input type="checkbox" checked={showBest} onChange={(e) => setShowBest(e.target.checked)} /> Show arrow
          </label>
        </div>
      )}
      {position.lines.length > 0 && (
        <div className="engine-lines">
          <span className="muted small">Engine lines from here</span>
          {position.lines.map((l, i) => (
            <div key={i} className="engine-line">
              <span className="eval-pill small">{formatEval(l.eval)}</span>
              <span className="line-moves">{l.san.slice(0, 8).join(' ')}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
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
