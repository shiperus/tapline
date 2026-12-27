import { EventEmitter } from 'node:events';
export class ExchangeStore extends EventEmitter {
    max;
    items = new Map();
    constructor(max = 5000) {
        super();
        this.max = max;
    }
    addRequest(ex) {
        const mapItems = this.items;
        const max = this.max;
        mapItems.set(ex.id, ex);
        if (mapItems.size > max) {
            const oldestId = this.items.keys().next().value;
            if (oldestId)
                this.items.delete(oldestId);
        }
        this.emit('event', { type: 'exchange.request', exchange: ex });
    }
    update(id, patch, type) {
        const ex = this.items.get(id);
        if (!ex)
            return;
        patch(ex);
        this.emit('event', { type, exchange: ex });
    }
    get(id) { return this.items.get(id); }
    list(limit = 500) {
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
        this.items.clear();
        this.emit('event', { type: 'cleared' });
    }
}
export function stripBodies(ex) {
    return {
        ...ex,
        request: { ...ex.request, body: undefined },
        response: ex.response ? { ...ex.response, body: undefined } : undefined,
    };
}
