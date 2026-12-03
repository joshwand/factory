# Browser sign-in persistence

`factory open` opens the web app with a one-time token URL that sets a long-lived session cookie, so the browser stays signed in across factoryd restarts as long as the session secret file in the factory home is unchanged.

## Sub-features

- `signin-url` `factory open --print` prints `http://127.0.0.1:<port>/?token=...`; opening it signs in and lands on the board.
- `signin-cookie` the session cookie `factory_session_<port>` is persistent (about 400 days).
- `signin-restart` after `factory restart` the same browser is still signed in with no token in the URL.
- `signin-signed-out` a browser without the cookie sees an error banner (`/api/projects failed with 401`).

## How to get to it (user POV)

- Run `factory open` (opens the default browser) or `factory open --print` and paste the URL.
- Reload the app after a `factory restart` or `factory stop` plus `factory start`.

## Driving it with Playwright

Preconditions: baseline state; Doctor passes.

- **Journey.** `$S/drive.py journey signin-persistence`. Signs in through the `factory open --print` URL, saves cookie attributes to `signin-cookies.txt` (requires `factory_session_<port>` expiring more than 30 days out), screenshots the board, runs `factory restart --now` with the scratch home (the old pid is replaced), records the new pid in the state file so Cleanup stops the right process, waits for ready, reloads `/` in the same context with no token and requires the board with no `.error-banner`, then opens a second browser context with no cookies and requires the `.error-banner` text mentioning 401.
- **Side effects.** `$FACTORY_HOME/session-secret` exists and its mtime does not change across the restart; `factoryd.json` has a new pid and the same port and token behavior (`$S/doctor.sh` passes after the restart).

## Gotchas

- `factory restart` needs no run or step in flight unless `--now` is given; with agent runs active, restarting interrupts them.
- A restart creates a new token in `factoryd.json`; the cookie keeps working because it holds the session secret, not the token. A test that reuses the old `?token=` URL after a restart fails; use `factory open --print` again.
- Deleting `$FACTORY_HOME/session-secret` signs every browser out; do not do that in the scratch home unless that is the case being tested.
- After this journey the state file records the new pid. If the journey fails between the restart and `record_pid`, run `$S/doctor.sh`: a `pid` FAIL while port 4xxx still answers means update `PID` in the state file by hand from `factoryd.json` before Cleanup, or Cleanup will refuse to stop it.
