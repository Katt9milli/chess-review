import type { Classification } from '../analysis';

export const CLASS_META: Record<Classification, { label: string; color: string; glyph: string }> = {
  brilliant: { label: 'Brilliant', color: '#1fb5ad', glyph: '!!' },
  great: { label: 'Great', color: '#5b8fd8', glyph: '!' },
  best: { label: 'Best', color: '#7fb43e', glyph: 'star' },
  excellent: { label: 'Excellent', color: '#93c05a', glyph: 'thumb' },
  good: { label: 'Good', color: '#9fb58a', glyph: 'check' },
  book: { label: 'Book', color: '#a9825f', glyph: 'book' },
  forced: { label: 'Forced', color: '#8f969e', glyph: 'arrow' },
  inaccuracy: { label: 'Inaccuracy', color: '#efbd3f', glyph: '?!' },
  mistake: { label: 'Mistake', color: '#ef8a33', glyph: '?' },
  miss: { label: 'Miss', color: '#e8607c', glyph: 'x' },
  blunder: { label: 'Blunder', color: '#d8393a', glyph: '??' },
};

const stroke = { fill: 'none', stroke: '#fff', strokeWidth: 2.6, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

function Glyph({ glyph }: { glyph: string }) {
  switch (glyph) {
    case 'star':
      return <polygon fill="#fff" points="12,4.6 14.2,9.4 19.3,9.9 15.4,13.3 16.6,18.4 12,15.7 7.4,18.4 8.6,13.3 4.7,9.9 9.8,9.4" />;
    case 'thumb':
      return (
        <path
          fill="#fff"
          d="M5 11h2.6v7.6H5zM8.8 18.6V11l3-5.4c1.2 0 1.9.8 1.7 2l-.5 2.6h4.3c1 0 1.7.9 1.5 1.9l-1.1 5.2c-.2.8-.8 1.3-1.6 1.3z"
        />
      );
    case 'check':
      return <path {...stroke} d="M6.5 12.5l3.6 3.6 7.4-7.6" />;
    case 'book':
      return <path fill="#fff" d="M5 7.2c2.6-1.3 5-1.2 6.4.2v10.3c-1.6-1.1-3.9-1.2-6.4-.1zM19 7.2c-2.6-1.3-5-1.2-6.4.2v10.3c1.6-1.1 3.9-1.2 6.4-.1z" />;
    case 'arrow':
      return <path {...stroke} d="M6 12h11M13 7.5l4.5 4.5-4.5 4.5" />;
    case 'x':
      return <path {...stroke} d="M8 8l8 8M16 8l-8 8" />;
    default:
      return (
        <text
          x="12"
          y="12.5"
          textAnchor="middle"
          dominantBaseline="central"
          fill="#fff"
          fontSize={glyph.length > 1 ? 11 : 13}
          fontWeight="800"
          fontFamily="Inter, system-ui, sans-serif"
          letterSpacing="-0.5"
        >
          {glyph}
        </text>
      );
  }
}

export function ClassIcon({ cls, size = 20, title }: { cls: Classification; size?: number; title?: string }) {
  const meta = CLASS_META[cls];
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" role="img" aria-label={title ?? meta.label} style={{ flex: 'none', display: 'block' }}>
      <circle cx="12" cy="12" r="11.5" fill={meta.color} />
      <Glyph glyph={meta.glyph} />
    </svg>
  );
}
