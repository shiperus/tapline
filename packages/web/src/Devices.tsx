const CONFIG = `<network-security-config>
  <debug-overrides>
    <trust-anchors>
      <certificates src="system" />
      <certificates src="user" />
    </trust-anchors>
  </debug-overrides>
</network-security-config>`;

export default function Devices({ port, addresses }: { port?: number; addresses: string[] }) {
  return (
    <main className="devices">
      <h1>Connect a device</h1>

      <section>
        <h2>1. Set the proxy</h2>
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