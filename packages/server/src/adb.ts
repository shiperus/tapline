import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const adb = async (...args: string[]) => (await run('adb', args, { timeout: 10_000 })).stdout.trim();

export async function listDevices(port: number) {
  const lines = (await adb('devices', '-l')).split('\n').map((l) => l.trim())
    .filter((l) => /^\S+\s+(device|offline|unauthorized)\b/.test(l));
  return Promise.all(lines.map(async (line) => {
    const [serial, state] = line.split(/\s+/);
    const avd = serial.startsWith('emulator-') && state === 'device'
      ? (await adb('-s', serial, 'emu', 'avd', 'name').catch(() => '')).split(/[\r\n]/)[0]
      : '';
    const name = (avd || line.match(/model:(\S+)/)?.[1] || serial).replaceAll('_', ' ');
    const proxy = state === 'device'
      ? await adb('-s', serial, 'shell', 'settings', 'get', 'global', 'http_proxy').catch(() => '')
      : '';
    return { serial, state, name, on: proxy === `127.0.0.1:${port}` };
  }));
}

export async function startIntercept(serial: string, port: number, relayPort: number) {
  await adb('-s', serial, 'reverse', `tcp:${port}`, `tcp:${relayPort}`);
  await adb('-s', serial, 'shell', 'settings', 'put', 'global', 'http_proxy', `127.0.0.1:${port}`);
}

export async function stopIntercept(serial: string, port: number) {
  await adb('-s', serial, 'shell', 'settings', 'put', 'global', 'http_proxy', ':0');
  await adb('-s', serial, 'reverse', '--remove', `tcp:${port}`).catch(() => {});
}

export async function sendCert(serial: string, file: string) {
  await adb('-s', serial, 'push', file, '/sdcard/Download/tapline-ca.crt');
  await adb('-s', serial, 'shell', 'am', 'start', '-a', 'android.settings.SECURITY_SETTINGS');
}

export async function openUrl(serial: string, url: string) {
  await adb('-s', serial, 'shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', url);
}