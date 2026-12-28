import { subscribe } from 'node:diagnostics_channel';
import net from 'node:net';

const address = (ip = '', port = 0) => `${ip.replace('::ffff:', '')}:${port}`;

// Connections this process opens itself, such as the proxy passing on a request.
const ownConnections = new Set<string>();
subscribe('net.client.socket', (message) => {
  const { socket } = message as { socket: net.Socket };
  socket.once('connect', () => {
    const key = address(socket.localAddress, socket.localPort);
    ownConnections.add(key);
    socket.once('close', () => ownConnections.delete(key));
  });
});

// True when a request reached the page through Tapline's own proxy, which hides who really sent it.
export const isProxied = (socket: net.Socket) => ownConnections.has(address(socket.remoteAddress, socket.remotePort));

// Only IP addresses and local names. A website could point its own domain at Tapline to read the traffic.
export function isLocalName(host = ''): boolean {
  const name = URL.parse(`http://${host}`)?.hostname.replace(/^\[|\]$/g, '') ?? '';
  return net.isIP(name) > 0 || (name !== '' && !name.includes('.')) || name.endsWith('.local');
}
