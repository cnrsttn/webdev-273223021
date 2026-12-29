#  Study Groups - Student Collaboration Platform

<!-- Exercise 2. Write the non-goals first. Every acceptance criterion must be checkable in under a minute.
     Keep these headings exactly as they are: the self-checks look for them by name.
     The full target is on the course site under Resources → The course project. -->

## Project option
Study groups
<!-- One line: lab booking, study groups, club events, or the own project the lecturer approved. -->

## Goals
- Allow students to create accounts and sign in securely.
- Allow students to create study groups for different subjects.
- Allow students to browse and join existing study groups.
- Allow group creators to manage their study groups.
- Help students find suitable study groups using AI recommendations.

## Non-goals
- Real-time chat or video calls between students.
- Online payments or paid study group memberships.
- Mobile applications for Android or iOS.
- Automatic scheduling based on students' calendars.

## Constraints
- Node.js with Express, SQLite, plain HTML and JavaScript.
- Passwords are stored as hashes, never as plain text.
- Only signed-in students can create or join groups.

## The model feature
<!-- Which model, which modality, and what it does for a user.
     Name three things or the check fails: the input it receives, the output it produces,
     and what happens when the model is slow, rate-limited or wrong. -->
- Model: Gemini, text-based AI.
- Input: A subject entered by the student.
- Output: Recommended study groups with short explanations.
- When it fails: Show an error message and let the student browse groups manually.

## Auth
<!-- Local sign-in plus at least one provider. Say how an account signing in both ways stays one account. -->
- Local: Students sign in with email and password. Passwords are hashed.
- Provider: Students can sign in with Google.
- Linking: Both methods use the same account when the email is verified.

## MCP tools
<!-- At least three tools your own MCP server exposes over this project's data.
     Each tool calls the same service functions the HTTP API calls, so the same rules apply.
     A description shorter than 20 characters is not a description. -->
| Tool | What it does | Who may call it |
| list_groups | Lists all available study groups and their subjects. | Everyone |
| create_group | Creates a new study group for a selected subject. | Signed-in students |
| join_group | Adds a signed-in student to an existing study group. | Signed-in students |

## UI
<!-- Stack, and the three or more screens. The graded checklist lives in docs/UI.md. -->
- Stack: HTML, CSS and JavaScript.
- Login screen: Students can sign in or register.
- Groups screen: Students can see and search study groups.
- Create group screen: Students can create a new study group.
- Group details screen: Students can view and join a group.

## Architecture
 ### Backend

- Route: In src/app.js, the POST /api/groups/:groupId/sessions route checks if the user is signed in and calls the service function.

- Service: In src/services.js, createStudySession() checks the input, group existence and overlapping sessions.

- Database: In src/db.js, createSession() saves the session into the PostgreSQL database hosted on Neon using an INSERT query.

### Frontend

- View: In public/groups.html, renderSessionForm() displays the form and loadSessions() displays the sessions.

- State: loadSessions() handles loading, empty, success and error states.

- REST API Call: createSession() uses fetch() to send a POST request and refreshes the session list after success.
### Screen Rendering Decisions

| Screen | Rendering | Reason | What the user sees while waiting |
| --- | --- | --- | --- |
| Login / Register | Static HTML with client-side JavaScript | The forms are simple and authentication is handled through API requests. | Signing in or creating account message. |
| Study Groups | Client-side rendering | Groups and membership information change when users create, join or leave groups. | Loading study groups message. |
| Study Sessions | Client-side rendering | Sessions are loaded when the user expands a selected group. | Loading study sessions message. |
| AI Recommendations | Client-side rendering | Suggestions are generated based on the subject entered by the user. | Finding suggestions message, followed by results or fallback suggestions. |

### Architecture Mismatch

The route in src/app.js checks the error message "Group not found" to return HTTP 404. This creates a dependency on the service error message. A custom error class would be a better solution. I left it this way because the current implementation works correctly for this case.

## Acceptance criteria
<!-- Every criterion carries an id. A test proves it by naming that id in its title, for example
     test('AC-3 a booking that overlaps another is refused with 409', ...).
     Say who acts, what they see, and what must be true in the database. -->
- [AC-1] A student registers with email and password, and the account is saved in the database.
- [AC-2] A student signs in with correct credentials and sees the groups page.
- [AC-3] A student signs in with Google and accesses their account.
- [AC-4] A signed-in student sees all available study groups.
- [AC-5] A student creates a group, and it is saved in the database.
- [AC-6] A student joins a group, and the membership is saved.
- [AC-7] A student leaves a group, and the membership is removed.
- [AC-8] A student searches for a subject and sees matching groups.
- [AC-9] A student requests AI recommendations and sees suggested groups.

### Slice 1: sign-in and Study Groups
- [AC-10] A visitor who opens `/groups` without signing in is redirected to `/login`.
- [AC-11] After signing in, a student sees three study groups loaded from the database.
- [AC-12] Deleting a group from the database and reloading `/groups` removes that group from the screen.

### Slice 2: Study Sessions
- [AC-13] A signed-in student creates a study session for an existing group, and it is saved in the database with status 201.
- [AC-14] A signed-in student views all scheduled sessions for a selected group with status 200.
- [AC-15] A session creator updates their session, and the changes are saved in the database with status 200.
- [AC-16] A session creator deletes their session, and it is removed from the database with status 200.
- [AC-17] Creating or updating an overlapping session for the same group and date is refused with status 409, and the database remains unchanged.
- [AC-18] An unauthenticated request is refused with status 401, and modifying another student's session is refused with status 403. The database remains unchanged.

## Traceability
| Criterion | Test |
| --- | --- |
| AC-1 | Registration test in app.test.js |
| AC-2 | Login test in app.test.js |
| AC-3 | AC-3 Google sign-in and account linking test in app.test.js |
| AC-4 | AC-4 study groups test in app.test.js |
| AC-5 | AC-5 group creation test in app.test.js |
| AC-6 | AC-6 group join test in app.test.js |
| AC-7 | AC-7 group leave test in app.test.js |
| AC-8 | AC-8 subject search test in app.test.js |
| AC-9 | AC-9 AI-powered recommendations test in app.test.js |
| AC-10 | Login redirect test in app.test.js |
| AC-11 | Study groups list test in app.test.js |
| AC-12 | Group deletion test in app.test.js |
| AC-13 | Study session creation integration test in app.test.js |
| AC-14 | Study session listing integration test in app.test.js |
| AC-15 | Study session update integration test in app.test.js |
| AC-16 | Study session deletion integration test in app.test.js |
| AC-17 | Overlapping study session conflict test in app.test.js |
| AC-18 | Authentication and authorization test in app.test.js |

## Spec vs result
- Passed: All acceptance criteria from AC-1 to AC-18 have corresponding automated tests.
- Passed: Registration, local login, Google authentication, group management, memberships, subject search and study sessions.
- Passed: AI recommendations with fallback and authenticated MCP tools.
- Verification: All 18 Exercise 3 structural checks passed.
- Missed: No known missing acceptance criteria.
- Changed: Added session overlap validation, creator-only permissions, persistent authentication sessions and Google account linking.
