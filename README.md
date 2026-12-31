[![ci](https://github.com/Ex-iT/P2K2/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Ex-iT/P2K2/actions/workflows/ci.yml) [![Vercel](https://vercelbadge.vercel.app/api/ex-it/p2k2)](https://p2k2.ex-it.nl/)

# P2000 v2

This is a improved and user-friendly version of the [P2000](<https://nl.wikipedia.org/wiki/P2000_(netwerk)>) notifications.
Based on the data from livep2000.nl.

## Development

To install all dependencies run:

```bash
pnpm install
```

To start the development server run:

```bash
pnpm dev
```

To run the unit tests (or watch mode):

```bash
pnpm run test:unit
pnpm run test:unit:watch
```

## Live data connection

Live alerts are delivered over the livep2000.nl WebSocket:

- **WebSocket**: `wss://winnies.livep2000.nl/LSWT/websocket`
- **Authentication**: guest JWT obtained from `https://www.livep2000.nl/monitor-sessie/token` and sent with `{ COM: 6, TYP: "JWT", JWT: token }`
- **Data request**: `{ COM: 12, RAD: <full 10-word RAD>, SPI: 0 }` (region filter)

The token endpoint only accepts requests from `https://www.livep2000.nl` itself, so browsers cannot fetch tokens directly. The app proxies token requests through the Nuxt server route `POST /api/ws-token` (`server/api/ws-token.post.ts`). This requires the Nuxt server (SSR or a Node/Vercel serverless runtime), not a purely static deployment.

See [WEBSOCKET.md](./WEBSOCKET.md) for the full protocol documentation.

## Default icon set

- [Material Design Icons](https://icon-sets.iconify.design/mdi/)

## Source

- [Data livep2000.nl](https://www.livep2000.nl/)
