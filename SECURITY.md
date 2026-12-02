# Security policy

Cairo Code Agent runs on learners' computers and talks to their USB devices, so
we take security reports seriously.

## Reporting a problem

Please **do not open a public issue** for a security problem. Instead, either:

- use GitHub's private reporting: **Security** tab → **Report a vulnerability**, or
- email **ahmed.ibrahim@makesomestuff.org** with the subject "Cairo Code Agent security".

Tell us what you found, how to reproduce it, and which version you used
(tray / menu bar icon → the first line shows the version). We'll reply as soon as
we can and credit you in the release notes if you'd like.

## Supported versions

Only the newest release gets security fixes. The app tells you when a new
version is available.

## How the agent protects you

- It listens only on your own computer (127.0.0.1) and checks the `Host` header.
- Only the Cairo Coding Playground's own web addresses and the app's offline
  playground may use it; other websites are refused, including background requests.
- Programs that try to read files on your computer are refused.
- Uploads and the serial monitor only use serial ports the agent has found.
- Commands never run through a shell, and only one job runs at a time.
- The app's pages run sandboxed with no Node.js access, and Electron's risky
  switches (run as Node, `NODE_OPTIONS`, debugging flags) are turned off.

See [`src/server.js`](src/server.js), [`src/safety.js`](src/safety.js) and
[`test/security-test.js`](test/security-test.js) for the details.
