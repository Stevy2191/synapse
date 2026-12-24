# Synapse for the Mac (test build)

A small Electron app that opens your own Synapse server and can record both sides of a call without
the screen-sharing window. Synapse's own "Online meeting on this computer" recorder works in it unchanged.

- Needs an Apple-chip Mac with macOS 14.2 or later (that's when Macs began allowing call-sound recording).
- `main.js` windows, menu bar, permissions · `lib.js` small helpers · `pages/` address screen and call test
- Closing a window hides it, so a recording carries on. Quit from the menu bar.
- The server's address is in `config.json` in the app's data folder. Synapse gets no extra powers in the app.

## Build

    npm install
    npm test
    SYNAPSE_SIGN_PEM=<key+certificate file> RCODESIGN=<path to rcodesign> npm run build:mac -- 0.0.2

Works on Linux too ([rcodesign](https://github.com/indygreg/apple-platform-rs) signs Mac apps anywhere).
**Always sign with the same certificate, and never commit it.** macOS remembers microphone and call-sound
access for "this app id + this certificate"; with another certificate it asks again.

Not done: menu bar record button, shortcut, silence warning while recording in Synapse, Intel Macs, Windows.
