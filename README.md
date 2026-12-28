<h1><img src="packages/web/public/favicon.svg" width="32" alt=""> Tapline</h1>

See, replay and fake the network traffic of the apps and websites you build. Tapline is a self-hosted HTTPS debugging proxy with a web interface: click **Intercept** on an Android emulator, and its requests appear live in your browser.

![Demo: intercept an emulator, find a failed checkout request, then fake a successful response](docs/demo.gif)

![Tapline showing captured requests, with one served by a mock rule](docs/traffic.png)

## Features

- **One-click Android capture.** Finds emulators and phones through adb, sets the proxy, and checks that the certificate works before it starts.
- **One-click Chrome capture.** Opens a separate Chrome window connected to Tapline. Your normal browser is not affected.
- **Live traffic.** HTTP, HTTPS and WebSocket messages, with search and filters.
- **Mock rules.** Return your own status, body and delay for any URL without contacting the real server.
- **Replay and Copy as cURL** for any captured request.
- **Clear failures.** Connections that reject the certificate are listed with the likely reason, instead of silently missing.
- **Runs on a Raspberry Pi.** Leave it on at home and reach emulators on another computer through an SSH tunnel.

| Connect a device | Fake a response |
|---|---|
| ![Connect page](docs/connect.png) | ![Mock rules page](docs/mock-rules.png) |

## How it works

```mermaid
flowchart LR
    A[Android emulator] -->|proxy| P
    C[Chrome window] -->|proxy| P
    P[Tapline proxy :8000] <--> S[Real servers]
    P --> M[(Traffic in memory)]
    M -->|WebSocket| U[Web interface :8080]
    U -->|Intercept and Stop, through adb| A
```

Tapline creates its own certificate authority the first time it runs. Devices that trust it let Tapline read their HTTPS traffic. Apps that do not trust it, or that use certificate pinning, cannot be read.

**Built with** TypeScript, Node.js, [Fastify](https://fastify.dev), [mockttp](https://github.com/httptoolkit/mockttp), React and Vite.

## Getting started

You need [Node.js](https://nodejs.org) 22.12 or newer, [pnpm](https://pnpm.io), and [adb](https://developer.android.com/tools/adb) for Android devices.

```bash
git clone https://github.com/shiperus/tapline.git
cd tapline
pnpm install
pnpm build
pnpm start
```

Open <http://localhost:8080> and click **Connect**.

- **Android:** click **Send certificate**, install it on the device, then click **Intercept**. Your own app also needs the debug setting shown on the Connect page.
- **Website:** enter its address and click **Launch Chrome**.

### Run it on a Raspberry Pi

Install adb on the Pi, then start Tapline with the Pi's own address and the address of the computer you will use:

```bash
TAPLINE_TUNNEL_HOST=192.168.1.50 TAPLINE_ALLOW=192.168.1.20 pnpm start
```

Open `http://192.168.1.50:8080`. The Connect page shows the SSH command that lets the Pi find the emulators on your computer. App traffic goes straight to the Pi, not through SSH.

### Settings

| Variable | Default | Purpose |
|---|---|---|
| `TAPLINE_UI_PORT` | `8080` | Port of the web interface |
| `TAPLINE_PROXY_PORT` | `8000` | Port of the proxy |
| `TAPLINE_HOST` | `0.0.0.0` | Address the web interface listens on |
| `TAPLINE_DATA_DIR` | `./data` | Certificate and mock rules, relative to `packages/server` |
| `TAPLINE_TUNNEL_HOST` | none | The server's own IP address. Turns on SSH tunnel mode |
| `TAPLINE_ALLOW` | none | Other IP addresses that may use the controls, separated by commas. `*` allows all |

## Security

**Use Tapline only on a network you trust, and never expose its ports to the internet.** There is no login yet, so anyone who can reach it can view the captured traffic, including any tokens in it.

What it does protect against:

- Only the computer running Tapline, and addresses in `TAPLINE_ALLOW`, can use the controls. Requests sent through Tapline's own proxy are refused, so the proxy cannot be used to get around this.
- Other websites cannot read the traffic, open the live feed or embed the page. Requests with an unknown host name are refused, which blocks DNS rebinding.
- Certificates of the real servers are still checked.

Keep `data/ca/ca.key` private. Anyone who has it could read the traffic of devices that trust your certificate. Only capture traffic from apps and devices you own or have permission to test.

## Development

```bash
pnpm -F @tapline/server dev
pnpm -F @tapline/web dev
```

Run each in its own terminal, then open the address that Vite prints.

## Roadmap

- Login
- Pairing real Android phones over Wi-Fi
- Pause capture, request timing and breakpoints

## License

[MIT](LICENSE)
