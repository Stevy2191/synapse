# Synapse for the Mac (test build)

An Electron app that runs a whole Synapse on the Mac, or opens your own Synapse server, and can record both
sides of a call without the screen-sharing window. Synapse's own "Online meeting on this computer" recorder works in it unchanged.

- Needs an Apple-chip Mac with macOS 14.2 or later (that's when Macs began allowing call-sound recording).
- `main.js` windows, menu bar, permissions · `lib.js` small helpers · `pages/` address screen and call test
- `local.js` + `desktop-server.mjs` "On this Mac only": the normal server from `backend/`, on 127.0.0.1:47613 only, data in
  `~/Library/Application Support/Synapse/Synapse/`. One person (first admin), signed in by the app. The app restarts it
  after a backup is restored. `better-sqlite3` is a newer major version than on the server (works in Electron unchanged).
- Passkeys: macOS offers them only to browsers and apps from paid developer accounts, so the app opens the normal
  browser (`/desktop-signin`), which returns a one-time code through `synapse://signin` (PKCE; routes/security.js).
  The server must have this version of Synapse too.
- `synapse-preload.cjs` replaces `prompt()`, which Electron doesn't have.
- Closing a window hides it, so a recording carries on. Quit from the menu bar.
- The server's address is in `config.json` in the app's data folder. Synapse gets no extra powers in the app.

## Build

    (cd ../frontend && npm ci && npm run build)
    npm install
    npm test
    SYNAPSE_SIGN_PEM=<key+certificate file> RCODESIGN=<path to rcodesign> npm run build:mac -- 0.0.2

Works on Linux too ([rcodesign](https://github.com/indygreg/apple-platform-rs) signs Mac apps anywhere).
`scripts/stage.mjs` collects the server, web app and [ffmpeg](https://github.com/eugeneware/ffmpeg-static) (GPL, a separate program).
**Always sign with the same certificate, and never commit it.** macOS remembers microphone and call-sound
access for "this app id + this certificate"; with another certificate it asks again.

Not done: menu bar record button, shortcut, silence warning while recording in Synapse, Intel Macs, Windows.
