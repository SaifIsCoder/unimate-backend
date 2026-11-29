# API

## Student summaries

Both endpoints require a student bearer token. The authenticated user determines the student profile. Requests without a valid token return `401`, and other roles return `403`. Successful responses use `Cache-Control: private, no-store`.

| Endpoint | Fields in the `{ "success": true, "data": ... }` envelope |
| --- | --- |
| `GET /api/v1/ai/briefing` | `briefContent` remains the daily briefing string. `sections` contains separate `schedule`, `tasks`, `grades`, and `attendance` summaries. Grades and attendance are `null` when there are no records to summarize. |
| `GET /api/v1/ai/announcements/summary` | `summary` remains a string. `hasData` is `false` when there are no recent visible announcements. |

Both endpoints include `source`. The value `"gemini"` means Gemini chose which verified fact or announcement to emphasize. The value `"rules"` means the server used its rules. The server builds the visible text from the student's records in both cases.

The briefing uses the same UTC date key and timetable resolver as `GET /api/v1/schedules/my/today`. It omits cancellations and includes rescheduled and extra classes at their effective timetable times. The announcement summary considers up to 20 recent feed items from the last 48 hours. It uses the same department, active offering, and semester rules as the default student feed.

## Gemini configuration

Set `GEMINI_API_KEY` and `GEMINI_MODEL` on the backend to enable Gemini. The model must support JSON responses and be available to the configured key. Outbound HTTPS needs access to `generativelanguage.googleapis.com`. A request timeout, provider error, or invalid response triggers the rule-based fallback.

## GPA projection

`POST /api/v1/ai/grades/projection` returns `currentCgpa`, `remainingCredits`, `requiredGpa`, and `strategicAdvice` along with the existing comparison fields. Unavailable metrics are `null`. A required GPA needs recorded grades and the student's program credit requirement. The current schema does not supply a program credit requirement.
