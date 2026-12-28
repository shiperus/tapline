import net from 'node:net';
import { userInfo } from 'node:os';

export const TUNNEL_HOST = process.env.TAPLINE_TUNNEL_HOST;
export const TUNNEL_PORT = 5038;

export function tunnelUp(): Promise<boolean> {
  return new Promise((resolve) => {
    const s = net.connect(TUNNEL_PORT, '127.0.0.1', () => s.write('000chost:version'));
    const done = (ok: boolean) => { s.destroy(); resolve(ok); };
    s.setTimeout(2000, () => done(false));
    s.on('data', (d) => done(d.toString().startsWith('OKAY')));
    s.on('error', () => done(false));
    s.on('close', () => done(false));
  });
}

export const tunnelCommand = (uiPort: number) =>
  `ssh -N -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -R ${TUNNEL_PORT}:127.0.0.1:5037 -L 8081:127.0.0.1:${uiPort} ${userInfo().username}@${TUNNEL_HOST}`;