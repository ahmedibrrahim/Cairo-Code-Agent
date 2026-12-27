# API

The contract with the playground. Base address: `http://127.0.0.1:<port>`, the first free port from 47320 to 47329. Several versions of the page and the agent meet in the wild, so add to this API and do not change it.

## Routes

### `GET /api/health`

Always answers, even during setup.

```json
{ "app": "cairo-code-agent", "name": "Cairo Code Agent", "version": "1.0.2", "port": 47320,
  "toolchain": { "state": "ready", "step": 5, "total": 5, "label": "Ready", "error": null },
  "features": ["build-stream", "port-watch"] }
```

`state` is `checking`, `missing`, `installing`, `ready` or `error`. The page trusts only `app: "cairo-code-agent"`, and uses `features` to know what this version can do.

### `GET /api/ports`

`[{ address, label, vid, pid, chip, boards: [{ name, fqbn }] }]`, USB serial ports only. 503 while the tools are not ready, 500 if the scan fails.
`GET /api/list-ports` (and the old `/list-ports`) returns only the addresses.

### `POST /api/build`

JSON body, for live progress:

| Field | |
| --- | --- |
| `code` | The whole sketch, at most 512 KB |
| `board` | One of `BOARDS` in `config.js` |
| `mode` | `"upload"`, anything else means verify |
| `port` | For an upload: a port the agent itself found |
| `verbose` | `true` shows the full command lines |

A refused request gets a plain-text answer: 400 (bad input, unknown board, unsafe program, unknown port), 409 (another job is running), 413 (body too big), 503 (tools not ready).

An accepted one answers 200 at once, then one JSON object per line. **200 does not mean success: read the last line.**

```
{"t":"progress","percent":42,"label":"..."}
{"t":"log","text":"cairo_sketch.ino:3:5: error: ..."}
{"t":"done","ok":false,"step":"compile","hint":"Your program has an error. ..."}
```

`step` is `compile`, `upload` or `agent` (a fault in the agent). `done` is always last.

### `POST /api/upload` (and the old `/upload`)

The same body, one answer at the end, for older pages. 200 with the output, or 500 with the output and the headers `X-Cairo-Step` and `X-Cairo-Hint`.

### Other

`GET /` serves the offline playground if the build has one. `/socket.io/socket.io.js` is the matching client.

Wrong host, website or cross-site background request: 403.

## Socket.IO events

| From the page | Data |
| --- | --- |
| `start-monitor` | `{ port, baud }`, baud from `SERIAL_BAUDS`, default 115200 |
| `stop-monitor` | |
| `watch-ports`, `unwatch-ports` | Start or stop hearing about boards |

| From the agent | Data |
| --- | --- |
| `serial-data` | Text. Agent messages start with `[monitor]` or `---` |
| `monitor-state` | `{ running, port, baud, waiting, reason }`, fields as they apply |
| `ports` | `{ ports: [...] }`, the same objects as `/api/ports` |

There is one serial monitor in total: starting it in a second tab takes it from the first. **Nothing can be sent to the board yet.** That would need a new event writing to the monitor's input, a size limit, a new entry in `features`, and a text box in the page.

## Adding to the API

1. Write it in `server.js` with the same checks as its neighbours, and test it in `test/security-test.js`.
2. Add a name to `features`.
3. Update this page and the platform's `docs/AGENT_INTEGRATION.md`.
