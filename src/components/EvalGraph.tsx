import { useCallback, useEffect, useState } from 'react';
import type { GameAnalysis } from '../analysis';
import { formatEval } from '../analysis';
import { CLASS_META } from './ClassIcon';
import { whiteShare } from './EvalBar';

const MARKED = new Set(['brilliant', 'great', 'miss', 'mistake', 'blunder', 'inaccuracy']);

/** Width of an element, tracked with a ResizeObserver (callback ref, so late-mounted elements work). */
export function useWidth<T extends HTMLElement>() {
  const [el, setEl] = useState<T | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  const ref = useCallback((node: T | null) => setEl(node), []);
  return [ref, width, el] as const;
}

/** Evaluation graph: White's share of the game over time; click to jump to a move. */
export function EvalGraph({
  analysis,
  ply,
  onSelect,
  height = 110,
}: {
  analysis: GameAnalysis;
  ply: number;
  onSelect: (ply: number) => void;
  height?: number;
}) {
  const [ref, width, el] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const n = analysis.positions.length;
  const xs = (i: number) => (n <= 1 ? 0 : (i / (n - 1)) * width);
  const ys = (i: number) => height - (whiteShare(analysis.positions[i].eval) / 100) * height;

  const pts = analysis.positions.map((_, i) => `${xs(i).toFixed(1)},${ys(i).toFixed(1)}`);
  const area = width ? `M0,${height} L${pts.join(' L')} L${width},${height} Z` : '';

  const pickIndex = (clientX: number) => {
    const rect = el!.getBoundingClientRect();
    return Math.max(0, Math.min(n - 1, Math.round(((clientX - rect.left) / rect.width) * (n - 1))));
  };
  const shown = hover ?? ply;
  const hoverMove = hover !== null && hover > 0 ? analysis.moves[hover - 1] : null;

  return (
    <div
      className="graph"
      ref={ref}
      style={{ height }}
      onMouseMove={(e) => setHover(pickIndex(e.clientX))}
      onMouseLeave={() => setHover(null)}
      onClick={(e) => onSelect(pickIndex(e.clientX))}
      role="slider"
      aria-label="Evaluation graph"
      aria-valuemin={0}
      aria-valuemax={n - 1}
      aria-valuenow={ply}
    >
      {width > 0 && (
        <svg width={width} height={height}>
          <rect width={width} height={height} fill="var(--graph-black)" />
          <path d={area} fill="var(--graph-white)" />
          <line x1={0} x2={width} y1={height / 2} y2={height / 2} stroke="var(--graph-mid)" strokeWidth={1} />
          <line x1={xs(shown)} x2={xs(shown)} y1={0} y2={height} stroke="var(--accent)" strokeWidth={2} opacity={0.9} />
          {analysis.moves.map((m, i) =>
            MARKED.has(m.classification) ? (
              <circle
                key={i}
                cx={xs(i + 1)}
                cy={ys(i + 1)}
                r={i + 1 === ply ? 5.5 : 4}
                fill={CLASS_META[m.classification].color}
                stroke="#1b1d21"
                strokeWidth={1.5}
              />
            ) : null,
          )}
        </svg>
      )}
      {hoverMove && (
        <div className="graph-tip" style={{ left: Math.min(Math.max(xs(hover!), 50), width - 50) }}>
          {hoverMove.moveNumber}
          {hoverMove.color === 'w' ? '.' : '...'} {hoverMove.san} · {formatEval(analysis.positions[hover!].eval)}
        </div>
      )}
    </div>
  );
}
