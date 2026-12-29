# Usage

One row per agent session. In Gemini CLI, type `/stats` before you quit and copy the input and output tokens. Copilot shows credits instead of tokens: write those in the credits column. The free tier charges nothing, so record what the session **would cost at the provider's published list price**, and note once below the table which price list you used. Leave the cost empty for rows that only show credits.

| Date | Tool | Input tokens | Output tokens | Credits (if no tokens) | List-price cost |
|---|---|---:|---:|---|---|
| 2026-10-06 | Gemini CLI | 12,812 | 55 | | TBD |
| 2026-10-06 | Gemini CLI | 15,967 | 91 | | TBD |
| 2026-11-10 | Gemini CLI (Exercise 2) | 14,189 | 108 | | TBD |
| 2026-12-28 | Exercise 3 Gemini CLI (14:51) | 139,206 | 3,109 | | $0.04037 |
| 2026-12-28 | Exercise 3 Gemini CLI (16:26) | 538,694 | 4,944 | | $0.08344 |
| 2026-12-28 | Exercise 3 Gemini CLI (17:00) | 216,118 | 469 | | $0.04301 |
| 2026-12-28 | Exercise 3 Gemini CLI (17:07) | 1,265,511 | 8,717 | | $0.17035 |
| 2026-12-28 | Exercise 3 Gemini CLI (17:34) | 53,489 | 305 | | $0.00982 |
| 2026-12-28 | Exercise 3 Gemini CLI (17:45) | 90,513 | 294 | | $0.00848 |
| 2026-12-28 | Exercise 3 Gemini CLI (17:49) | 51,970 | 277 | | $0.01003 |
| 2026-12-28 | Exercise 3 Gemini CLI (17:52) | 825,228 | 6,066 | | $0.12840 |
| 2026-12-28 | Exercise 3 Gemini CLI (18:13) | 221,698 | 807 | | $0.03702 |
| 2026-12-28 | Exercise 3 Gemini CLI (18:19) | 594,441 | 2,704 | | $0.08256 |
| 2026-12-28 | Exercise 3 Gemini CLI (18:29) | 1,360,946 | 10,642 | | $0.14746 |
| 2026-12-28 | Exercise 3 Gemini CLI (18:39) | 473,409 | 2,541 | | $0.05992 |
| 2026-12-28 | Exercise 3 Gemini CLI (18:45) | 955,356 | 8,740 | | $0.11272 |
| 2026-12-28 | Exercise 3 Gemini CLI (19:09) | 612,233 | 3,379 | | $0.05848 |
| 2026-12-28 | Exercise 3 Gemini CLI (20:54) | 1,415,607 | 7,471 | | $0.12259 |
| 2026-12-28 | Exercise 3 Gemini CLI (21:33) | 1,999,390 | 10,592 | | $0.15016 |
| 2026-12-28 | Exercise 3 Gemini CLI (21:40) | 4,181,571 | 16,977 | | $0.31481 |
| 2026-12-28 | Exercise 3 Gemini CLI (21:56) | 6,318,624 | 18,177 | | $0.36313 |
| 2026-12-28 | Exercise 3 Gemini CLI (22:21) | 202,943 | 1,278 | | $0.02741 |
| 2026-12-28 | Exercise 3 Gemini CLI (22:38) | 3,193,660 | 11,487 | | $0.21872 |
| 2026-12-28 | Exercise 3 Gemini CLI (22:59) | 75,579 | 295 | | $0.01123 |
| 2026-12-28 | Exercise 3 Gemini CLI (23:18) | 1,844,655 | 9,868 | | $0.20034 |

### Exercise 3 pricing

Token usage was recovered from Gemini CLI session logs.
Session timestamps follow the log filenames.

Source: https://aistudio.google.com/docs/pricing

Prices per one million tokens in USD:
- Gemini 3.5 Flash-Lite: $0.30 input, $0.03 cached input and $2.50 output.
- Gemini 3.8 Flash: $0.75 input, $0.075 cached input and $3.75 output.

Estimated costs include thinking tokens and cached input discounts.

### Exercise 4 – Deployment and Readiness

| Date | Tool | Input tokens | Output tokens | Credits | List-price cost |
|---|---|---:|---:|---|---:|
| 2026-12-29 | Gemini CLI (00:14) | 4,283,606 | 13,970 | | $0.68045 |
| 2026-12-29 | Gemini CLI (00:44) | 4,029,358 | 13,662 | | $0.85158 |
| 2026-12-29 | Gemini CLI (01:19) | 1,616,173 | 7,306 | | $0.14753 |
| 2026-12-29 | Gemini CLI (02:38) | 7,821,042 | 13,153 | | $0.55717 |
| 2026-12-29 | Gemini CLI (03:16) | 103,037 | 1,272 | | $0.01776 |
| 2026-12-29 | Gemini CLI (03:48) | 880,099 | 3,164 | | $0.08587 |
| 2026-12-29 | Gemini CLI (04:05) | N/A | N/A | | N/A |

### Exercise 4 pricing

Usage was recovered from Gemini CLI session logs.
The last session contained no recorded token usage.

Google AI Studio standard pricing, checked on 29 December 2026.
https://aistudio.google.com/docs/pricing

Prices per million tokens in USD:
- Gemini 3.5 Flash-Lite: $0.30 input, $0.03 cached input, $2.50 output.
- Gemini 3.8 Flash: $0.75 input, $0.075 cached input, $3.75 output.
- Gemini 3.1 Pro Preview Custom Tools: $2.00 input, $0.20 cached input, $12.00 output, assuming individual prompts of up to 200k tokens.

Estimated costs include thinking tokens and cached input discounts.
Total estimated Gemini CLI list-price cost: $2.34036.