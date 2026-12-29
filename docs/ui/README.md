# Local UI checks

These screenshots show the updated groups page in headless Chromium at a viewport of 1280 × 1200. They are cropped to the control and response. Playwright supplied synthetic HTTP responses to exercise each state locally. These checks cover rendering and interaction only. Live Render, Google sign-in, model availability and database persistence require separate checks.

| View | Stimulus | Observed result |
| --- | --- | --- |
| [Loading](loading.png) | Held the group search response open | Loading message while the request was pending |
| [Empty](empty.png) | Returned an empty list for Geology | Guidance on changing the search or clearing the filter |
| [Error](error.png) | Returned HTTP 503 with a diagnostic string | Friendly error and Retry, with the diagnostic hidden |
| [Success](success.png) | Retried with one matching group | Calculus Study Group and membership controls |
| [AI pending](ai-loading.png) | Held the recommendation response open | Pending message below the subject field |
| [AI fallback](ai-failure.png) | Returned a suggestion with source set to fallback | Notice explaining that subject matching replaced AI |

A separate simulated HTTP 503 on the recommendation request displayed an error. Group search still worked afterward.

At 380, 768 and 1280 CSS pixels, Chromium reported no horizontal document overflow in the sampled views. Visible application buttons and fields in those views measured at least 44 × 44 CSS pixels. A keyboard test used Tab and Enter to switch account forms, sign in, join a group and sign out. The external Google widget was excluded.

A Python calculation using the WCAG relative luminance formula checked 12 text and background pairs in the stylesheet. The lowest measured contrast was 5.95 to 1 for #075cb6 on #eff5fc. This does not measure text inside external widgets.

Before submission, check the deployed pages with a real account, including the Google button, screen reader labels, slow loading, layout shifts and the real recommendation service.
