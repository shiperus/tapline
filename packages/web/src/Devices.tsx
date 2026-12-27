import { useEffect, useState } from 'react';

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
  useEffect(() => { load() }, [])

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
      <h2>Android</h2>
      {devices.length === 0 && <p className="muted">No devices found. Start an emulator, or connect a phone with USB debugging on.</p>}
      {devices.map((d) => (
        <div className="device" key={d.serial}>
          <span>{d.name} <span className="muted">{d.serial}</span></span>
          {d.state !== 'device' ? <span className="muted">{d.state}</span> : (
            <>
              <span className={d.on ? 'live' : 'muted'}>{d.on ? 'Intercepting' : 'Idle'}</span>
              <button className="action" disabled={busy} onClick={() => act(d.serial, 'cert')}>Send certificate</button>
              <button className="action" disabled={busy} onClick={() => act(d.serial, d.on ? 'stop' : 'start')}>
                {d.on ? 'Stop' : 'Intercept'}
              </button>
            </>
          )}
        </div>
      ))}
      <button className="action" disabled={busy} onClick={load}>Refresh</button>
      {msg && <p>{msg}</p>}
    </section>
  );
}

function Browser() {
  const [url, setUrl] = useState(localStorage.getItem('launchUrl') ?? '')
  const [msg, setMsg] = useState('')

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

  return (
    <section>
        <h2>Browser</h2>
        <p>Open your site in a separate Chrome window connected to Tapline. Calls to localhost are captured too.</p>
        <form className="launch" onSubmit={(ev) => { ev.preventDefault(); launch() }}>
            <input type="url" aria-label="Website address (optional)" placeholder="Your site, e.g. http://localhost:3000" value={url} onChange={(ev) => setUrl(ev.target.value)} />
            <button type="submit" className="action">Launch Chrome</button>
        </form>
        {msg && <p role="status">{msg}</p>}
    </section>
  );
}

export default function Devices({ port, addresses }: { port?: number; addresses: string[] }) {
  return (
    <main className="devices">
        <h1>Connect</h1>
        <AdbDevices />
        <Browser />
        <section>
            <h2>1. Set the proxy manually</h2>
            <p>In the device's Wi-Fi settings, set a manual proxy. It must be on the same network as Tapline.</p>
            <p>Host: {addresses.length ? addresses.map((a) => <code key={a}>{a}</code>) : 'not found'}</p>
            <p>Port: <code>{port ?? 'unknown'}</code></p>
            <p className="muted">Several hosts? Use the one on your Wi-Fi network. For an Android emulator on this computer, use <code>10.0.2.2</code>.</p>
        </section>

        <section>
            <h2>2. Install the certificate</h2>
            <p>Download it on the device, then install it as a CA certificate in the security settings.</p>
            <a className="action" href="/ca.crt">Download certificate</a>
        </section>

        <section>
            <h2>3. Android apps: trust it in your debug build</h2>
            <p>Most Android apps ignore certificates you install yourself. In your own app, save this as <code>res/xml/network_security_config.xml</code>:</p>
            <pre>{CONFIG}</pre>
            <p>Then add this to <code>&lt;application&gt;</code> in the manifest:</p>
            <pre>android:networkSecurityConfig="@xml/network_security_config"</pre>
        </section>
    </main>
  );
}