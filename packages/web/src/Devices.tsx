import { useEffect, useState } from 'react';
import { copyText } from './copy';

interface Device { serial: string; state: string; name: string; on: boolean }

const CONFIG = `<network-security-config>
  <debug-overrides>
    <trust-anchors>
      <certificates src="system" />
      <certificates src="user" />
    </trust-anchors>
  </debug-overrides>
</network-security-config>`;

const ERRORS: Record<string, string> = {
  cert_not_trusted: 'Not intercepting: the certificate is not installed. Click Send certificate, install it, then try again.',
  cert_check_timeout: 'Not intercepting: could not check the certificate. Unlock the device, open its browser once to finish setup, then try again.',
  forbidden: 'This computer is not allowed to do that. Add its IP address to the TAPLINE_ALLOW setting, then restart Tapline.',
}

const IS_WINDOWS = /Windows/.test(navigator.userAgent)
const REMOVE_SETUP = `powershell -c "Remove-Item HKCU:\\Software\\Classes\\tapline, (Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) Tapline) -Recurse"`

interface Tunnel { enabled: boolean; connected: boolean; command: string }

function TunnelBox({ tunnel }: { tunnel: Tunnel }) {
  const [label, setLabel] = useState('Copy')
  const copy = async () => {
    setLabel((await copyText(tunnel.command)) ? 'Copied' : 'Copy failed')
    setTimeout(() => setLabel('Copy'), 1500)
  }
  return (
    <div className="tunnel">
      <div role="status" className={tunnel.connected ? 'tunnel-status on' : 'tunnel-status'}>
        <b>{tunnel.connected ? 'adb tunnel connected' : 'Tunnel not running'}</b>
        <span className="muted">{tunnel.connected ? 'Emulators on your computer are listed below.' : 'Start it on your computer to see your emulators here.'}</span>
      </div>
      <p className="muted">With your emulator running, run this in a terminal on your computer:</p>
      <div className="tunnel-command">
        <code>{tunnel.command}</code>
        <button className="action" onClick={copy}>{label}</button>
      </div>
      <p className="muted">To finish, click Stop on each device first, then press Ctrl + C in the terminal. Devices you don't stop keep sending their traffic to Tapline.</p>
    </div>
  )
}

function AdbDevices() {
  const [devices, setDevices] = useState<Device[]>([])
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  const load = async () => {
    const r = await fetch('/api/v1/devices').catch(() => undefined)
    setDevices(r?.ok ? await r.json() : [])
    setMsg(r?.ok ? '' : 'Could not reach adb.')
  }
  const [tunnel, setTunnel] = useState<Tunnel>()
  const off = tunnel?.enabled && !tunnel.connected

  useEffect(() => {
    const check = async () => {
      const r = await fetch('/api/v1/tunnel').catch(() => undefined)
      if (r?.ok) setTunnel(await r.json())
    }
    check()
    const timer = setInterval(check, 3000)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => { load() }, [tunnel?.connected])

  const act = async (serial: string, action: 'start' | 'stop' | 'cert') => {
    setBusy(true)
    setMsg(action === 'start' ? 'Checking the certificate…' : '')
    const r = await fetch(`/api/v1/devices/${encodeURIComponent(serial)}/${action}`, {
      method: 'POST', headers: { 'x-tapline': '1' },
    }).catch(() => undefined)
    await load()
    if (!r?.ok) {
        const error = (await r?.json().catch(() => undefined))?.error
        setMsg(ERRORS[error] ?? 'That did not work. Check the server log.')
    }
    else if (action === 'cert') setMsg('On the device, search Settings for "CA certificate" and pick tapline-ca.crt from Downloads.')
    setBusy(false)
  }

  return (
    <section>
      <h2>
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#7EE787" strokeWidth="2" strokeLinecap="round"><rect x="6" y="2" width="12" height="20" rx="2" /><path d="M11 18h2" /></svg>
        Android
      </h2>
      {tunnel?.enabled && <TunnelBox tunnel={tunnel} />}
      {!off && devices.length === 0 && <p className="muted">No devices found. Start an emulator, or connect a phone with USB debugging on.</p>}
      {devices.map((d) => (
        <div className="device" key={d.serial}>
          <div className="device-name"><b>{d.name}</b><code>{d.serial}</code></div>
          {d.state !== 'device' ? <span className="muted">{d.state}</span> : (
            <>
              <span className={d.on ? 'live' : 'muted'}>{d.on ? 'Intercepting' : 'Idle'}</span>
              <button className="action" disabled={busy} onClick={() => act(d.serial, 'cert')}>Send certificate</button>
              <button className={d.on ? 'action' : 'action primary'} disabled={busy} onClick={() => act(d.serial, d.on ? 'stop' : 'start')}>
                {d.on ? 'Stop' : 'Intercept'}
              </button>
            </>
          )}
        </div>
      ))}
      <button className="action" disabled={busy} onClick={load}>Refresh</button>
      {!off && msg && <p>{msg}</p>}
      <p className="foot">Emulator not listed? In its Extended controls, open Settings › Proxy and enter it by hand. If Tapline runs on the same computer, use host <code>10.0.2.2</code>. Otherwise use the host under Other devices. The port is the same.</p>
    </section>
  );
}

function Browser() {
  const [url, setUrl] = useState(localStorage.getItem('launchUrl') ?? '')
  const [msg, setMsg] = useState('')
  const [chromeArgs, setChromeArgs] = useState('')

  useEffect(() => {
    fetch('/api/v1/tunnel')
      .then((r) => r.json())
      .then((t) => setChromeArgs(t.chromeArgs ?? ''))
      .catch(() => {})
  }, [])
  
  const launch = async () => {
    localStorage.setItem('launchUrl', url)
    const r = await fetch('/api/v1/browser', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-tapline': '1' },
      body: JSON.stringify({ url: url || 'https://chrome.tapline.check/' }),
    }).catch(() => undefined)
    if (r?.ok) setMsg('Chrome is open. Its traffic appears in the list.')
    else if (r?.status === 400) setMsg('Enter a full address, such as http://localhost:3000.')
    else if (r?.status === 403) setMsg('This only works on the computer Tapline runs on.')
    else setMsg('Could not open Chrome. Check the server log.')
  }

  if (chromeArgs) return <RemoteBrowser chromeArgs={chromeArgs} />    
  
  return (
    <section>
        <h2>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#8AB4FF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 9h18" /></svg>
          Browser
        </h2>
        <p>Open your site in a separate Chrome window connected to Tapline. Calls to localhost are captured too.</p>
        <form className="launch" onSubmit={(ev) => { ev.preventDefault(); launch() }}>
          <label>Website address (optional)
            <input type="url" placeholder="http://localhost:3000" value={url} onChange={(ev) => setUrl(ev.target.value)} />
          </label>
          <button type="submit" className="action">Launch Chrome</button>
        </form>
        {msg && <p role="status">{msg}</p>}
    </section>
  );
}

function CopyCommand({ command }: { command: string }) {
  const [label, setLabel] = useState('Copy')
  const copy = async () => {
    setLabel((await copyText(command)) ? 'Copied' : 'Copy failed')
    setTimeout(() => setLabel('Copy'), 1500)
  }
  return (
    <div className="tunnel-command">
      <code>{command}</code>
      <button type="button" className="action" onClick={copy}>{label}</button>
    </div>
  )
}

function chromeCommand(args: string, site: string) {
  if (IS_WINDOWS) return `powershell -c "start chrome ('--user-data-dir=' + [IO.Path]::GetTempPath() + 'tapline-remote ${args} ${site}')"`
  const chrome = /Mac/.test(navigator.userAgent) ? 'open -na "Google Chrome" --args' : 'google-chrome'
  return `${chrome} --user-data-dir=/tmp/tapline-remote ${args} '${site}'`
}

function RemoteBrowser({ chromeArgs }: { chromeArgs: string }) {
  const [url, setUrl] = useState(localStorage.getItem('launchUrl') ?? '')
  const site = (URL.canParse(url) ? new URL(url).href : 'https://chrome.tapline.check/')
    .replaceAll('$', '%24').replaceAll('`', '%60').replaceAll("'", '%27')
  const save = () => localStorage.setItem('launchUrl', url)

  return (
    <section>
      <h2>Browser</h2>
      <p>Open a site on this computer in a separate Chrome window connected to Tapline.</p>
      <div className="launch">
        <label>Website address (optional)
          <input type="url" placeholder="https://example.com" value={url} onChange={(ev) => setUrl(ev.target.value)} onBlur={save} />
        </label>
        {IS_WINDOWS && <a className="action primary" href={`tapline://open?url=${encodeURIComponent(site)}`} onClick={save}>Launch Chrome</a>}
      </div>
      {IS_WINDOWS ? (
        <>
          <p><b>First time on this computer?</b> Run this once in a terminal, so the button can open Chrome:</p>
          <CopyCommand command={`powershell -c "irm ${location.origin}/api/v1/chrome-setup | iex"`} />
          <details>
            <summary>Button not working?</summary>
            <p>Run this in a terminal instead:</p>
            <CopyCommand command={chromeCommand(chromeArgs, site)} />
          </details>
          <details>
            <summary>Remove this setup</summary>
            <p>Run this in a terminal to remove what the first-time setup added. The button will stop working on this computer.</p>
            <CopyCommand command={REMOVE_SETUP} />
          </details>
        </>
      ) : (
        <>
          <p>Run this in a terminal on this computer:</p>
          <CopyCommand command={chromeCommand(chromeArgs, site)} />
        </>
      )}
      <p className="foot">Requests to localhost are not captured this way. To capture them, open your site with this computer's network address, or run Tapline on this computer.</p>
    </section>
  )
}

export default function Devices({ port, addresses }: { port?: number; addresses: string[] }) {
  const uiPort = import.meta.env.DEV ? '8080' : location.port || '80'
  const host = addresses.length === 1 ? addresses[0] : 'HOST'

  return (
    <main className="devices">
      <h1>Connect</h1>
      <p className="muted">Capture a website or an app while you build it. Its traffic shows up live in this browser tab.</p>

      <div className="devices-cols">
        <div className="devices-main">
          <AdbDevices />
          <Browser />
          <section>
            <h2>Your own debug build</h2>
            <p>Most Android apps ignore certificates you install yourself. In your own app, save this as <code>res/xml/network_security_config.xml</code>:</p>
            <pre>{CONFIG}</pre>
            <p>Then add this to <code>&lt;application&gt;</code> in the manifest:</p>
            <pre>android:networkSecurityConfig="@xml/network_security_config"</pre>
          </section>
        </div>

        <aside className="devices-side">
          <section>
            <h2>Tapline CA certificate</h2>
            <p>Lets Tapline read HTTPS traffic. For Android devices in the list, use Send certificate instead.</p>
            <div className="buttons">
              <a className="action" href="/ca.pem">Download .pem</a>
              <a className="action" href="/ca.crt">Download .crt</a>
            </div>
            <p className="foot">The private key stays on the computer Tapline runs on. Anyone holding it could intercept every device that trusts this certificate.</p>
          </section>

          <section>
            <h2>Other devices</h2>
            <p>For an iPhone, a phone without USB debugging, or another laptop on the same network. Set this as a manual proxy in its Wi-Fi settings:</p>
            <div className="kv"><span>Host</span><span>{addresses.length ? addresses.map((a) => <code key={a}>{a}</code>) : 'not found'}</span></div>
            <div className="kv"><span>Port</span><code>{port ?? 'unknown'}</code></div>
            {addresses.length > 1 && <p className="muted">Several hosts? Use the one on your Wi-Fi network.</p>}
            <p>Then open this on the device, and install and trust the certificate:</p>
            <p><code>http://{host}:{uiPort}/ca.crt</code></p>
          </section>
        </aside>
      </div>
    </main>
  );
}