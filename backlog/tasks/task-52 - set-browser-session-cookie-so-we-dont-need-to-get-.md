---
id: TASK-52
title: >-
  set browser session cookie so we don't need to get a new nonce every time we
  restart factoryd
status: Done
assignee:
  - '@claude'
created_date: '2026-12-02T03:32:00Z'
updated_date: '2026-12-02T06:19:05Z'
labels:
  - daemon
  - web
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Every factoryd start mints a new API token, so the browser's auth cookie stops working after a restart and the user has to run factory open again. Give the browser a session cookie that survives factoryd restarts.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Opening the web app once with factory open keeps it signed in across factoryd restarts: after factory restart the open page's event stream reconnects without the sign-in banner, and a reload still loads data
- [x] #2 The browser cookie holds a session secret kept in FACTORY_HOME (owner-only file, created on first start, reused after); the per-start API token in factoryd.json is unchanged for CLI use
- [x] #3 The cookie is persistent (Max-Age), HttpOnly, SameSite=Strict, Path=/, and still named per port; the bearer token and the per-start token cookie keep working
- [x] #4 Deleting the session secret file and restarting signs every browser out (documented as the way to revoke)
- [x] #5 Tests cover: cookie from /?token= carries the session secret with Max-Age; the session cookie authorises /api after a restart with a new token; a wrong session value gets 401; secret file mode 0600 and reuse across starts
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Approach: a persistent browser session secret, separate from the per-start API token.
- core or daemon: loadOrCreateSessionSecret(home) reads FACTORY_HOME/session-secret (32 random bytes base64url, written 0600 with exclusive create; a file with the wrong mode is tightened or refused with a clear log line).
- http: /?token=<api token> sets factory_session_<port>=<secret> with Max-Age (constant, 400 days), HttpOnly, SameSite=Strict, Path=/. /api accepts the bearer token, the old factory_token_<port> cookie, or the session cookie, all compared in constant time.
- Web banner text stays for the case the cookie is missing or revoked.

Verification plan:
- AC1 (survives restart): live check under a scratch FACTORY_HOME and port, headless Playwright: factory open --print URL, load board, factory restart, wait, screenshot shows no sign-in banner and data loads after reload. Artifacts: before/after PNGs.
- AC2 (secret in home, token unchanged): unit test for loadOrCreateSessionSecret (create, reuse, mode 0600); factoryd test that factoryd.json token differs across starts while the secret stays the same.
- AC3 (cookie attributes): server test asserting the Set-Cookie header; existing bearer and token-cookie tests still pass.
- AC4 (revoke): server/factoryd test that a cookie from the old secret gets 401 after the file is deleted and factoryd restarts; repoStructure/systemArchitecture note.
- AC5: the tests above by name.
Edge cases: secret file unreadable or empty (regenerate? no: refuse and log, so a permissions problem is not silently papered over), two instances on different ports share the secret (fine, cookie name is per port), cookie with a stale token cookie alongside.
Nearby features to re-check: factory open, factory reply (bearer), vite dev proxy (bearer), SSE reconnect banner.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
## How to review

Built together with TASK-55 on branch `task-52-55` (4 commits on top of main 4190659: c1102bc, c1f2be8, f5afaf1, c0f258b). Nothing is merged. Only this review note and its evidence files are on main.

- Diff: `git diff main...task-52-55`
- Try it: build the branch, then `factory restart` (TASK-55) with the web app open. The page keeps working without `factory open`.

## What changed for you

Run `factory open` once. After that, the browser stays signed in across factoryd restarts and across browser restarts, for up to 400 days.

Before the restart:

![before restart](../../_memory/knowledgeBase/evidence/TASK-52/before-restart.png)

After `factory restart`, the event stream reconnected about 3 seconds later with no sign-in banner (the screenshot is the same page, unchanged):

![after restart](../../_memory/knowledgeBase/evidence/TASK-52/after-restart.png)

To sign every browser out, delete `FACTORY_HOME/session-secret` and restart factoryd. The page then shows the existing sign-in banner:

![after revoke](../../_memory/knowledgeBase/evidence/TASK-52/after-revoke.png)

## Significant changes

- New file `FACTORY_HOME/session-secret` (32 random bytes, mode 0600). factoryd creates it on first start: it writes a temporary file, then hard-links it into place, so a crash cannot leave an empty file. If the file exists but other users can read it, or it is empty or malformed, startup stops with a message saying to `chmod 600` it or delete it. factoryd never recreates the file.
- `/?token=<api token>` now sets the cookie `factory_session_<port>` holding the secret (Max-Age 400 days, HttpOnly, SameSite=Strict, Path=/). It no longer sets `factory_token_<port>`, but `/api` still accepts that cookie, along with the bearer token and the session cookie. All three are compared in constant time.
- The API token in `factoryd.json` is still new on every start, so `factory reply` and the vite dev proxy are unchanged.
- Removed `presentedToken` and `tokenCookie` from `http/auth.ts` (nothing used them any more) and added `isRequestAuthorized`.
- Docs: design section 9 (Auth), systemArchitecture.md (HTTP API) and repoStructure.md.

## Evidence per criterion

| # | Criterion | Result | How it was shown | Artifact |
|---|---|---|---|---|
| AC1 | Stays signed in across factory restart; stream reconnects without banner; reload loads data | shown | Headless Playwright against a scratch home: open, restart, wait, reload | before-restart.png, after-restart.png, after-reload.png, [browser-log.txt](../../_memory/knowledgeBase/evidence/TASK-52/browser-log.txt) (stream 200 about 3.2 s after the restart, 0 banner elements) |
| AC2 | Secret kept in FACTORY_HOME, owner-only, created once and reused; API token unchanged | shown | Unit tests and live `ls -l` | `session-secret.test.ts` (create with mode 0600, reuse, 4 concurrent creators get one secret, refuses a readable/empty/malformed file); TASK-55 cli-transcript.txt shows `-rw-------` |
| AC3 | Persistent, HttpOnly, SameSite=Strict, Path=/, named per port; bearer and token cookie still work | shown | Server tests and the browser's cookie list | `server.test.ts` Set-Cookie assertions and the old-cookie and bearer cases; [cookies.txt](../../_memory/knowledgeBase/evidence/TASK-52/cookies.txt) |
| AC4 | Deleting the secret and restarting signs browsers out; documented | shown | Server test, live browser run, docs | `server.test.ts` revoke case; after-revoke.png; design section 9 |
| AC5 | Tests cover the listed cases | shown | Full run on c0f258b | web 168 passed; core 431 passed, 2 skipped; daemon 148 passed |

## Deviations, judgment calls and open questions

1. Used a separate session secret instead of making the API token itself persist. That keeps the token on the command line short-lived. Please confirm this is what you want.
2. Cookie lifetime: browsers do not scope cookies by port, so any other web server on 127.0.0.1 (a dev server on :3000, say) receives the session cookie and could replay it until `session-secret` is deleted. The old token cookie leaked the same way, but it stopped working at the next restart. The docs now say this. Options: (a) keep 400 days, (b) shorten to about 30 days, (c) drop this task.
3. A bad secret file stops startup instead of being fixed or recreated, so a permissions problem gets noticed.

## Independent review

Reviewed by Sonnet (a different model from the Opus implementer) on the whole branch. It found no auth bypass or timing leak. The finding that concerns this task is the cookie-scoping point, documented as item 2 above and waiting on your choice. It also found that creating the secret file was not atomic; that is fixed with the temp-file-and-link approach and a test. The other findings concern TASK-55.

## Diff summary

- `packages/daemon/src/http/session-secret.ts` (new) and its test: loads or creates the secret.
- `packages/daemon/src/http/auth.ts`, `server.ts`, `index.ts`, `server.test.ts`: session cookie, authorization check, tests.
- `packages/daemon/src/factoryd.ts`: loads the secret before the HTTP server starts.
- `packages/web/src/lib/stream.ts`, `useFactoryData.ts`: comment wording only.
- `_memory` docs as listed above.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Browser login now survives factoryd restarts: /?token= sets a 400-day HttpOnly SameSite=Strict cookie factory_session_<port> holding a secret from FACTORY_HOME/session-secret (0600, created atomically, never recreated). The per-start API token is unchanged for the CLI. Revoke by deleting session-secret and restarting. The user accepted the separate-secret approach and the 400-day lifetime (personal machine use). Merged to main in a5496f6; full pnpm -r test on main: web 168, core 431 (2 skipped), daemon 148 passed.
<!-- SECTION:FINAL_SUMMARY:END -->
