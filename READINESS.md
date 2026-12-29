# Study Groups — Exercise 4 evidence notes

Working notes for the author's own READINESS.md. Measurements are from 29 December 2026. Distinguish the live deployment, local Docker and simulated browser checks. Keep unresolved items in the risk list.

## Live URL and verification

- [Study Groups](https://webdev-273223021.onrender.com) · [Login](https://webdev-273223021.onrender.com/login) · [Health](https://webdev-273223021.onrender.com/health)
- How I checked — The course check reported HTTPS, a page with a title and HTTP 200 on /health. The browser returned `{"status":"ok","db":"ok"}`. Repeat with `curl -i https://webdev-273223021.onrender.com/health`.
- Persistence — A group created through the live site was still visible after a manual redeployment. The PostgreSQL database is hosted separately on Neon.
- Rollback — Temporary heading in commit `2b77c17`. The user timed 11 seconds to restore the previous heading with Render rollback to `0a8d656`. Verify the latest deployed hash and Auto-Deploy setting after rollback.
- CI — GitHub Actions run 24, commit `75351eb`, failed only the coverage job. Local reproduction gave 43 passes, one skip, 98.95% branches, 96.88% functions and exit 1. Run 25, commit `49c0766`, passed all four jobs after restoring the test. The latest local npm test output after UI changes had 45 passes. These observations refer to different revisions.

## Environment variables

| Name | Use | Configuration |
| --- | --- | --- |
| DATABASE_URL | PostgreSQL connection including credentials | Required at startup. Keep private. |
| PORT | HTTP listening port | Defaults to 3000 locally. Render supplies the production value. |
| NODE_ENV | Node environment | Production setting recommended for Render. Confirm actual setting. |
| GOOGLE_CLIENT_ID | Identifies the Google web client | Required for Google sign-in. Email login is independent. |
| GOOGLE_CLIENT_SECRET | Listed in the example | No use established in the shown ID token flow. Do not copy the secret into the report. |
| GEMINI_API_KEY | Server-side recommendation requests | Optional. Missing key selects subject matching. |
| MCP_AUTH_TOKEN | Active user session for protected MCP calls | Local MCP process only. Keep private. |

How I checked — Compare .env.example, src/env.js and src/index.js. Startup checks the required database URL and validates an integer port from 1 to 65535. Confirm the deployment settings by name only.

## What happens when things fail

| Environment | Action | Observed outcome |
| --- | --- | --- |
| Local Docker | Start with unreachable PostgreSQL | Before the fix, the process exited with ECONNREFUSED. After the fix, /health returned 503. |
| Live | POST malformed JSON to /api/groups | 400 |
| Live | POST an empty JSON object without a session to /api/groups | 401 |

How I checked — Terminal curl results and the reported live checks. The new startup code retries connection errors after two seconds and other initialization errors after five seconds. The 503 test does not demonstrate recovery. Repeat with a disposable database that becomes available after startup.

## Four states of one screen

How I checked — [Local Playwright setup](docs/ui/README.md) with simulated responses for group search. Link these as local evidence only.

- [Loading](docs/ui/loading.png) — pending request.
- [Empty](docs/ui/empty.png) — no Geology results and guidance to change the filter.
- [Error](docs/ui/error.png) — HTTP 503 with a retry action.
- [Success](docs/ui/success.png) — retry returned a matching group.

## Request waterfall

How I checked — Safari Web Inspector, Network, Disable Caches selected, signed-in /groups reload. Three requests, 7.10 KB transferred, 7.52 s shown in the footer.

| Request | Time |
| --- | ---: |
| /groups document | 7.49 s |
| /api/me | 77.3 ms |
| /api/groups | 87.6 ms |

The document dominated this sample. The page script awaits the user lookup before loading groups. The group endpoint can derive the user from the session. Consider fetching both in parallel and waiting for identity before displaying owner controls. Compare repeated reloads before attributing the delay to hosting. The footer and individual timings are separate readings.

## Security

How I checked — src/app.js lines 74 and 89 set Path=/ and HttpOnly for both login methods. Neither sets Secure or an explicit SameSite value. Logout at line 114 expires the cookie at the same path. Verify the actual response attributes in a browser without saving the token.

- AC-18 tests cover unauthenticated requests and cross-user changes. Live 401 was checked separately. A live two-account ownership test still needs evidence.
- A local .env file triggers the checker even when ignored. Verify the committed tree separately and do not paste secret values into evidence.
- [Cookie attribute reference](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie)

## Known gaps ranked by risk

1. High — Credentials appeared in earlier screenshots. Rotate the exposed Neon password and OAuth client secret, update dependent settings, invalidate old credentials and recheck sign-in and health. Never include secret values in evidence.
2. High — Session cookie transport and cross-site policy are not explicit. Add Secure on HTTPS and evaluate SameSite=Lax for both login paths and logout. Verify Google and email sign-in again.
3. Medium — A database ping alone can succeed before migrations complete. Test recovery using a disposable database and require completed initialization for readiness.
4. Medium — The live provider failure path and local fallback screenshots have different evidence. Check the deployed recommendation source and run a missing-key test in isolation.
5. Lower — The slow initial document has only one measurement. Repeat with warm and idle service conditions. Verify the Google widget and assistive technology separately.

## Model feature in production

How I checked — src/services.js lines 196 and 204 and src/modelService.js. The server sends Gemini the typed subject, a list of group IDs and subjects, and prompt instructions. This mapping omits account fields, session tokens, group names and descriptions. Free text can still contain personal information.

The request uses gemini-3.5-flash-lite with a five-second timeout. Missing credentials, rate limiting, invalid output or provider failure can trigger deterministic subject matching. The [pending](docs/ui/ai-loading.png) and [fallback](docs/ui/ai-failure.png) screenshots used simulated responses. A Gemini CLI billing error alone does not establish a production outage.

[Google standard pricing](https://aistudio.google.com/docs/pricing#gemini-3.5-flash-lite), checked 29 December 2026. USD 0.30 per million uncached input tokens and USD 2.50 per million output tokens including thinking. Illustrative estimate for one request with 500 input and 100 total output tokens is (500 × 0.30 + 100 × 2.50) / 1,000,000 = $0.00040. This is a hypothetical token budget. Record actual usage separately if available.

## MCP server in production

How I checked — package.json launches the local stdio process with npm run --silent mcp. Render starts the HTTP app. No public MCP endpoint was demonstrated. The example configuration documents list_groups as public and create_group and join_group as protected. The service resolves MCP_AUTH_TOKEN to a user session. Automated MCP tests cover valid and rejected calls. Confirm the current tool list and avoid putting a user token into a shared deployment.
