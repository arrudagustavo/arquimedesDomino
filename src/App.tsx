import { activeMatch, useStore } from './state/store';
import { Home } from './pages/Home';
import { Setup } from './pages/Setup';
import { MyTiles } from './pages/MyTiles';
import { Table } from './pages/Table';
import { History } from './pages/History';

export function App() {
  const screen = useStore((s) => s.screen ?? 'home');
  const match = useStore((s) => activeMatch(s));
  const handsKey = useStore((s) => `${s.activeMatchId}:${activeMatch(s)?.hands.length ?? 0}`);

  if (screen === 'setup') return <Setup />;
  if (screen === 'history') return <History />;
  if ((screen === 'tiles' || screen === 'table') && match) {
    if (match.awaitingTiles && !match.finished) return <MyTiles key={handsKey} />;
    if (match.hands.length > 0) return <Table />;
  }
  return <Home />;
}
