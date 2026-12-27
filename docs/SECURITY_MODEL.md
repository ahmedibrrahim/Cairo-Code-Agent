# Security model

How to report a problem is in `SECURITY.md`. This page explains what the code protects and why.

**The risk:** a program that compiles code and talks to USB is listening on the learner's computer. Any website they open can try to reach it.

| Threat | Protection |
| --- | --- |
| Other computers on the network | Listens on 127.0.0.1 only |
| Other websites | `Origin` must be in `ALLOWED_ORIGINS`, or the agent's own page |
| Hidden background requests with no `Origin` | `Sec-Fetch-Site` must be same-origin or none for API routes |
| A domain name pointed at 127.0.0.1 (DNS rebinding) | `Host` must be 127.0.0.1, localhost or [::1] with the right port |
| Sockets from other sites | The same checks in Socket.IO's `allowRequest` |
| A program that reads files through the compiler | `safety.js` refuses full paths, `..`, macro includes and `.incbin` |
| Writing to any device | Port names must match a pattern **and** be in the agent's own scan |
| Command injection | No shell, arguments as a list, boards from a fixed list |
| Overload | Size and time limits, one job at a time |
| Leaking details | Short error answers, sketch paths shortened |
| The offline page and windows | Sandboxed, a CSP for each page, small preloads, navigation limited in `main.js` |

Programs on the same computer that send no browser headers are allowed on purpose: they could already run anything.

## When you change something

- **A new website address:** add the exact origin to `ALLOWED_ORIGINS`. Never use a pattern or `*`.
- **A new route:** keep it under `/api/`, because `isApiPath` protects that prefix. Check every field's type, size and allowed values.
- **A new window:** copy an existing one's settings and give its preload only the calls it needs.
- `npm test` must pass, with a new check for the new rule.

## Accepted for now

- The apps are not signed, so macOS and Windows show a warning at first start.
- `http://127.0.0.1:5500` and `http://localhost:5500` (Live Server) are allowed in released builds too. Anything a learner serves on port 5500 can use the agent.
