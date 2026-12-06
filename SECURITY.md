# Security

## Reporting
Please report vulnerabilities privately via GitHub Security Advisories on this repository rather than a public issue.

## Design notes
- The renderer is treated as untrusted. Every file path sent over IPC must sit inside an instance folder the user opened
  (native dialog or successful detection); writes/deletes are further limited to config-like extensions (`src/main/security.ts`).
- External editors are launched without a shell; `shell.openExternal` only accepts `http(s)` links.
- Production builds ship a strict Content-Security-Policy (no inline scripts); the window is sandboxed and cannot navigate or open new windows.
- **MCED-Remote agent** binds to `127.0.0.1` by default over plain HTTP. If you set `bind_address=0.0.0.0`, restrict it with a
  firewall/VPN or tunnel it (e.g. `ssh -L 25580:127.0.0.1:25580 server`). Failed API-key attempts are rate limited, uploads are capped at 2 MB,
  and symlinks cannot escape the configured root. Treat `mced-remote.properties` (contains the API key) as a secret.
- The MCP server listens on loopback only and requires a per-launch bearer token.

## Known gaps
- Server root files: only `server.properties`, `bukkit.yml`, `spigot.yml`, `paper.yml` and JVM-args files are surfaced (under "Server Files"); `ops.json` and friends are not.
- Electron 45 is current; after each major upgrade run `scripts/smoke-electron.js` and `scripts/ui-check.js`.
- Auto-update signature verification is off until release builds are code-signed (no `publisherName` is configured, so the updater has nothing to verify against).
- `dompurify` (via `monaco-editor`) has an open advisory with no non-breaking fix.

## Verifying
`xvfb-run -a node scripts/smoke-electron.js` (with `npx vite` running and `npm run build:main` done) launches the real app and checks the IPC guards end to end.

## Code signing & update verification

Release builds are currently **not code-signed**, so `package.json` sets no Windows `publisherName` (electron-builder
26 removed the `verifyUpdateCodeSignature` switch; the updater only verifies a signature when a publisher name is present). Auto-update integrity relies on the SHA-512 hashes in `latest.yml` served over HTTPS,
which protects against corruption but not against a compromised release channel.

To enable signature verification once a certificate is available:

1. Provide a Windows code-signing certificate to electron-builder (`CSC_LINK`, `CSC_KEY_PASSWORD`, or an
   Azure Trusted Signing / EV token setup) and a macOS Developer ID + notarization credentials.
2. Set `build.win.signtoolOptions.publisherName` to `["<certificate subject name>"]` (it must match exactly).
3. Ship a signed release **before** publishing an update that enables verification — unsigned older installs cannot verify a signed update chain.
