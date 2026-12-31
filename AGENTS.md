# Coding Guidelines for AI Agents

Welcome! As an AI agent working on the P2K2 project, you are expected to maintain the highest standards of code quality. Please follow these instructions carefully.

## Technology Stack

This project uses the following technologies (from package.json):

### Core Framework

- **Nuxt**: v4.7.1 (Vue 3 SSR/SSG framework)
- **Vue**: v3.5.48
- **Vue Router**: v5.7.7 (explicitly required for Nuxt 4 compatibility)

### UI & Styling

- **@nuxt/ui**: v4.13.3 (Vue 3 component library)
- **Tailwind CSS**: v4.3.5 (utility-first CSS framework)
- **@nuxt/icon**: v2.6.5 (icon integration)
- **@iconify-json/mdi**: v1.2.3 (Material Design Icons)

### Development & Quality

- **TypeScript**: v6.0.3
- **vue-tsc**: v3.4.5 (Vue TypeScript checker)
- **ESLint**: v10.17.0 (via @nuxt/eslint and @antfu/eslint-config v11.0.0)
- **Stylelint**: v18.3.0 (CSS linting)
- **Vitest**: v5.1.2 (unit testing, via @nuxt/test-utils v4.5.0)

## Library Usage Rules

**DO NOT add additional UI libraries, CSS frameworks, or icon sets** without explicit approval:

- Use `@nuxt/ui` components for UI elements
- Use Tailwind CSS classes for custom styling
- Use `<UIcon />` with `mdi:` prefix for icons

## Linting Requirements

**You MUST run the following command before submitting any changes:**

```bash
pnpm run lint
```

This runs:

1. **ESLint**: `eslint .` - JavaScript/TypeScript/Vue SFCs
2. **Typecheck**: `nuxt typecheck .` - TypeScript validation
3. **Stylelint**: `stylelint **/*.{css,vue}` - CSS validation

### Common Issues

If you encounter errors related to `vue-router/volar/sfc-route-blocks`, ensure `vue-router` is at version **5.x**. This is required for Nuxt 4 + Volar compatibility.

**Stylelint setup**:
- `stylelint-config-recommended-vue` requires `postcss-html` as a peer devDependency — it must be installed in `devDependencies` (currently `^2.0.0`) or `stylelint` will fail to resolve the custom syntax.
- `stylelint-config-standard` must match the installed `stylelint` major version (e.g. `stylelint-config-standard@41` for `stylelint@18`). Bumping stylelint without bumping the config will surface "unknown rule" errors for rules removed in newer stylelint.
- **TypeScript version**: keep TypeScript on **6.x**. `typescript-eslint` does not support TypeScript 7.0 yet, so `pnpm up` to TS 7 will break `eslint .`.
- **ESLint formatting**: `@antfu/eslint-config` v11 enables `antfu/reasonable-newline` by default, which forces ternaries/objects onto multiple lines. It is intentionally disabled in `eslint.config.js` because this project allows longer single-line expressions.
- When updating dependencies, keep the version numbers in this AGENTS.md file's "Technology Stack" section in sync with `package.json`.

## Unit Testing

**You MUST run the unit tests before submitting any changes:**

```bash
pnpm run test:unit
```

- Watch mode: `pnpm run test:unit:watch`
- Runner: Vitest configured in `vitest.config.ts` with the Nuxt test environment (`@nuxt/test-utils`)
- Test files live next to their source as `*.test.ts` under `utils/`, `composables/`, and `server/`
- Tests cover SPI/time parsing, timeline item parsing (HTML stripping, priorities, null coordinates), DII icons, RAD combining, the WebSocket composable flow, and the `/api/ws-token` proxy

### CI Workflows

- `.github/workflows/ci.yml` runs on pushes and pull requests to `main`
- It calls the reusable workflows `.github/workflows/lint.yml` (lint + typecheck + stylelint) and `.github/workflows/unit-tests.yml` (`pnpm run test:unit`), then verifies both succeeded in `ci-success`

## WebSocket Implementation

The P2K2 app connects to `wss://winnies.livep2000.nl/LSWT/websocket` for live P2000 emergency alerts.

The old `wss://www.livep2000.nl/LSM/websocket` endpoint with the `TYP: "ANN"` / `COO` / `UID` handshake no longer works; it responds with a `COM: 17` redirect notice instead of data. Do not revert to it.

### Key Implementation Patterns

1. **Single Connection**: Use one WebSocket connection
2. **Token proxy**: Fetch a guest JWT via `POST /api/ws-token` (Nuxt server route `server/api/ws-token.post.ts`), which calls `https://www.livep2000.nl/monitor-sessie/token` with `Origin: https://www.livep2000.nl` because the upstream endpoint rejects cross-origin browser requests
3. **JWT handshake**: On socket open send `{ COM: 6, TYP: "JWT", JWT: token }`
4. **Wait for Auth**: Wait for `COM: 7` (CST 10 member / 15 guest) before flushing queued region requests
5. **Fresh token per connection**: There is no COO/UID session state anymore; reconnects fetch a new JWT
6. **Keep-alive**: Send `{ COM: 38 }` after 5 minutes of inactivity (server replies `COM: 39`)

### Multi-Region Selection

Instead of sending multiple requests, combine region RADs into a single full RAD:

```typescript
// In utils/radixUtils.ts
import { combineRADs } from '~/utils/radixUtils'

// In useSocket.ts - sendRegionData
const combinedRad = combineRADs(maps)
sendWsMessage({ COM: 12, RAD: combinedRad, SPI: 0 })
```

**Why this works**: The server expects a full RAD (all 10 keys) to filter properly. `combineRADs` always expands partial region maps to a full 10-word RAD.

### Region Selection Logic

- "Alle regios" is **exclusive** - selecting it clears individual region selections
- When nothing is selected, default to "Alle regios"
- Unchecking "Alle regios" defaults to first individual region
- See `components/RegionsMenu.vue` for the dropdown implementation
- See `composables/useSocket.ts` for WebSocket request logic
- See `pages/index.vue` for integration with region selection state

### Reference Files

- `composables/useSocket.ts` - WebSocket connection, JWT auth, region requests
- `server/api/ws-token.post.ts` - Server-side livep2000 token proxy
- `composables/useWebStorage.ts` - LocalStorage persistence
- `components/RegionsMenu.vue` - Region selection dropdown (v-model)
- `pages/index.vue` - Main page, connects socket, loads/saves settings
- `config.ts` - WebSocket URL/endpoints and region definitions (REGIONS array)
- `utils/radixUtils.ts` - RAD binary conversion and combining
- `WEBSOCKET.md` - Detailed protocol documentation

### Important Implementation Details

1. **JWT auth**: Send `TYP: "JWT"` with the token; never reuse the old `TYP: "ANN"`/COO/UID handshake
2. **Auth timing**: Wait for COM:7 before sending data requests
3. **Full RAD required**: All 10 keys must be present in RAD object
4. **SPI: 0**: Include `SPI: 0` in the data request to fetch the current list (newest first)
5. **New responses**: Timeline arrays arrive as a bare array or `{ COM: 13, data: [...] }`; `"X"` and `COM: 40` mean no results; `COM: 29`/`39` are keep-alive/ping; `COM: 25` is a server restart notice
6. **Null coordinates**: `LAT`/`LON` may be `null`; only build map links when both are finite numbers
7. **Strip HTML**: livep2000 `TXT` and capcode `CTT` fields contain HTML (`<i>`, `<span>`, etc.); `utils/parseDataToItems.ts` strips tags from both title and description
8. **Server runtime needed**: The `/api/ws-token` route requires the Nuxt server (SSR/Vercel serverless), not a purely static export

## Development

Start the development server:

```bash
pnpm dev
```

- Access at `http://localhost:3000`
- Hot Module Replacement (HMR) enabled

## Pull Request Process

1. Implement your changes
2. Run `pnpm run lint`
3. Run `pnpm run test:unit`
4. Fix any reported issues
5. Verify `nuxt typecheck` passes
6. Explain changes clearly

Stay agile. Stay precise.
