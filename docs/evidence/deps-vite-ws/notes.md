# vite and ws alerts: fix and checks

Dec 17 2026, branch `deps/fix-vite-ws` from `main` at `c0e2cb3`. Dhruv asked to "Fix vite and ws", relayed by the coordinator. That covers Dependabot alerts 2 (`vite`, critical) and 1 and 5 (`ws`, high). The 8 medium alerts stay open.

## The advisories' ranges

From `gh api advisories/<id>`:
- GHSA-p4f5-76q4-ffq7, `vite`: affected from 8.3.0 to below 8.3.7, among other lines. Fixed in 8.3.7.
- GHSA-37g9-w4hg-h9qr, `ws`: affected from 7.0.0 to below 7.5.14, and from 8.0.0 to below 8.23.0. So the 7.5.14 copies under React Native and Metro are already patched, and so is expo's 8.23.1. Only the 8.21.0 copy that convex pins needs fixing.

## The change

- `convex/package-lock.json`: `vite` goes from 8.3.5 to 8.3.7, the patch release.
  - 8.3.7 needs rolldown `~1.2.18`, so `rolldown` and its platform bindings move from 1.2.16 to 1.2.19. npm also took `@rolldown/pluginutils` 1.1.2 instead of 1.0.1; rolldown accepts either (`^1.0.0`).
  - The lockfile also records rolldown's optional wasm32 binding and its helpers: `@emnapi/*`, `@napi-rs/wasm-runtime`, `@tybys/wasm-util` and `tslib`. They are optional, development-only and for the wasm32 CPU, so npm doesn't install them on macOS or Linux.
  - `npm update vite` would have taken 8.4.4 and rolldown 1.5.1 instead. So 8.3.7 was pinned in the lockfile, with no new direct dependency.
- `ws` under convex, in both folders: an override scoped to convex's copy, `"overrides": {"convex": {"ws": "^8.23.0"}}`.
  - Both lockfiles now have `ws` 8.23.3 there.
  - `mobile/package-lock.json` changes in that one entry only.
- Why not a convex bump: convex 1.51.2 and 1.52.0 pin `ws` 8.23.1 (`npm view convex@<version> dependencies.ws`). But moving off 1.48.0 changes both the app's client and the functions' server library. From 1.50.0 a scheduled mutation that cancels itself throws, and `ctx.auth.signJwt`'s types are stricter (its changelog). And the functions would need a Convex deploy.

## What the override doesn't reach

convex also builds its own copy of `ws` into its Node-only client, `dist/*/browser/simple_client-node.js`.
- In 1.48.0 that copy lacks the fix: it has none of the `_pendingAutoPongs` code that ws 8.23 added. Convex 1.51.2's copy has it.
- Neither the app nor the functions load that client:
  - the iOS dev bundle below has convex's `dist/cjs/browser/` client, and no file from any `ws` package. That client opens its socket with `webSocketConstructor || WebSocket`, React Native's global;
  - nothing in `mobile/src`, `mobile/scripts`, `convex/`, `scripts/` or `serve/` imports `convex/browser`, `ConvexHttpClient` or `ConvexClient`.

## npm ls ws vite, before (`main`, from the lockfiles)

convex:
```
snap311-convex@
+-- convex@1.48.0
| `-- ws@8.21.0
`-- vitest@5.1.0
  +-- @vitest/mocker@5.1.0
  | `-- vite@8.3.5 deduped
  `-- vite@8.3.5
```

mobile:
```
snap311-mobile@1.0.0
+-- convex@1.48.0
| `-- ws@8.21.0
+-- expo@58.1.2
| +-- @expo/cli@58.1.24
| | +-- @expo/ws-tunnel@2.1.1
| | | `-- ws@8.23.1 deduped
| | +-- @react-native/dev-middleware@0.88.2
| | | `-- ws@7.5.14
| | `-- ws@8.23.1
| `-- @expo/metro@58.1.0
|   `-- metro@0.88.1
|     `-- ws@7.5.14 deduped
`-- react-native@0.88.1
  +-- @react-native/community-cli-plugin@0.88.1
  | +-- @react-native/dev-middleware@0.88.1
  | | `-- ws@7.5.14 deduped
  | `-- metro@0.87.1
  |   `-- ws@7.5.14 deduped
  +-- react-devtools-core@6.1.5
  | `-- ws@7.5.14 deduped
  `-- ws@7.5.14
```

## npm ls ws vite, after

convex:
```
snap311-convex@
+-- convex@1.48.0
| `-- ws@8.23.3
`-- vitest@5.1.0
  +-- @vitest/mocker@5.1.0
  | `-- vite@8.3.7 deduped
  `-- vite@8.3.7
```

mobile: as before, except `convex@1.48.0` now has `ws@8.23.3`. The 7.5.14 and 8.23.1 copies are unchanged.

## npm audit

- `convex/`: 1 critical and 2 high on `main`, 0 after.
- `mobile/`: 2 high and 8 moderate on `main`, 8 moderate after.

## Checks

- `npm ci` in both folders, then `npx tsc --noEmit` (exit 0 in both) and `npm test`: convex 41 of 41, mobile 397 of 397.
- In `convex/`, `require('ws')` loads 8.23.3, and `npx convex --version` prints 1.48.0.
- **Smoke run in the iOS Simulator** (iPhone 17 Pro, iOS 26.3, Expo Go). Metro ran from this branch on port 8093, in mock mode. This worktree has no local env file, so there was no API URL and no Convex URL.
  - Metro built the iOS bundle: "iOS Bundled 1148ms node_modules/expo-router/entry.js (1605 modules)".
  - The Report screen rendered (`ios-report.png`).
  - The Map tab rendered its "Live map isn't connected" screen (`ios-map-no-convex-url.png`). So the live map's Convex socket wasn't exercised. As above, it uses React Native's WebSocket, not the `ws` package.
  - Afterwards the Simulator was pointed back at the Metro on port 8081, and the Metro on 8093 was stopped.
