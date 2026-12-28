import { useEffect, useState } from 'react';
import Devices from './Devices';
import Mocks, { type Draft, type MockRule } from './Mocks';
import { copyText } from './copy';

type Header = [string, string];
interface WsMessage { dir: 'up' | 'down'; time: number; size: number; text?: string }

interface Exchange {
  id: string;
  n: number;
  source?: string;
  mock?: string;
  tlsError?: string;
  request: { method: string; url: string; headers: Header[]; bodySize: number; body?: string };
  response?: { status: number; statusText: string; headers: Header[]; bodySize: number; body?: string; bodyDropped?: boolean };
  timing: { start: number; durationMs?: number };
  state: 'pending' | 'complete' | 'aborted';
  messages?: WsMessage[];
  messageCount?: number;
}

function statusClass(s?: number): string {
  if(s === undefined) return 's'
  return `s s-${Math.floor(s/100)}`
}

function fmtSize(size: number): string {
  if(size < 1024) return `${size} B`
  const kb = size / 1024
  const short = (n: number) => n.toFixed(n < 99.95 ? 1 : 0)
  return kb < 1023.5 ? `${short(kb)} KB` : `${short(kb / 1024)} MB`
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

const shq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
const SKIP = /^(:.*|host|content-length|connection|proxy-connection|accept-encoding)$/i;

function toCurl({ request: r }: Exchange): string {
  const parts = [`curl ${shq(r.url)}`, r.method === 'HEAD' ? '-I' : `-X ${r.method}`];
  for (const [k, v] of r.headers) if (!SKIP.test(k)) parts.push(`-H ${shq(`${k}: ${v}`)}`);
  if (r.body) parts.push(`--data-raw ${shq(r.body)}`);
  parts.push('--compressed');
  return parts.join(' \\\n  ');
}

function Messages({ list }: { list: WsMessage[] }) {
  if (list.length === 0) return <p className="empty">No messages yet.</p>;
  return (
    <div className="msgs">
      {list.map((m, i) => (
        <div key={i} className={`msg ${m.dir}`}>
          <span aria-label={m.dir === 'up' ? 'Sent by app' : 'Sent by server'}>{m.dir === 'up' ? '↑' : '↓'}</span>
          <time>{new Date(m.time).toLocaleTimeString()}</time>
          <code>{m.text ?? `(binary, ${fmtSize(m.size)})`}</code>
        </div>
      ))}
    </div>
  );
}

function DetailPanel({ ex, onClose, onMock }: { ex: Exchange, onClose: () => void, onMock: () => void }) {
  const [tab, setTab] = useState<'headers' | 'body'>('headers');
  const [copyLabel, setCopyLabel] = useState('Copy as cURL')

  const copyCurl = async () => {
    setCopyLabel((await copyText(toCurl(ex))) ? 'Copied' : 'Copy failed')
    setTimeout(() => setCopyLabel('Copy as cURL'), 1500)
  }
  const isWs = ex.response?.status === 101
  const [replayLabel, setReplayLabel] = useState('Replay')
  const replay = async () => {
    const r = await fetch(`/api/v1/exchanges/${ex.id}/replay`, { method: 'POST', headers: { 'x-tapline': '1' } }).catch(() => undefined)
    setReplayLabel(r?.ok ? 'Sent' : r?.status === 422 ? 'Cannot replay files' : 'Replay failed')
    setTimeout(() => setReplayLabel('Replay'), 1500)
  }

  return (
    <>
      <section className='detail'>
        <div className="head">
          <span className={`m m-${ex.request.method.toLowerCase()}`}>{ex.request.method}</span>
          <span className={statusClass(ex.response?.status)}>
            {ex.response ? `${ex.response.status} ${ex.response.statusText}` : ex.state}
          </span>
          <span className="muted">{fmtTime(ex.timing.durationMs)}</span>
          {ex.source && <span className="muted">from {ex.source}</span>}
          <button type="button" className="close" aria-label="Close" onClick={onClose}>
            ✕
          </button>
          <div className="url">{ex.request.url}</div>
          {!isWs && <button type="button" className="action" onClick={replay}>{replayLabel}</button>}
          <button type="button" className="action" onClick={copyCurl}>{copyLabel}</button>
          {!isWs && <button type="button" className="action" onClick={onMock}>Mock this</button>}
          {ex.mock && <div className="note">Served by mock rule <b>{ex.mock}</b>. The real server was not contacted.</div>}
        </div>
        
        <div className="tabs">
          <button className={tab === 'headers' ? 'on' : ''} onClick={() => setTab('headers')}>Headers</button>
          <button className={tab === 'body' ? 'on' : ''} onClick={() => setTab('body')}>{isWs ? 'Messages' : 'Body'}</button>        
        </div>

        {tab === 'headers' ? (
          <>
            <h3>Request</h3>
            <Headers list={ex.request.headers} />
            <h3>Response</h3>
            {ex.response ? <Headers list={ex.response.headers} /> : <p className="muted">Waiting for response…</p>}
          </>
        ) : isWs ? (
          <Messages list={ex.messages ?? []} />
        ) : (
          <>
            {ex.request.body && (<><h3>Request body</h3><pre>{prettyBody(ex.request.body)}</pre></>)}
            <h3>Response body</h3>
            {ex.response ? <pre>{ex.response.bodyDropped ? '(removed to save memory)' : prettyBody(ex.response.body)}</pre> : <p className="muted">Waiting for response…</p>}
          </>
        )}
      </section>
      
    </>
  );
}

function TlsFailure({ ex, onClose }: { ex: Exchange, onClose: () => void }) {
  return (
    <section className="detail">
      <div className="head">
        <span className="m">TLS</span>
        <span className="s s-5">HTTPS failed</span>
        {ex.source && <span className="muted">from {ex.source}</span>}
        <button type="button" className="close" aria-label="Close" onClick={onClose}>✕</button>
        <div className="url">{new URL(ex.request.url).host}</div>
        <div className="note">
          {ex.tlsError === 'cert-rejected'
            ? 'The app does not trust the Tapline certificate, so this request could not be read.'
            : 'The app closed the connection before it was secure. It probably does not trust the Tapline certificate.'}
        </div>
        <p className="muted">Is this your own app? Install the certificate and add the debug build setting from the Connect page. Other apps, and apps that use certificate pinning, usually cannot be read.</p>
      </div>
    </section>
  )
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

const FILTERS = ['All', 'JSON', 'Images', 'WebSocket', 'Errors', 'Mocked'] as const;
type Filter = (typeof FILTERS)[number];

function matches(e: Exchange, filter: Filter, q: string): boolean {
  const status = e.response?.status;
  if (filter === 'JSON' && typeOf(e) !== 'json') return false;
  if (filter === 'Images' && typeOf(e) !== 'image') return false;
  if (filter === 'Errors' && e.state !== 'aborted' && (status ?? 0) < 400) return false;
  if (filter === 'WebSocket' && typeOf(e) !== 'ws') return false;
  if (filter === 'Mocked' && !e.mock) return false;
  
  const s = q.trim().toLowerCase();
  if (!s) return true;
  const u = new URL(e.request.url);
  return `${u.host}${u.pathname}${u.search} ${status ?? ''}`.toLowerCase().includes(s);
}

const MAX_ROWS = 5000

function Logo() {
  return (
    <div className="logo">
      <svg aria-hidden="true" width="22" height="22" viewBox="0 0 64 64" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <rect x="2" y="2" width="60" height="60" rx="13" fill="#0F0D15" stroke="#B197FC" strokeWidth="3" />
        <path d="M20 20 L10 32 L20 44 M44 20 L54 32 L44 44" stroke="#ECE9F2" strokeWidth="5" />
        <circle cx="30" cy="30" r="6.5" stroke="#B197FC" strokeWidth="4.5" />
        <circle cx="30" cy="30" r="2.8" fill="#ECE9F2" />
        <path d="M35.5 35.5 L40 40" stroke="#B197FC" strokeWidth="5" />
      </svg>
      <div>tap<span>line</span></div>
    </div>
  )
}

export default function App() {
  const [items, setItems] = useState<Exchange[]>([]);
  const [selectedId, setSelectedId] = useState<string>()
  const [detail, setDetail] = useState<Exchange>()
  const selected = items.find((e) => e.id === selectedId)
  const [proxyPort, setProxyPort] = useState<number>()
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<Filter>('All')
  const rows = items.filter((e) => matches(e, filter, q))
  const [addresses, setAddresses] = useState<string[]>([])
  const [view, setView] = useState<'traffic' | 'devices' | 'mocks'>('traffic')
  const [mocks, setMocks] = useState<MockRule[]>([])
  const [draft, setDraft] = useState<Draft>()
  const mocksOn = mocks.filter((r) => r.on).length
  const [devices, setDevices] = useState<{ state: string; on: boolean }[]>()
  const connected = devices?.filter((d) => d.state === 'device') ?? []
  const intercepting = connected.filter((d) => d.on).length
  const total = `${connected.length} ${connected.length === 1 ? 'device' : 'devices'}`
  const deviceStatus = !devices ? 'No adb connection'
    : connected.length === 0 ? 'No devices'
    : intercepting === 0 ? `${total} ready`
    : intercepting === connected.length ? `Intercepting ${total}`
    : `Intercepting ${intercepting} of ${total}`

  useEffect(() => {
    const check = async () => {
      if (document.hidden) return
      const r = await fetch('/api/v1/devices').catch(() => undefined)
      setDevices(r?.ok ? await r.json() : undefined)
    }
    check()
    const timer = setInterval(check, 5000)
    return () => clearInterval(timer)
  }, [])

  const loadMocks = async () => {
    const r = await fetch('/api/v1/mocks').catch(() => undefined)
    if (r?.ok) setMocks(await r.json())
  }
  useEffect(() => { loadMocks() }, [])

  const openMocks = (ex?: Exchange) => {
    const u = ex && new URL(ex.request.url)
    setDraft(ex && u && {
      on: true,
      name: `${ex.request.method} ${u.pathname}`,
      method: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(ex.request.method) ? ex.request.method : 'ANY',
      url: ex.request.url,
      status: ex.response?.status ?? 200,
      delay: 0,
      body: ex.response?.body ? prettyBody(ex.response.body) : '',
    })
    setView('mocks')
  }

  useEffect(() => {
    let ws: WebSocket
    let timer: number | undefined
    let stopped = false

    const connect = () => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws'
      ws = new WebSocket(`${proto}://${location.host}/api/v1/events`)

      ws.onopen = async () => {
        try {
          const [health, exchanges] = await Promise.all(
            ['/api/v1/health', `/api/v1/exchanges?limit=${MAX_ROWS}`].map((url) => fetch(url).then((r) => r.json())),
          )
          setProxyPort(health.proxyPort)
          setAddresses(health.addresses)
          setItems(exchanges)
        } catch {
          ws.close()
        }
      }

      ws.onmessage = (m) => {
        const ev = JSON.parse(m.data)
        if (ev.type === 'cleared') {
          setItems([])
          setSelectedId(undefined)
        } else if (ev.type === 'exchange.request') {
          setItems((prev) => [ev.exchange, ...prev.filter((x) => x.id !== ev.exchange.id)].slice(0, MAX_ROWS))
        } else {
          setItems((prev) => prev.map((x) => (x.id === ev.exchange.id ? ev.exchange : x)))
        }
      }

      ws.onclose = () => {
        if (stopped) return
        setProxyPort(undefined)
        timer = window.setTimeout(connect, 2000)
      }
    }

    connect()
    return () => {
      stopped = true
      clearTimeout(timer)
      ws.close()
    }
  }, [])

  useEffect(() => {
    if(!selectedId) return setDetail(undefined)
    fetch(`/api/v1/exchanges/${selectedId}`).then((r) => (r.ok ? r.json() : undefined)).then(setDetail)
  }, [selectedId, selected?.state, selected?.response?.status, selected?.messageCount])

  const closeDetail = () => {
    setDetail(undefined)
    setSelectedId(undefined)
  }

  const clearTraffic = async () => {
    if (!confirm('Delete all captured traffic?')) return
    const r = await fetch('/api/v1/exchanges', { method: 'DELETE', headers: { 'x-tapline': '1' } }).catch(() => undefined)
    if (!r?.ok) alert('Could not clear traffic')
  }

  const shownSize = rows.reduce((sum, e) => sum + (e.response?.bodySize ?? 0), 0)


  return (
    <>
      <div className='root'>
        <header className='header'>
          <Logo />
          <div className='pill'>
            <span className={proxyPort ? 'dot on' : 'dot'} aria-hidden="true" />
            <span>{proxyPort ? 'Capturing' : 'Offline'}</span>
            {proxyPort && <code>{location.hostname}:{proxyPort}</code>}
          </div>
          <button type="button" className="pill" onClick={() => setView('devices')}>
            <span className={intercepting ? 'dot on' : 'dot'} aria-hidden="true" />
            <span>{deviceStatus}</span>
          </button>
          {view === 'traffic' ? (
            <>
              <button type="button" className="action right" onClick={() => openMocks()}>
                Mock rules{mocksOn > 0 && <span className="badge">{mocksOn} on</span>}
              </button>
              <button type="button" className="action" onClick={() => setView('devices')}>Connect</button>
            </>
          ) : (
            <button type="button" className="action right" onClick={() => setView('traffic')}>← Back to traffic</button>
          )}
        </header>

        {view === 'devices' ? <Devices port={proxyPort} addresses={addresses} />
          : view === 'mocks' ? <Mocks rules={mocks} draft={draft} reload={loadMocks} /> : (          <>
            <div className='filter'>
              <input
                type="search"
                aria-label="Filter requests"
                placeholder="Filter by host, path or status…"
                value={q}
                onChange={(ev) => setQ(ev.target.value)}
              />
              {FILTERS.map((f) => (
                <button
                  key={f}
                  type="button"
                  className={f === filter ? 'chip on' : 'chip'}
                  aria-pressed={f === filter}
                  onClick={() => setFilter(f)}
                >
                  {f}
                </button>
              ))}
              <button type="button" className="clear" disabled={items.length === 0} onClick={clearTraffic}>
                Clear traffic
              </button>
            </div>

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
                      <th>Source</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((e) => {
                      const u = new URL(e.request.url);
                      return (
                        <tr key={e.id} onClick={() => setSelectedId(e.id)} className={e.id === selectedId ? 'sel' : ''}>
                           <td>{e.n}</td>
                          <td className={`m m-${e.request.method.toLowerCase()}`}>{e.request.method}</td>
                          <td className={statusClass(e.response?.status)}>
                            {e.state === 'aborted' ? 'ERR' : e.response?.status ?? '…'}
                          </td>
                          <td>{u.host}</td>
                          <td>{e.mock && <span className="badge">MOCK</span>} {u.pathname + u.search}</td>
                          <td>{typeOf(e)}</td>
                          <td>{e.response ? fmtSize(e.response.bodySize) : ''}</td>
                          <td className={(e.timing.durationMs ?? 0) >= 1000 ? 'slow' : ''}>{fmtTime(e.timing.durationMs)}</td>
                          <td>{e.source}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {rows.length === 0 && (
                  <p className="empty">
                    {items.length === 0 ? 'No traffic captured yet.' : 'No requests match this filter.'}
                  </p>
                )}
              </div>
              {detail?.tlsError ? <TlsFailure ex={detail} onClose={closeDetail} />
                : detail && <DetailPanel ex={detail} onMock={() => openMocks(detail)} onClose={closeDetail} />}
            </div>
            <footer className='footer'>
              <span>{rows.length} of {items.length} shown</span>
              <span>{fmtSize(shownSize)}</span>
            </footer>
          </>
        )}

        
      </div>
    </>
  );
}