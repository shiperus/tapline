import { EventEmitter } from 'node:events';

export type Header = [string, string];

export interface Exchange {
  id: string;
  clientIp?: string;
  request: { method: string; url: string; headers: Header[]; bodySize: number; body?: string };
  response?: { status: number; statusText: string; headers: Header[]; bodySize: number; body?: string };
  timing: { start: number; durationMs?: number };
  state: 'pending' | 'complete' | 'aborted';
}

export class ExchangeStore extends EventEmitter {
  private items = new Map<string, Exchange>()

  constructor(private readonly max = 5000) { super() }

  addRequest(ex: Exchange) {
    const mapItems = this.items
    const max = this.max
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
    this.emit('event', { type, exchange: ex })  
  }

  get(id: string) { return this.items.get(id); }

  list(limit = 500): Exchange[] {
    return [...this.items.values()]
    .slice(-limit)
    .reverse()
    .map((ex) => ({
      ...ex,
      request: { ...ex.request, body: undefined },
      response: ex.response ? { ...ex.response, body: undefined } : undefined,
    }));
  }

  clear() {
    this.items.clear()
    this.emit('event', { type: 'cleared' })
  }

}

export function stripBodies(ex: Exchange): Exchange {
  return {
    ...ex,
    request: { ...ex.request, body: undefined },
    response: ex.response ? { ...ex.response, body: undefined } : undefined,
  };
}