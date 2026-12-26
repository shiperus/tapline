import * as mockhttp from 'mockttp'
import { loadOrCreateCA } from './ca.js'
import { ExchangeStore } from './store.js'
import Fastify from 'fastify';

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

const app = Fastify();

app.get('/api/v1/health', async () => ({ ok: true, proxyPort: 8000 }));

app.get('/api/v1/exchanges', async (req) => {
    const { limit } = req.query as { limit?: string };
    return store.list(limit ? Number(limit) : 500);
});

app.get('/api/v1/exchanges/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const ex = store.get(id);
    if (!ex) return reply.code(404).send({ error: 'not_found' });
    return ex;
});

app.delete('/api/v1/exchanges', async () => {
    store.clear();
    return { ok: true };
});

app.get('/ca.pem', async (_req, reply) => {
    return reply
        .type('application/x-pem-file')
        .header('content-disposition', 'attachment; filename="violet-tap-ca.pem"')
        .send(ca.cert);
});

await app.listen({ port: 8080, host: '0.0.0.0' });
console.log('API on http://localhost:8080');