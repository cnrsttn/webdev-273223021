# Agent log

One entry per agent session, newest at the bottom. Be honest: what went wrong is the useful part.

<!-- Copy this block for each session:

## YYYY-MM-DD · <short title>
- Goal:
- Delegated:
- Checkpoints:
- Went wrong:
- Changed by hand:

-->

## 2026-10-06 · Initial MCP tool test
- Goal: Test whether Gemini can connect to my MCP server and choose the correct tool.
- Delegated: Asked Gemini "What does lecture 7 cover?" without specifying which tool to use.
- Checkpoints: Checked `/mcp` first and confirmed that `find_lecture` and `find_topic` were available.
- Went wrong: Nothing significant went wrong. Gemini selected `find_lecture` and returned the correct lecture information.
- Changed by hand: No code was changed during this session.

## 2026-10-06 · Tool description experiment
- Goal: Test whether making the `find_lecture` description less specific changes Gemini's tool choice.
- Delegated: Asked Gemini the same question, "What does lecture 7 cover?"
- Checkpoints: Changed only the description of `find_lecture` before starting the new Gemini session.
- Went wrong: Nothing failed, but the description change did not affect the tool choice. Gemini still selected `find_lecture`.
- Changed by hand: Changed the `find_lecture` description to "Find information about a lecture."

## 2026-11-10 · Study Groups Slice 1
- Goal: Build the first working version of the Study Groups web app.
- Delegated: Asked Gemini to create registration, login and the study groups list using Express and SQLite.
- Checkpoints: Ran npm test (7/7 passed), npm run coverage (88.40% overall, 100% services) and checked the web app in the browser.
- Went wrong: Gemini was initially stuck on Thinking, so I changed to a faster model. No test failures were found in Slice 1.
- Changed by hand: Updated SPEC.md, AGENTS.md and USAGE.md.

## 2026-12-28 · Exercise 3 – Study Sessions Plan
- Goal: Create a written implementation plan for the Study Sessions feature (AC-13 to AC-18) before writing any code.
- Delegated: Ask Gemini to prepare an implementation plan based on SPEC.md and AGENTS.md.
- Autonomy: The agent may work independently within one approved step at a time.
- Checkpoints: Review the plan before implementation, review every diff, run npm test before each commit and ask for permission before any action listed under Always ask before in AGENTS.md.

### Slice 2: Study Sessions

1. Database (src/db.js)
- Create the study_sessions table with id, group_id, creator_id, date, start_time and end_time.
- Implement data access functions for CRUD operations and session retrieval.

2. Service layer (src/services.js)
- Implement createStudySession, getGroupSessions, updateStudySession and deleteStudySession.
- Validate start_time < end_time.
- Detect overlaps using newStart < existingEnd AND newEnd > existingStart for the same group and date.
- Exclude the current session during updates.
- Enforce creator ownership and ensure rejected operations leave the database unchanged.

3. API routes (src/app.js)
- POST /api/groups/:groupId/sessions — 201, 400, 401, 404, 409
- GET /api/groups/:groupId/sessions — 200, 401, 404
- PUT /api/sessions/:sessionId — 200, 400, 401, 403, 404, 409
- DELETE /api/sessions/:sessionId — 200, 401, 403, 404
- Return 401 for unauthenticated requests and 403 for unauthorized modifications.

4. Frontend (public/groups.html)
- Display scheduled sessions and provide creation and editing forms.
- Allow creators to edit and delete their sessions.
- Display validation, conflict and authorization errors.

5. Tests and traceability (test/app.test.js, SPEC.md)
- Write tests before implementing each relevant step.
- AC-13: Session creation.
- AC-14: Session listing.
- AC-15: Session update.
- AC-16: Session deletion.
- AC-17: Overlap rejection.
- AC-18: Authentication and authorization.
- Update the traceability table after implementation.

Each implementation step will be tested, reviewed and committed separately.

## 2026-12-28 · Exercise 3 – Study Groups and Memberships
- Goal: Complete AC-4 through AC-8.
- Delegated: Asked Gemini to implement group creation, membership management and subject search.
- Checkpoints: Ran 25 tests successfully and reached 100% service line coverage.
- Went wrong: The exercise checker identified missing acceptance tests.
- Changed by hand: Reviewed the implementation and checked the interface in the browser.

## 2026-12-29 · Exercise 3 – AI Recommendations and MCP
- Goal: Implement AI recommendations and authenticated MCP tools.
- Delegated: Asked Gemini to integrate the Gemini API, fallback logic and three MCP tools.
- Checkpoints: Tested recommendations, authentication, expired tokens and unauthorized requests.
- Went wrong: The initial MCP implementation trusted user IDs supplied by the caller.
- Changed by hand: Reviewed the authentication design and requested token-based authentication.

## 2026-12-29 · Exercise 3 – Google Authentication and Recovery
- Goal: Implement Google authentication and complete AC-3.
- Delegated: Asked Gemini to implement Google authentication, account linking and database migration.
- Checkpoints: Verified Google sign-in in the browser. All 35 tests passed before recovery. The Exercise 3 checker passed all 18 checks after recovery.
- Went wrong: SQLite rejected the original migration. The MCP server closed its database too early. A nested test caused the test runner to hang. Gemini also reverted two uncommitted files.
- Changed by hand: Applied the MCP cleanup and nested test fixed. Recovered db.js and app.test.js from Gemini session history and verified the results.

## 2026-12-29 · Exercise 4 – Deployment and Readiness

- Goal: Deploy the Study Groups application and verify production readiness.
- Delegated: Database migration, Docker configuration, coverage improvements, database failure handling and frontend accessibility improvements.
- Checkpoints: Verified PostgreSQL persistence, Docker startup, GitHub Actions, live deployment, health endpoint and rollback. All 45 automated tests passed.
- Went wrong: The original coverage command displayed results without enforcing thresholds. A generated asynchronous test caused the test runner to hang. The HTTP server initially stopped when PostgreSQL was unavailable. Gemini API credits were also exhausted during development.
- Changed by hand: Configured Neon and Render, tested HTTP responses, performed a rollback in 11 seconds, inspected the browser network waterfall and reviewed the deployment results.