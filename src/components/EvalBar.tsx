import { formatEval, type Evaluation } from '../analysis';

/** Share of the bar that is White's (0–100). */
export function whiteShare(e: Evaluation): number {
  if (e.mate !== undefined) {
    if (e.mate === 0) return e.winner === 'w' ? 100 : e.winner === 'b' ? 0 : 50;
    return e.mate > 0 ? 100 : 0;
  }
  const cp = e.cp ?? 0;
  const v = 50 + 50 * (2 / (1 + Math.exp(-0.004 * cp)) - 1);
  return Math.max(4, Math.min(96, v));
}

export function EvalBar({ evaluation, flipped }: { evaluation: Evaluation; flipped: boolean }) {
  const share = whiteShare(evaluation);
  const whiteAhead = share >= 50;
  const label = formatEval(evaluation).replace(/^[+-]/, '');
  return (
    <div className={`evalbar ${flipped ? 'flipped' : ''}`} aria-label={`Evaluation ${formatEval(evaluation)}`}>
      <div className="evalbar-white" style={{ height: `${share}%` }} />
      <span className={`evalbar-label ${whiteAhead ? 'white-side' : 'black-side'}`}>{label}</span>
    </div>
  );
}
