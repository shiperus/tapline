import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

export interface MockRule {
  id: string; on: boolean; name: string; method: string;
  url: string; status: number; delay: number; body: string;
}

const METHODS = ['ANY', 'GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

function parseRule(input: unknown): Omit<MockRule, 'id'> | undefined {
  const r = (input ?? {}) as Partial<MockRule>;
  const url = typeof r.url === 'string' ? URL.parse(r.url.trim()) : null;
  if (!url || !['http:', 'https:'].includes(url.protocol)) return;
  if (typeof r.method !== 'string' || !METHODS.includes(r.method)) return;
  if (!Number.isInteger(r.status) || r.status! < 200 || r.status! > 599) return;
  if (!Number.isInteger(r.delay) || r.delay! < 0 || r.delay! > 60_000) return;
  if (typeof r.body !== 'string') return;
  url.hash = '';
  const name = (typeof r.name === 'string' && r.name.trim()) || `${r.method} ${url.href}`;
  return { on: r.on !== false, name, method: r.method, url: url.href, status: r.status!, delay: r.delay!, body: r.body };
}

function loadRules(file: string): MockRule[] {
  if (!existsSync(file)) return [];
  const text = readFileSync(file, 'utf8');
  try {
    const rules = JSON.parse(text);
    if (Array.isArray(rules)) return rules;
  } catch { /* handled below */ }
  renameSync(file, `${file}.broken`);
  console.error(`Mock rules could not be read. Starting without them. The old file is now ${file}.broken`);
  return [];
}

export class MockStore {
  private rules: MockRule[];

  constructor(private readonly file: string) {
     this.rules = loadRules(file);
  }

  private save() {
    writeFileSync(`${this.file}.tmp`, JSON.stringify(this.rules, null, 2));
    renameSync(`${this.file}.tmp`, this.file);
  }

  list() { return this.rules; }

  add(input: unknown): boolean {
    const rule = parseRule(input);
    if (!rule) return false;
    this.rules.unshift({ id: randomUUID(), ...rule });
    this.save();
    return true;
  }

  update(id: string, input: unknown): boolean {
    const rule = parseRule(input);
    const i = this.rules.findIndex((r) => r.id === id);
    if (!rule || i < 0) return false;
    this.rules[i] = { id, ...rule };
    this.save();
    return true;
  }

  remove(id: string) {
    this.rules = this.rules.filter((r) => r.id !== id);
    this.save();
  }

  find(req: MockRequest): MockRule | undefined {
    const method = preflightMethod(req) ?? req.method;
    return this.rules.find((r) =>
      r.on
      && (r.method === 'ANY' || r.method === method)
      && (r.url.endsWith('*') ? req.url.startsWith(r.url.slice(0, -1)) : req.url === r.url));
  }
}

type HeaderValue = string | string[] | undefined;
interface MockRequest { method: string; url: string; headers: Record<string, HeaderValue> }

const text = (v: HeaderValue) => (Array.isArray(v) ? v[0] : v);
const preflightMethod = (req: MockRequest) =>
  req.method === 'OPTIONS' ? text(req.headers['access-control-request-method']) : undefined;

export async function mockResponse(rule: MockRule, req: MockRequest) {
  const headers: Record<string, string> = { 'cache-control': 'no-store' };

  const origin = text(req.headers.origin);
  if (origin) {
    headers['access-control-allow-origin'] = origin;
    headers['access-control-allow-credentials'] = 'true';
  }
  const method = preflightMethod(req);
  if (method) {
    headers['access-control-allow-methods'] = method;
    headers['access-control-allow-headers'] = text(req.headers['access-control-request-headers']) ?? '';
    return { statusCode: 204, headers };
  }

  if (rule.delay) await sleep(rule.delay);
  if ([204, 205, 304].includes(rule.status)) return { statusCode: rule.status, headers };

  let type = 'application/json';
  try { JSON.parse(rule.body); }
  catch { type = /^\s*<(!doctype|html)/i.test(rule.body) ? 'text/html; charset=utf-8' : 'text/plain; charset=utf-8'; }
  return { statusCode: rule.status, headers: { ...headers, 'content-type': type }, body: rule.body };
}