import { useEffect, useState } from 'react';

type Header = [string, string];
interface Exchange {
  id: string;
  request: { method: string; url: string; headers: Header[]; bodySize: number; body?: string };
  response?: { status: number; statusText: string; headers: Header[]; bodySize: number; body?: string };
  timing: { start: number; durationMs?: number };
  state: 'pending' | 'complete' | 'aborted';
}

function statusClass(s?: number): string {
  if(s === undefined) return 's'
  return `s s-${Math.floor(s/100)}`
}

function fmtSize(size: number): string {
  if(size < 1024) return `${size} B`
  if(size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
  return `${(size / (1024 * 1024)).toFixed(1)} MB`
}

function fmtTime(ms?: number): string {
  if(ms === undefined) return '...'
  if(ms < 1000) return `${ms} ms`
  return `${(ms/1000).toFixed(1)} s`
}

function Headers({ list }: { list: Header[] }) {
  const secret = /^(authorization|cookie|set-cookie)$/i;
  return (
    <dl className="hdrs">
      {list.map(([k, v], i) => (
        <div key={i}>
          <dt>{k}</dt>
          <dd>{secret.test(k) ? v.slice(0, 12) + '…' : v}</dd>
        </div>
      ))}
    </dl>
  );
}

function prettyBody(body?: string) {
  if (!body) return '(empty body)';
  try { return JSON.stringify(JSON.parse(body), null, 2); } catch { return body; }
}

function DetailPanel({ ex, onClose }: { ex: Exchange, onClose: () => void }) {
  const [tab, setTab] = useState<'headers' | 'body'>('headers');
  return (
    <>
      <section className='detail'>
        <div className="head">
          <span className={`m m-${ex.request.method.toLowerCase()}`}>{ex.request.method}</span>
          <span className={statusClass(ex.response?.status)}>
            {ex.response ? `${ex.response.status} ${ex.response.statusText}` : ex.state}
          </span>
          <span className="muted">{fmtTime(ex.timing.durationMs)}</span>
          <button type="button" className="close" aria-label="Close" onClick={onClose}>
            ✕
          </button>
          <div className="url">{ex.request.url}</div>
        </div>
        
        <div className="tabs">
          <button className={tab === 'headers' ? 'on' : ''} onClick={() => setTab('headers')}>Headers</button>
          <button className={tab === 'body' ? 'on' : ''} onClick={() => setTab('body')}>Body</button>
        </div>

        {tab === 'headers' ? (
          <>
            <h3>Request</h3>
            <Headers list={ex.request.headers} />
            <h3>Response</h3>
            {ex.response ? <Headers list={ex.response.headers} /> : <p className="muted">Waiting for response…</p>}
          </>
        ) : (
          <>
            {ex.request.body && (<><h3>Request body</h3><pre>{prettyBody(ex.request.body)}</pre></>)}
            <h3>Response body</h3>
            {ex.response ? <pre>{prettyBody(ex.response.body)}</pre> : <p className="muted">Waiting for response…</p>}
          </>
        )}
      </section>
      
    </>
  );
}

function typeOf(ex: Exchange): string {
  const ct = ex.response?.headers.find(([k]) => k.toLowerCase() === 'content-type')?.[1] ?? '';
  if (ex.response?.status === 101) return 'ws';
  if (ct.includes('json')) return 'json';
  if (ct.includes('html')) return 'html';
  if (ct.startsWith('image/')) return 'image';
  if (ct.includes('javascript')) return 'js';
  if (ct.includes('css')) return 'css';
  return ct ? ct.split(';')[0].split('/')[1] ?? 'other' : '';
}

export default function App() {
  const [items, setItems] = useState<Exchange[]>([]);
  const [selectedId, setSelectedId] = useState<string>()
  const [detail, setDetail] = useState<Exchange>()

  const selected = items.find((e) => e.id === selectedId)

  useEffect(() => {
    fetch('/api/v1/exchanges')
      .then((r) => r.json())
      .then((data) => setItems(data));

    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/api/v1/events`);

    ws.onmessage = (m) => {
      const ev = JSON.parse(m.data);
      if (ev.type === 'cleared') {
        setItems([])
        setSelectedId(undefined)
      } else if (ev.type === 'exchange.request') {
        setItems((prev) => [ev.exchange, ...prev]);
      } else {
         setItems((prev) => prev.map((x) => (x.id === ev.exchange.id ? ev.exchange : x)));
      }
    };
    return () => ws.close();
  }, []);

  useEffect(() => {
    if(!selectedId) return setDetail(undefined)
    fetch(`/api/v1/exchanges/${selectedId}`).then((r) => (r.ok ? r.json() : undefined)).then(setDetail)
  }, [selectedId, selected?.state])

  return (
    <div className='split'>
      <div className='list'>
        <table className="t">
          <thead>
            <tr>
              <th>#</th>
              <th>Method</th>
              <th>Status</th>
              <th>Host</th>
              <th>Path</th>
              <th>Type</th>
              <th>Size</th>
              <th>Time</th>
            </tr>
          </thead>
          <tbody>
            {items.map((e, index) => {
              const u = new URL(e.request.url);
              return (
                <tr key={e.id} onClick={() => setSelectedId(e.id)} className={e.id === selectedId ? 'sel' : ''}>
                  <td>{items.length - index}</td>
                  <td className={`m m-${e.request.method.toLowerCase()}`}>{e.request.method}</td>
                  <td className={statusClass(e.response?.status)}>
                    {e.state === 'aborted' ? 'ERR' : e.response?.status ?? '…'}
                  </td>
                  <td>{u.host}</td>
                  <td>{u.pathname + u.search}</td>
                  <td>{typeOf(e)}</td>
                  <td>{e.response ? fmtSize(e.response.bodySize) : ''}</td>
                  <td>{fmtTime(e.timing.durationMs)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {detail && <DetailPanel ex={detail} onClose={() => {
        setDetail(undefined)
        setSelectedId(undefined)
      }}/>}
    </div>
  
  );
}