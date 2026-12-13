import { useRef, useState } from 'react';
import { EnginePool } from './engine';
import { Home } from './components/Home';
import { Review, type ReviewGame } from './components/Review';
import { load, save } from './storage';

export default function App() {
  const engineRef = useRef<EnginePool | null>(null);
  const [game, setGame] = useState<ReviewGame | null>(null);
  const [depth, setDepthState] = useState<number>(() => load('depth', 16));
  const setDepth = (d: number) => {
    setDepthState(d);
    save('depth', d);
  };
  const engine = () => (engineRef.current ??= new EnginePool());

  return game ? (
    <Review key={game.id} game={game} engine={engine()} depth={depth} onBack={() => setGame(null)} />
  ) : (
    <Home onReview={setGame} depth={depth} setDepth={setDepth} />
  );
}
