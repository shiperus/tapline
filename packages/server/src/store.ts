import { EventEmitter } from 'node:events';

export type Header = [string, string];

export interface WsMessage { dir: 'up' | 'down'; time: number; size: number; text?: string }

export interface Exchange {
  id: string;
  n?: number;
  clientIp?: string;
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

const MAX_BODIES = 50_000_000

export class ExchangeStore extends EventEmitter {
  private items = new Map<string, Exchange>()
  private count = 0

  constructor(private readonly max = 5000) { super() }

  addRequest(ex: Exchange) {
    const mapItems = this.items
    const max = this.max
    ex.n = ++this.count
    mapItems.set(ex.id, ex)
    if (mapItems.size > max){
        const oldestId = this.items.keys().next().value
        if (oldestId) this.items.delete(oldestId)
    }
    this.emit('event', {type: 'exchange.request', exchange: ex})
  }

  update(id: string, patch: (ex: Exchange) => void, type: 'exchange.response' | 'exchange.abort') {
    const ex = this.items.get(id)
    if (!ex) return
    patch(ex)
    this.trimBodies()
    this.emit('event', { type, exchange: ex })
  }

  private trimBodies() {
    let total = 0
    for (const { request, response } of [...this.items.values()].reverse()) {
      total += (request.body?.length ?? 0) + (response?.body?.length ?? 0)
      if (total > MAX_BODIES && response?.body) {
        response.body = undefined
        response.bodyDropped = true
      }
    }
  }

  addMessage(id: string, msg: WsMessage) {
    const ex = this.items.get(id)
    if (!ex) return
    const messages = (ex.messages ??= [])
    messages.push(msg)
    if (messages.length > 500) messages.shift()
    ex.messageCount = (ex.messageCount ?? 0) + 1
    this.emit('event', { type: 'exchange.message', exchange: ex })
  }

  get(id: string) { return this.items.get(id); }

  list(limit = 500): Exchange[] {
    return [...this.items.values()].slice(-limit).reverse().map(stripBodies)
  }

  clear() {
    this.items.clear()
    this.count = 0
    this.emit('event', { type: 'cleared' })
  }

}

export function stripBodies(ex: Exchange): Exchange {
  return {
    ...ex,
    messages: undefined,
    request: { ...ex.request, body: undefined },
    response: ex.response ? { ...ex.response, body: undefined } : undefined,
  };
}