import { request } from 'node:http';
import type { Exchange } from './store.js';

const SKIP = /^(:.*|host|connection|proxy-.*|keep-alive|upgrade|expect|te|trailer|transfer-encoding|content-length|content-encoding)$/i;

export function replay({ request: r }: Exchange, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const body = r.body ?? '';
    const headers: string[] = ['Host', new URL(r.url).host];
    for (const [k, v] of r.headers) if (!SKIP.test(k)) headers.push(k, v);
    if (body) headers.push('Content-Length', String(Buffer.byteLength(body)));

    const req = request({ host: '127.0.0.1', port, method: r.method, path: r.url, headers, agent: false }, (res) => res.resume());
    req.on('error', reject);
    req.on('finish', resolve);
    req.end(body);
  });
}