# QR Beam

Run it over http(s) — not by double-clicking index.html. Camera access and
service worker/PWA install both require a real origin (`http://localhost` or
`https://`), they're blocked entirely on `file://`. That's almost certainly
why it looked broken.

## Test locally
```
cd qrtransfer
npx serve .
```
then open the printed `http://localhost:...` URL on your phone (same wifi)
or use `http://localhost:PORT` on desktop.

## Deploy (recommended — needed for camera + install on a real phone over
cellular, and for Android's "Share to QR Beam" target)
Push the `qrtransfer/` folder to Vercel as a static project (no build step,
no framework). Once it's live on `https://...`, "Add to Home Screen" /
"Install" will work properly, and the camera will ask for permission
normally on the scan page.

## Files
- `index.html` / `share.html` / `scan.html` — the three screens
- `sender.js` / `receiver.js` — the actual transfer logic
- `protocol.js` — chunking, hashing, frame format (edit `DEFAULT_CHUNK_SIZE`
  in here to trade QR density vs. speed)
- `vendor/` — jsQR (scanning) and qrcode-generator (drawing), vendored, no
  CDN/network dependency at runtime
- `sw.js` / `manifest.json` — installability + offline shell + Android share
  target
