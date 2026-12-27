import * as mockhttp from 'mockttp'
import { loadOrCreateCA } from './ca.js'
import { ExchangeStore, stripBodies } from './store.js'
import Fastify from 'fastify';
import websocket from '@fastify/websocket';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { networkInterfaces } from 'node:os';

const PROXY_PORT = Number(process.env.TAPLINE_PROXY_PORT ?? 8000);
const UI_PORT    = Number(process.env.TAPLINE_UI_PORT ?? 8080);
const HOST       = process.env.TAPLINE_HOST ?? '0.0.0.0';
const DATA_DIR = process.env.TAPLINE_DATA_DIR ?? './data';
const ca = await loadOrCreateCA(path.join(DATA_DIR, 'ca'))
const proxy = mockhttp.getLocal({https: {key: ca.key, cert: ca.cert}})
const store = new ExchangeStore()

await proxy.forAnyRequest().thenPassThrough()
await proxy.forAnyWebSocket().thenPassThrough()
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
})

await proxy.on('abort', (resp) => {
    store.update(resp.id, (ex) => { ex.state = 'aborted'; }, 'exchange.abort')
    console.log(`← ${resp.id.slice(0, 8)} Abort`)
})

await proxy.on('websocket-request', (req) => {
    store.addRequest({
        id: req.id,
        clientIp: req.remoteIpAddress,
        request: { method: req.method, url: req.url, headers: req.rawHeaders as [string, string][], bodySize: 0 },
        timing: { start: req.timingEvents.startTime },
        state: 'pending',
    });
})

await proxy.on('websocket-accepted', (resp) => {
    store.update(resp.id, (ex) => {
        ex.response = {
            status: resp.statusCode,
            statusText: resp.statusMessage,
            headers: resp.rawHeaders as [string, string][],
            bodySize: 0,
        };
    }, 'exchange.response')
})

await proxy.on('websocket-close', (ws) => {
    store.update(ws.streamId, (ex) => {
        ex.timing.durationMs = Date.now() - ex.timing.start;
        ex.state = 'complete';
    }, 'exchange.response')
})

const recordMessage = (m: { streamId: string; direction: 'sent' | 'received'; content: Uint8Array; isBinary: boolean }) => {
    store.addMessage(m.streamId, {
        dir: m.direction === 'received' ? 'up' : 'down',
        time: Date.now(),
        size: m.content.length,
        text: m.isBinary ? undefined : Buffer.from(m.content).toString('utf8'),
    });
}
await proxy.on('websocket-message-received', recordMessage)
await proxy.on('websocket-message-sent', recordMessage)

await proxy.start(PROXY_PORT)
console.log(`Proxy listening on :${PROXY_PORT}`);

const app = Fastify();
await app.register(websocket);

app.get('/api/v1/health', async () => ({
    ok: true,
    proxyPort: PROXY_PORT,
    addresses: Object.values(networkInterfaces()).flat()
        .filter((a) => a && a.family === 'IPv4' && !a.internal)
        .map((a) => a!.address),
}));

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

const sockets = new Set<any>();
app.get('/api/v1/events', {websocket: true}, (socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
})

store.on('event', (ev) => {
    const msg = JSON.stringify(ev.exchange ? { ...ev, exchange: stripBodies(ev.exchange) } : ev);
    sockets.forEach((socket) => {
        if (socket.readyState === socket.OPEN) socket.send(msg);
    })
})

app.get('/ca.pem', async (_req, reply) => {
    return reply
        .type('application/x-pem-file')
        .header('content-disposition', 'attachment; filename="tapline-ca.pem"')
        .send(ca.cert);
});

app.get('/ca.crt', async (_req, reply) => {
    return reply
        .type('application/x-x509-ca-cert')
        .header('content-disposition', 'attachment; filename="tapline-ca.crt"')
        .send(ca.cert);
});

const here = path.dirname(fileURLToPath(import.meta.url));   // folder of this file
const webDist = path.resolve(here, '../../web/dist');

if (existsSync(webDist)) {
  await app.register(fastifyStatic, { root: webDist });
} else {
  app.get('/', async () => ({ msg: 'UI not built yet: run pnpm -F @tapline/web build' }));
}

await app.listen({ port: UI_PORT, host: HOST });
console.log(`UI + API on http://${HOST}:${UI_PORT}`);

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, async () => {
    await proxy.stop();
    await app.close();
    process.exit(0);
  });
}