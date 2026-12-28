import * as mockhttp from 'mockttp'
import { loadOrCreateCA } from './ca.js'
import { ExchangeStore, stripBodies } from './store.js'
import Fastify, { type FastifyRequest } from 'fastify';
import websocket from '@fastify/websocket';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { networkInterfaces } from 'node:os';
import { writeFile } from 'node:fs/promises';
import { listDevices, startIntercept, stopIntercept, sendCert, openUrl } from './adb.js';
import { randomUUID } from 'node:crypto';
import { relayFor, sourceOf } from './sources.js';
import { launchChrome } from './browser.js';
import { MockStore, mockResponse } from './mocks.js';
import { replay } from './replay.js';
import { chromeSetup } from './chrome-setup.js';
import { isLocalName, isProxied } from './guard.js';
import { TUNNEL_HOST, tunnelCommand, tunnelUp } from './tunnel.js';

const PROXY_PORT = Number(process.env.TAPLINE_PROXY_PORT ?? 8000);
const UI_PORT    = Number(process.env.TAPLINE_UI_PORT ?? 8080);
const HOST       = process.env.TAPLINE_HOST ?? '0.0.0.0';
const ALLOWED = ['127.0.0.1', '::1', ...(process.env.TAPLINE_ALLOW ?? '').split(',').map((ip) => ip.trim()).filter(Boolean)];
const isAllowed = (req: FastifyRequest) =>
    !isProxied(req.socket) && (ALLOWED.includes('*') || ALLOWED.includes(req.ip.replace('::ffff:', '')));
const DATA_DIR = process.env.TAPLINE_DATA_DIR ?? './data';
const ca = await loadOrCreateCA(path.join(DATA_DIR, 'ca'))
const proxy = mockhttp.getLocal({https: {key: ca.key, cert: ca.cert}, recordTraffic: false})
const store = new ExchangeStore()
type CertResult = 'ok' | 'cert_not_trusted' | 'cert_check_timeout';
const certChecks = new Map<string, (result: CertResult) => void>();
const mocks = new MockStore(path.join(DATA_DIR, 'mocks.json'))

await proxy.forGet(/^https:\/\/\w+\.tapline\.check\//).always()
    .thenReply(200, 'Tapline is connected and its certificate works.');

async function checkCert(serial: string): Promise<CertResult> {
    const host = `c${randomUUID().slice(0, 8)}.tapline.check`;
    let timer: NodeJS.Timeout | undefined;
    const result = new Promise<CertResult>((resolve) => {
        certChecks.set(host, resolve);
        timer = setTimeout(() => resolve('cert_check_timeout'), 15_000);
    });
    try {
        await openUrl(serial, `https://${host}/`);
        return await result;
    } finally {
        clearTimeout(timer);
        certChecks.delete(host);
    }
}
await proxy.forAnyRequest().matching((req) => !!mocks.find(req)).always()
    .thenCallback(async (req) => {
        const rule = mocks.find(req);
        return rule ? mockResponse(rule, req) : { statusCode: 503, body: 'This mock rule was just removed. Try again.' };
    });
await proxy.forAnyRequest().thenPassThrough()
await proxy.forAnyWebSocket().thenPassThrough()
await proxy.on('request', async (req) => {
    const host = new URL(req.url).hostname;
    if (host.endsWith('.tapline.check')) {
        certChecks.get(host)?.('ok');
        return;
    }
    store.addRequest({
    id: req.id,
    clientIp: req.remoteIpAddress,
    source: sourceOf(req.remoteIpAddress, req.remotePort),
    mock: mocks.find(req)?.name,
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
        source: sourceOf(req.remoteIpAddress, req.remotePort),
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

const tlsFailures = new Map<string, number>();
await proxy.on('tls-client-error', (e) => {
    const sni = e.tlsMetadata.sniHostname;
    const host = sni && URL.canParse(`https://${sni}/`) ? sni : 'unknown-host';
    console.warn(`HTTPS failed: ${host} (${e.failureCause})`);
    certChecks.get(host)?.('cert_not_trusted');
    if (host.endsWith('.tapline.check')) return;

    const source = sourceOf(e.remoteIpAddress, e.remotePort);
    const key = `${source} ${host}`;
    const now = Date.now();
    if (now - (tlsFailures.get(key) ?? 0) < 10_000) return;
    tlsFailures.set(key, now);

    store.addRequest({
        id: randomUUID(),
        clientIp: e.remoteIpAddress,
        source,
        tlsError: e.failureCause,
        request: { method: 'TLS', url: `https://${host}/`, headers: [], bodySize: 0 },
        timing: { start: now },
        state: 'aborted',
    });
});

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
for (const d of await listDevices(PROXY_PORT).catch(() => [])) {
    if (!d.on) continue;
    await startIntercept(d.serial, PROXY_PORT, await relayFor(d.serial, d.name, PROXY_PORT))
        .catch((e) => console.error(`Could not reconnect ${d.name}`, e));
}
console.log(`Proxy listening on :${PROXY_PORT}`);

const app = Fastify();
app.addHook('onRequest', async (req, reply) => {
    reply.header('x-frame-options', 'DENY').header('content-security-policy', "frame-ancestors 'none'");
    if (!isLocalName(req.headers.host)) return reply.code(403).send({ error: 'Open Tapline by its IP address instead.' });
});
await app.register(websocket);

app.get('/api/v1/health', async () => ({
    ok: true,
    proxyPort: PROXY_PORT,
    addresses: Object.values(networkInterfaces()).flat()
        .filter((a) => a && a.family === 'IPv4' && !a.internal)
        .map((a) => a!.address),
}));

const chromeArgs = [
    `--proxy-server=http://${TUNNEL_HOST}:${PROXY_PORT}`,
    `--ignore-certificate-errors-spki-list=${await mockhttp.generateSPKIFingerprint(ca.cert)}`,
    '--no-first-run',
    '--no-default-browser-check',
].join(' ');

app.get('/api/v1/tunnel', async () => ({
    enabled: !!TUNNEL_HOST,
    connected: !!TUNNEL_HOST && await tunnelUp(),
    command: TUNNEL_HOST ? tunnelCommand() : '',
    chromeArgs: TUNNEL_HOST ? chromeArgs : '',
}));

app.get('/api/v1/chrome-setup', async (_req, reply) => {
    if (!TUNNEL_HOST) return reply.code(404).send({ error: 'not_found' });
    return reply.type('text/plain; charset=utf-8').send(chromeSetup(chromeArgs));
});

app.get('/api/v1/devices', async (_req, reply) => {
    try { return await listDevices(PROXY_PORT); }
    catch { return reply.code(503).send({ error: 'adb_unavailable' }); }
});

app.post('/api/v1/devices/:serial/:action', async (req, reply) => {
    const local = isAllowed(req);
    if (!local || req.headers['x-tapline'] !== '1') return reply.code(403).send({ error: 'forbidden' });

    const { serial, action } = req.params as { serial: string; action: string };
    try {
        const devices = await listDevices(PROXY_PORT);
        const device = devices.find((d) => d.serial === serial && d.state === 'device');
        if (!device) return reply.code(404).send({ error: 'device_not_ready' });

        if (action === 'start') {
            let result: CertResult | undefined;
            try {
                await startIntercept(serial, PROXY_PORT, await relayFor(serial, device.name, PROXY_PORT));
                result = await checkCert(serial);
            } finally {
                if (result !== 'ok') await stopIntercept(serial, PROXY_PORT);
            }
            if (result !== 'ok') return reply.code(409).send({ error: result });
        }
        else if (action === 'stop') await stopIntercept(serial, PROXY_PORT);
        else if (action === 'cert') {
            const file = path.join(DATA_DIR, 'tapline-ca.crt');
            await writeFile(file, ca.cert);
            await sendCert(serial, file);
        } else return reply.code(404).send({ error: 'unknown_action' });
        return { ok: true };
    } catch (e) {
        console.error(e);
        return reply.code(500).send({ error: 'adb_failed' });
    }
});

app.post('/api/v1/browser', async (req, reply) => {
    const local = isAllowed(req);
    if (!local || req.headers['x-tapline'] !== '1') return reply.code(403).send({ error: 'forbidden' });

    const input = (req.body as { url?: unknown } | undefined)?.url;
    const url = typeof input === 'string' ? URL.parse(input) : null;
    if (!url || !['http:', 'https:'].includes(url.protocol)) return reply.code(400).send({ error: 'bad_url' });

    try {
        const port = await relayFor('chrome', 'Chrome', PROXY_PORT);
        await launchChrome(url.href, port, await mockhttp.generateSPKIFingerprint(ca.cert));
        return { ok: true };
    } catch (e) {
        console.error(e);
        return reply.code(500).send({ error: 'launch_failed' });
    }
});

app.get('/api/v1/mocks', async () => mocks.list());

app.route({
    method: ['POST', 'PUT', 'DELETE'],
    url: '/api/v1/mocks/:id?',
    handler: async (req, reply) => {
        const local = isAllowed(req);
        if (!local || req.headers['x-tapline'] !== '1') return reply.code(403).send({ error: 'forbidden' });

        const { id = '' } = req.params as { id?: string };
        if (req.method === 'DELETE') mocks.remove(id);
        else {
            const saved = req.method === 'POST' ? mocks.add(req.body) : mocks.update(id, req.body);
            if (!saved) return reply.code(400).send({ error: 'bad_rule' });
        }
        return { ok: true };
    },
});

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

app.post('/api/v1/exchanges/:id/replay', async (req, reply) => {
    const local = isAllowed(req);
    if (!local || req.headers['x-tapline'] !== '1') return reply.code(403).send({ error: 'forbidden' });

    const ex = store.get((req.params as { id: string }).id);
    if (!ex) return reply.code(404).send({ error: 'not_found' });
    if (ex.request.body?.includes('\uFFFD')) return reply.code(422).send({ error: 'binary_body' });
    try {
        await replay(ex, await relayFor('replay', 'Replay', PROXY_PORT));
        return { ok: true };
    } catch (e) {
        console.error(e);
        return reply.code(500).send({ error: 'replay_failed' });
    }
});

app.delete('/api/v1/exchanges', async (req, reply) => {
    if (!isAllowed(req) || req.headers['x-tapline'] !== '1') return reply.code(403).send({ error: 'forbidden' });
    store.clear();
    return { ok: true };
});

const sockets = new Set<any>();
app.get('/api/v1/events', {websocket: true}, (socket, req) => {
    const origin = req.headers.origin;
    if (origin && URL.parse(origin)?.host !== req.headers.host) return socket.close(1008, 'forbidden');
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