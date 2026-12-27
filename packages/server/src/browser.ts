import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const PATHS = [
  ...[process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA]
    .filter((dir): dir is string => !!dir)
    .map((dir) => path.join(dir, 'Google/Chrome/Application/chrome.exe')),
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
];

export async function launchChrome(url: string, proxyPort: number, caFingerprint: string) {
  const chrome = PATHS.find((p) => existsSync(p));
  if (!chrome) throw new Error('Chrome not found');

  const child = spawn(chrome, [
    `--user-data-dir=${path.join(tmpdir(), 'tapline-chrome')}`,
    `--proxy-server=http://127.0.0.1:${proxyPort}`,
    '--proxy-bypass-list=<-loopback>',                               
    `--ignore-certificate-errors-spki-list=${caFingerprint}`,
    '--no-first-run',
    '--no-default-browser-check',
    url,
  ], { detached: true, stdio: 'ignore' });
  await once(child, 'spawn');
  child.unref();
}