# UI checklist

The checks below used the updated HTML files in headless Chromium with Playwright and synthetic API responses. They cover the application controls. Google’s hosted sign-in widget, real account sessions and live provider availability were outside this test. The screenshots are local examples. [Test setup and observations](ui/README.md)

## Layout and typography

- [x] **One spacing scale and one type scale.**
  - How I checked: Compared the CSS variables in both pages. Cards and forms use the same spacing steps from 4 to 32 px and four text sizes from 0.875 to 1.5 rem.
- [x] **Responsive at 380, 768 and 1280 pixels wide.**
  - How I checked: At each width, Chromium reported no horizontal document overflow on login, registration, group results and session forms. The visible controls on login, results and the open session list had no overlapping rectangles.
- [x] **Stable initial loading layout.**
  - How I checked: Held the first groups request open. The header, form cards, search toolbar and top of the results area had the same vertical positions before and after the response at all three widths. The login page reserves space for the Google button. Its external rendering was not measured.

## The four states

- [x] **Loading.**
  - How I checked: Submitted a subject search. The loading message appeared in the DOM within 1 ms in the local runs. This measures the DOM change, not network or paint time.
- [x] **Empty.**
  - How I checked: Returned an empty list for Geology. The page explained how to change the subject or clear the search.
- [x] **Error.**
  - How I checked: Returned HTTP 503 with a diagnostic string. The page displayed a short message and Retry. The diagnostic string was absent from the HTML.
- [x] **Success.**
  - How I checked: Retried the failed search with a matching response and saw the group card. Joining the group updated the membership badge without a page reload.

## Keyboard and accessibility

- [x] **Keyboard-only main flow.**
  - How I checked: Used Tab, typing and Enter to sign in with a simulated account, join a group and sign out at each width.
- [x] **Visible focus.**
  - How I checked: During keyboard navigation, the focused controls had a solid outline. Both stylesheets define a 3 px purple focus ring.
- [x] **Text contrast of at least 4.5 to 1.**
  - How I checked: A Python script applied the WCAG relative luminance formula to 12 stylesheet pairs. The lowest measured ratio was 5.95 to 1 for #075cb6 on #eff5fc.
- [x] **Inputs have associated labels.**
  - How I checked: Inspected the labels property of visible inputs and textareas on both account forms, the group and search forms, and session creation and editing. This checks label associations, not a full screen reader session.
- [x] **Page titles and language.**
  - How I checked: Chromium reported English (en) on both pages. The titles were “Study Groups - Login / Register” and “Study Groups & Sessions”.
- [x] **Touch targets of at least 44 pixels.**
  - How I checked: Measured offsetWidth and offsetHeight for visible app buttons, textareas and inputs in the sampled views. Both dimensions were at least 44 CSS pixels. The external Google button was excluded.

## The model feature

- [x] **Pending response.**
  - How I checked: Held the recommendation response open and saw “Finding suggestions for you…” under the subject field.
- [x] **Failure and continued use.**
  - How I checked: A fallback response displayed the subject matching notice. A separate simulated HTTP 503 displayed an error, and group search still worked.
- [x] **Suggestions are labelled.**
  - How I checked: Compared the AI and fallback rendering paths. AI results identify Gemini and advise checking details. Fallback results explain that the app used subject matching.

## Decisions

- [x] **Light theme only.**
  - What I decided and why: Keep a single light palette for this release. A second palette would need its own checks for focus, field borders, error messages and badges.

## Evidence

Local Chromium captures with simulated responses. The fallback image shows how the UI handles a fallback payload. It does not establish that a live provider request failed.

![Group search in progress](ui/loading.png)
![No groups match Geology](ui/empty.png)
![Group search error with Retry](ui/error.png)
![Successful search after retry](ui/success.png)
![Waiting for recommendations](ui/ai-loading.png)
![AI unavailable and subject matching enabled](ui/ai-failure.png)
