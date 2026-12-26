import { useEffect, useState } from 'react';

type Header = [string, string];
interface Exchange {
  id: string;
  request: { method: string; url: string; headers: Header[]; bodySize: number; body?: string };
  response?: { status: number; statusText: string; headers: Header[]; bodySize: number; body?: string };
  timing: { start: number; durationMs?: number };
  state: 'pending' | 'complete' | 'aborted';
}

export default function App() {
  const [items, setItems] = useState<Exchange[]>([]);   // ① state

  useEffect(() => {
  fetch('/api/v1/exchanges')
    .then((r) => r.json())
    .then((data) => setItems(data));

  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${proto}://${location.host}/api/v1/events`);

  ws.onmessage = (m) => {
  const ev = JSON.parse(m.data);
  if (ev.type === 'cleared') {
    setItems([]);
  } else if (ev.type === 'exchange.request') {
    setItems((prev) => [ev.exchange, ...prev]);
  } else {
    // exchange.response or exchange.abort → replace the row with the same id
    setItems((prev) => prev.map((x) => (x.id === ev.exchange.id ? ev.exchange : x)));
  }
};

  return () => ws.close();                              // cleanup
}, []);

  return (                                               // ③ UI from state
    <ul>
      {items.map((e) => (
        <li key={e.id}>
          {e.request.method} {e.response?.status ?? '…'} {e.request.url}
        </li>
      ))}
    </ul>
  );
}