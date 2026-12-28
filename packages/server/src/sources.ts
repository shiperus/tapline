import net from 'node:net';

const names = new Map<number, string>();
const relays = new Map<string, Promise<number>>();

export function relayFor(serial: string, name: string, proxyPort: number): Promise<number> {
  let relay = relays.get(serial);
  if (!relay) {
    relay = new Promise<number>((resolve, reject) => {
      const server = net.createServer((client) => {
        const up = net.connect(proxyPort, '127.0.0.1');
        let port: number | undefined;
        up.on('connect', () => {
          port = up.localPort;
          if (port) names.set(port, name);
          client.pipe(up);
          up.pipe(client);
        });
        client.on('error', () => up.destroy());
        up.on('error', () => client.destroy());
        client.on('close', () => up.destroy());
        up.on('close', () => { if (port) setTimeout(() => names.delete(port!), 1000); client.destroy(); });
      });
      server.on('error', reject);
      server.listen(0, '127.0.0.1', () => resolve((server.address() as net.AddressInfo).port));
    });
    relays.set(serial, relay);
  }
  return relay;
}

export function sourceOf(ip?: string, port?: number): string {
  return (port && names.get(port)) || ip?.replace('::ffff:', '') || 'unknown';
}