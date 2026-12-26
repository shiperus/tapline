import * as mockhttp from 'mockttp'
import { loadOrCreateCA } from './ca.js'
import { ExchangeStore } from './store.js'

const ca = await loadOrCreateCA('./data/ca')
const proxy = mockhttp.getLocal({https: {key: ca.key, cert: ca.cert}})
const store = new ExchangeStore()

await proxy.forAnyRequest().thenPassThrough()
await proxy.on('request', async (req) => {
    store.addRequest({
    id: req.id,
    clientIp: req.remoteIpAddress,
    request: { method: req.method, url: req.url, headers: req.rawHeaders as [string, string][], bodySize: req.body.buffer.length },
    timing: { start: req.timingEvents.startTime },
    state: 'pending',
  });
  const body = await req.body.getText();
  const ex = store.get(req.id);
  if (ex) ex.request.body = body;
  console.log(`→ ${req.id.slice(0, 8)} ${req.method} ${req.url}`);
})

await proxy.on('response', async (resp) => {
    const body = await resp.body.getText();
    const t = resp.timingEvents;
    store.update(resp.id, (ex) => {
        ex.response = {
            status: resp.statusCode,
            statusText: resp.statusMessage,
            headers: resp.rawHeaders as [string, string][],
            bodySize: resp.body.buffer.length,
            body
        };
        ex.timing.durationMs = Math.round((t.responseSentTimestamp ?? t.startTimestamp) - t.startTimestamp);
        ex.state = 'complete';
    }, 'exchange.response')
    console.log(`← ${resp.id.slice(0, 8)} ${resp.statusCode}`)
    console.log(`[store] ${store.list().length} exchanges`);
    console.log(JSON.stringify(store.get(resp.id), null, 2));
})

await proxy.on('abort', (resp) => {
    store.update(resp.id, (ex) => { ex.state = 'aborted'; }, 'exchange.abort')
    console.log(`← ${resp.id.slice(0, 8)} Abort`)
})
await proxy.start(8000)
console.log('Proxy listening on :8000');