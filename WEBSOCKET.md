# P2K2 WebSocket Implementation Documentation

## Overview

This document explains how the P2K2 application interacts with the P2000 WebSocket service provided by livep2000.nl. The WebSocket delivers real-time emergency service notifications from the Netherlands.

The old endpoint and handshake (`wss://www.livep2000.nl/LSM/websocket`, `TYP: "ANN"`, COO/UID session cookies) have been retired. The server now answers that endpoint with a `COM: 17` redirect notice instead of timeline data. The livep2000.nl monitor now uses a JWT-authenticated WebSocket on a different host.

## Connection Details

- **WebSocket URL**: `wss://winnies.livep2000.nl/LSWT/websocket`
- **Token endpoint**: `POST https://www.livep2000.nl/monitor-sessie/token`
- **Protocol**: WebSocket (RFC 6455), JSON messages
- **Proxy**: `POST /api/ws-token` (`server/api/ws-token.post.ts`)

## Connection Flow

1. **Token request**: Client calls `POST /api/ws-token`; the Nuxt server route requests a guest JWT from `https://www.livep2000.nl/monitor-sessie/token` with `Origin: https://www.livep2000.nl` and body `{}`. Response is `{ "token": "<jwt>" }`.
   - The upstream endpoint returns `403` unless the `Origin` header is `https://www.livep2000.nl` (a `Referer` alone is not enough). Browsers cannot set that header for a cross-origin request, so the token must be fetched server-side.
   - Guest JWTs are short-lived (about 10 minutes). A fresh token is fetched on every connect/reconnect.
2. **WebSocket connection**: Client opens `wss://winnies.livep2000.nl/LSWT/websocket`.
3. **Authentication**: On `open`, client sends `{ "COM": 6, "TYP": "JWT", "JWT": "<token>" }`.
4. **Auth response**: Server answers with `COM: 7` including `CST`, `USN` and `RAD`. `CST` is `15` for a guest or `10` for a member; any other value means the JWT was rejected.
5. **Data request**: After auth, client sends `{ "COM": 12, "RAD": { ...full 10-word RAD... }, "SPI": 0 }`.
6. **Data streaming**: Server sends a bare JSON array of message objects (newest first); updates may also arrive as `{ "COM": 13, "data": [...] }`.
7. **Keep-alive**: Server sends `{ "COM": 29 }`. Client sends `{ "COM": 38 }` after 5 minutes of inactivity; server replies `{ "COM": 39 }`.

### Message Sequence

```
Client -> HTTP:  POST /api/ws-token  (proxied to livep2000 token endpoint)
Client -> Server: WebSocket connection to winnies.livep2000.nl/LSWT/websocket
Client -> Server: { "COM": 6, "TYP": "JWT", "JWT": "<token>" }
Server -> Client: { "RAD": [...], "CST": 15, "USN": "gast", "COM": 7 }
Client -> Server: { "COM": 12, "RAD": { "0": "...", ..., "9": "..." }, "SPI": 0 }
Server -> Client: [ message, message, ... ]   (bare array, newest first)
Server -> Client: { "COM": 29 }                (keep-alive)
Server -> Client: { "COM": 13, "data": [...] } (batched timeline update)
Server -> Client: "X"                          (no results for selection)
```

There is **no COO/UID session state** anymore. Authentication is entirely the JWT supplied in the handshake.

## Client to Server Messages

### Authentication

```json
{
  "COM": 6,
  "TYP": "JWT",
  "JWT": "<guest jwt from /api/ws-token>"
}
```

### Data Request

```json
{
  "COM": 12,
  "RAD": {
    "0": "1gp7nj3",
    "1": "1ug4yd3",
    "2": "ydb931",
    "3": "1pv5ur3",
    "4": "3",
    "5": "13vwye8",
    "6": "0",
    "7": "0",
    "8": "0",
    "9": "0"
  },
  "SPI": 0
}
```

- `COM`: `12` (DATq, request messages / send changed selection)
- `RAD`: Full region filter map (all 10 keys required; partial maps are expanded by `combineRADs`)
- `SPI`: `0` requests the current list from the newest message; omit it to only send changed settings

### Ping

```json
{ "COM": 38 }
```

## Server to Client Messages

### Authentication Response (COM: 7)

```json
{
  "RAD": ["1gp7nj3", "1ug4yd3", "ydb931", "1pv5ur3", "3", "13vwye8", "0", "0", "0", "0"],
  "CST": 15,
  "USN": "gast",
  "COM": 7
}
```

- `CST`: Connection state — `15` = guest, `10` = logged-in member
- `USN`: Username (`gast` for guests)
- `RAD`: Server's default/current settings encoded as 10 base-36 words

### Timeline Data

A bare JSON array (or `{ "COM": 13, "data": [...] }`), newest first:

```json
[
  {
    "SPI": 2612311056360302,
    "DII": 3,
    "LAT": 53.3924778,
    "LON": 6.002573,
    "REI": 2,
    "TXT": "Ongeval/Wegvervoer/Letsel prio 1 <span class=c>WIERUM</span> <span class=s>KOATERHUSTERWEI</span>",
    "capcodes": [
      { "CPI": 330112, "CTT": "Politie Friesland ( Persinformatie )" }
    ]
  }
]
```

Important details:

- `SPI` is a 16-digit number/string: `DDMMYYHHmmss` + `DII` + `RII`
- `LAT` and `LON` may be `null` (no coordinates) or numbers
- `REI` is the safety region number (same value as the last two SPI digits)
- `TXT` contains HTML (`<span class=c>` city, `<span class=s>` street, `<b>`/`<i>` tokens); `utils/parseDataToItems.ts` strips all tags for the displayed title
- `capcodes` is an array of `{ CPI: number, CTT: string }` objects; HTML tags in `CTT` are stripped for the displayed description

### Other Messages

| Message | Meaning |
|---------|---------|
| `"X"` | No messages for the current selection |
| `{ "COM": 13, "data": [...] }` | Timeline messages (DATr) |
| `{ "COM": 25 }` | Server is restarting (GRAc) |
| `{ "COM": 29 }` | Keep-alive |
| `{ "COM": 39 }` | Ping response |
| `{ "COM": 40 }` | No messages for the selection (EMPc) |
| `{ "COM": 17, ... }` | Redirect/notice from the retired `/LSM` endpoint; indicates a wrong endpoint |

## SPI Field

`SPI` encodes the timestamp and dispatch info:

- Positions 1-2: Day (DD)
- Positions 3-4: Month (MM)
- Positions 5-6: Year (YY)
- Positions 7-8: Hour (HH)
- Positions 9-10: Minute (MM)
- Positions 11-12: Second (SS)
- Positions 13-14: DII (Dispatch Info Identifier)
- Positions 15-16: RII (Region Info Identifier)

Parsed via `utils/parseSpi.ts`.

## DII (Dispatch Info Identifier)

Determines the service type/icon via `utils/getDiiIcon.ts`:

| DII | Service |
|-----|---------|
| 0 | General |
| 1 | Brandweer (fire) |
| 2 | Ambulance |
| 3 | Politie |
| 4 | KNRM |
| 5 | GHOR |
| 6 | Reddingsbrigade |
| 9 | Traumaheli |

## Priority Codes

Extracted from `TXT` in `utils/parseDataToItems.ts` (`getPriority()`):

| Code | Priority |
|------|----------|
| `A0`, `A1`, `P 1` / `Prio 1` | `p1` (red) |
| `A2`, `P 2` / `Prio 2` | `p2` (amber) |
| `B`, `B1`/`B2`, `P 3` / `Prio 3` | `p3` (slate) |

## RAD and BIN Encoding System

`RAD` is 320 bits (10 x 32-bit words) encoded as base-36 strings, indexed `0` through `9`. Bit layout is unchanged from the old protocol:

| Bit Range | Purpose |
|-----------|---------|
| 0-129 | Region enablement (26 regions x 5 bits) |
| 130-134 | Button states |
| 135 | City/place selector enable |
| 144-159 | Display/list settings |
| 160-163 | Selected menu |
| 164-169 | Pre-selected region |
| 172-174 | Display options |
| 180-191 | Sound/volume settings |

Each region uses 5 bits starting at `regionIndex * 5`:

- bit + 0: region enabled
- bits + 1..4: services (1 = Brandweer, 2 = Ambulance, 3 = Politie, 4 = KNRM)

Region 0 is "Alle regios" (bits 0-4). Regions 1-25 are the safety regions in `config.ts`, matching `livep2000.nl/monitor/javascript/regions.js`.

`utils/radixUtils.ts` converts base-36 words to bits, ORs multiple region maps together, and always returns a full 10-word RAD. Partial region maps in `config.ts` (2-3 keys) are expanded this way before sending.

## Region Data Configuration

Each region in `config.ts` is a partial RAD map; "Alle regios" has the full 10-word map. `combineRADs` expands and combines selections:

```typescript
// All regions (full 10-key RAD)
const ALL_REGIONS = {
  0: '1gp7nj3',
  1: '1ug4yd3',
  2: 'ydb931',
  3: '1pv5ur3',
  4: '3',
  5: '13vwye8',
  6: '0',
  7: '0',
  8: '0',
  9: '0'
}

// Groningen (partial RAD - 2 keys)
const GRONINGEN = {
  0: '1gp7njy',
  5: 'qug174'
}
```

## Implementation Summary

### Key Files

| File | Purpose |
|------|---------|
| `composables/useSocket.ts` | Connection, token fetch, JWT handshake, reconnects, region requests, ping |
| `server/api/ws-token.post.ts` | Server-side proxy for the livep2000 token endpoint |
| `composables/useWebStorage.ts` | LocalStorage persistence |
| `components/RegionsMenu.vue` | Region selection dropdown (v-model) |
| `pages/index.vue` | Main page, connects socket, loads/saves settings |
| `config.ts` | WebSocket URL/token endpoint constants and REGIONS array |
| `utils/radixUtils.ts` | RAD binary conversion and combining |
| `utils/parseDataToItems.ts` | Raw WebSocket data -> TimelineAlert objects |
| `utils/parseSpi.ts` | SPI timestamp parsing |
| `utils/openMap.ts` | Map URL generation from coordinates |

### Data Flow

1. **Page load**: `index.vue` loads saved regions from localStorage via `userSettings`
2. **Mount**: calls `connect()`, which fetches a JWT via `/api/ws-token`
3. **Socket open**: client sends `{ COM: 6, TYP: "JWT", JWT }`
4. **Auth (COM: 7)**: client flushes the queued region request `{ COM: 12, RAD, SPI: 0 }`
5. **Messages**: bare arrays / `COM: 13` data are added to the top of the list
6. **Region change**: list is cleared and a new `{ COM: 12, RAD, SPI: 0 }` request is sent
7. **Reconnect**: on close, fetch a fresh token and retry (max 3 attempts, 1 second delay)

### Region Selection Rules

- "Alle regios" is **exclusive** - selecting it clears individual regions
- Unchecking "Alle regios" defaults to first individual region
- Empty selection defaults to "Alle regios"

## Safety Considerations

1. Single WebSocket connection only
2. Limit reconnection attempts (max 3)
3. 1 second delay between reconnection attempts
4. Wait for auth before requesting data
5. Token endpoint is called server-side via `/api/ws-token`

## Error Handling

- Token fetch or connection errors trigger reconnection attempts
- JSON parsing errors are caught and logged; the `"X"` no-result marker is ignored
- Auth rejection (unexpected `CST`) closes the socket and triggers reconnect
- All errors exposed via `error` ref for UI feedback
