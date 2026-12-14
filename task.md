# Task: Build "Recall Planner" — exam-aware active-recall study app (prototype)

> **For Claude Code:** read this whole file first, then do **one phase at a time** (see "Build phases"). Start at the first phase not marked done in `PROGRESS.md` (create it if missing). Stop at the end of each phase and wait for me.

## What we're building

A phone/iPad app for students (first user: a med student) that:

1. Lets the user create **courses** and **exams** (with dates).
2. Lets the user **upload PDF notes or a syllabus** (typed or handwritten on iPad). An AI call turns them into a list of **learning objectives**, which the user can edit and link to the exams that cover them.
3. Every morning, tells the user **what to review today** and **how long it'll take**, based on today's date, upcoming exam dates, and the user's current self-rated understanding of each objective.
4. During review, the user reads an objective, actively recalls/explains it in their head or on paper, then **self-grades 1–4**. No AI grading, no recordings, no explanations stored.

Keep it simple. This is a prototype to test the core loop with real coursework.

## Developer constraints (important)

- I develop on **Windows** (PowerShell). No Mac, no iOS Simulator. Give commands that work in PowerShell; don't add bash-only npm scripts.
- I test on a **physical iPhone/iPad via Expo Go** (Phases 0–4), then via **EAS Build → TestFlight** (Phase 5, after my Apple Developer account is approved).
- Only use libraries that work in **Expo Go**. If something requires a development build, tell me before adding it.
- I'm not an experienced mobile dev: explain any command I need to run manually, and keep the code readable.

### Expo SDK version — check this first
The App Store version of Expo Go only runs **one** SDK version at a time, and it moves to new SDKs a few weeks after each release. Before scaffolding:
- Ask me which SDK my installed Expo Go supports (shown in Expo Go), and create the project on **that** SDK (e.g. `npx create-expo-app@latest --template default@sdk-XX`). Don't just take the newest SDK.
- If Expo Go updates to a newer SDK partway through the project and the app stops opening, stop and tell me. The options are upgrading (`npx expo install expo@^XX --fix`, following the migration guide) or switching to a development build (needs the Apple account).

## Tech stack

- **Expo + React Native + TypeScript** (SDK chosen as above)
- **expo-router** for navigation (tabs: Today, Courses, Settings)
- **expo-sqlite** for all local data (no account/login in the prototype)
- **expo-document-picker** for selecting PDFs
- **expo-file-system** only if needed to read the picked file for upload
- **expo-notifications** for the daily morning reminder (**local** notifications only; these work in Expo Go)
- **Supabase Edge Function** (Deno/TypeScript) as a tiny backend that receives a PDF and calls the **Claude API**, so the API key never ships inside the app
- **Jest** (via `jest-expo`) for unit tests of the scheduling logic
- No date library: write small helpers in `src/scheduler/dates.ts`.

## App config (set in Phase 0)

- `name`: "Recall Planner". `ios.bundleIdentifier`: ask me (e.g. `com.<myname>.recallplanner`). It can't be changed once the app exists in App Store Connect.
- `ios.supportsTablet: true` (she uses an iPad).
- `ios.infoPlist.ITSAppUsesNonExemptEncryption: false` (skips the export-compliance question on every TestFlight upload).
- Portrait + landscape allowed. Layouts must look OK on iPad (max content width ~700pt, centered).

## Data model (SQLite)

Turn on `PRAGMA foreign_keys = ON`. Do migrations with `PRAGMA user_version`, one numbered migration per schema change. Deleting a course cascades to its exams, notes, objectives and links.

```
courses(id, name, created_at)
exams(id, course_id, name, date /* YYYY-MM-DD */, created_at)
notes(id, course_id, title, source_filename, page_count NULLABLE, created_at)
objectives(
  id, course_id, note_id NULLABLE,
  text,                    -- the learning objective, one sentence
  source_page NULLABLE,
  rating INTEGER,          -- 0 = not yet reviewed, 1–4 = self-graded understanding
  last_reviewed NULLABLE,  -- YYYY-MM-DD
  next_due NULLABLE,       -- YYYY-MM-DD; NULL only while rating = 0
  created_at
)
objective_exams(objective_id, exam_id)   -- many-to-many, PK(objective_id, exam_id)
reviews(id, objective_id, rating, reviewed_on /* YYYY-MM-DD */, created_at)  -- append-only log
settings(key, value)
  -- daily_minutes_cap (default 45), reminder_time (default "07:30"),
  -- dev_today_override (default empty; YYYY-MM-DD when set)
```

When notes are linked to an exam, all objectives from those notes are linked to that exam by default; the user can adjust per objective. `page_count` = highest `source_page` returned by extraction (no PDF library needed).

## Scheduling algorithm (pure TypeScript module, fully unit tested)

Put this in `src/scheduler/` as **pure functions** that take `today` (a `YYYY-MM-DD` string) and plain data as parameters. They never read the clock or the database. This is the heart of the app, so test it thoroughly.

**Dates:** all dates are local calendar dates stored as `YYYY-MM-DD`. Do day arithmetic on those strings (e.g. convert to a UTC day number), never on local `Date` times, so daylight-saving changes can't cause off-by-one bugs. The app gets "today" from one function: `dev_today_override` if set, else the device's local date.

**Target:** by each exam date, every linked objective should be rated **≥ 3** and reviewed within the **last 2 days** before the exam.

**Definitions**
- `examFor(objective)` = the nearest linked exam with `date ≥ today`. Objectives with no such exam are left out of daily plans.
- `daysLeft` = days from today until that exam (exam day = 0).
- **Exam day:** objectives whose `examFor` is today are left out of the plan. The Today screen shows "Exam today: <name>" instead.

**After a review (user rates 1–4):**
- Base interval by rating: `1 → 1 day`, `2 → 2 days`, `3 → 4 days`, `4 → 7 days`.
- Cap: `interval = min(base, max(1, floor(daysLeft / 2)))`.
- Final-review guarantee: if `today + interval > examDate − 1`, set `next_due = examDate − 1`.
- If today is already ≥ `examDate − 1`, set `next_due = examDate + 1` (no more reviews before this exam; it comes back for a later linked exam if there is one, otherwise it drops out).
- Save `rating`, `last_reviewed = today`, `next_due`, and insert a `reviews` row. Save each rating immediately; the user can quit a review session at any time.

**New (unrated) objectives:**
- An unrated objective counts toward its `examFor` exam only.
- Per exam, every day: `newPerDay = ceil(unratedCount / max(1, daysLeft − 2))`, using the **current** unrated count, so the quota corrects itself if days are skipped.
- Introduce in a stable order: `created_at`, then `source_page`, then `id` (keeps note order).

**Building today's plan:**
1. Candidates = rated objectives with `next_due ≤ today` + each exam's new-objective quota.
2. Priority score = `(5 − rating) × urgency`, where `urgency = 1 / (daysLeft + 1)` and unrated counts as rating 0.
3. Time estimate per objective: unrated 6 min, rating 1 → 5, 2 → 4, 3 → 3, 4 → 2.
4. Sort by priority (desc), breaking ties by exam date (asc), then rating (asc), then id (asc), so results are deterministic.
5. Take items in that order until the next item would push the total over `daily_minutes_cap`, then stop. Always include at least the first item.
6. Leftover due items keep `next_due ≤ today`, so they roll over to tomorrow automatically (nothing is written). Leftover new items simply stay unrated.
7. Return: objectives grouped by exam (exams sorted by date), total estimated minutes, and a **behind-schedule warning** per exam (below).

**Behind-schedule warning:** for each upcoming exam E (sorted by date), estimate remaining work = sum over objectives whose `examFor` is E or an earlier exam, of `timeEstimate × reviewsNeeded`, where `reviewsNeeded` = 2 if rating is 0–2, otherwise 1. Warn if that is more than `daysLeft(E) × daily_minutes_cap`. Counting earlier exams too means two exams in the same week share the same minutes.

**Exam readiness:** % of all objectives linked to the exam with rating ≥ 3 (unrated counts as not ready). Show "—" if the exam has no objectives.

**Required unit tests (at minimum):**
- Interval capping as the exam approaches.
- Final review lands on examDate − 1; reviewing on examDate − 1 sets next_due to examDate + 1.
- New objectives are spread across days, not all on day 1, and all are introduced by examDate − 2.
- Daily cap is respected and overflow rolls over to the next day.
- Objective linked to two exams uses the nearest one, then switches to the later one after the first exam.
- Past exams are ignored; exam-day objectives are left out.
- Behind-schedule warning triggers correctly, including two exams close together.
- Date helpers across a daylight-saving change and month/year boundaries.
- A multi-day simulation: 30 objectives, exam in 14 days, always rating 3. Every objective reaches rating ≥ 3 and is reviewed on examDate − 1 or examDate − 2.

## AI extraction (Supabase Edge Function)

Endpoint: `POST /functions/v1/extract-objectives`, **multipart/form-data** with the PDF file plus `courseName` and optional `context` (e.g. "Med school, cardiology block"). Multipart lets the app upload the file straight from its URI, with no huge base64 string in JS memory. The function base64-encodes the PDF server-side.

- Send the PDF to the Claude Messages API as a `document` content block (`source.type: "base64"`, `media_type: "application/pdf"`). The API reads both the text layer and page images, so handwriting works.
- Model comes from the env var `CLAUDE_MODEL` (start with the current Haiku model; we'll compare with Sonnet). API key from the `ANTHROPIC_API_KEY` secret. **Check Anthropic's docs (platform.claude.com/docs) for current model IDs, PDF limits and request format. Don't guess.** At time of writing: max 100 pages per request for models under a 1M-token context window, and roughly 1.5–3k tokens per page.
- Prompt must:
  - Use the course name/context to interpret abbreviations and medical shorthand.
  - Return **only JSON**: `{ "objectives": [ { "text": string, "source_page": number, "confidence": "high" | "medium" | "low" } ] }`.
  - Write each objective as one clear, testable sentence (e.g. "Explain how increased heart rate reduces diastolic filling time").
  - Describe what diagrams teach rather than ignoring them.
  - Mark illegible content as low confidence rather than guessing.
  - Avoid near-duplicate objectives.
- Keep the system prompt static so prompt caching can be enabled. If it's shorter than the model's minimum cacheable length, skip caching and don't pad it.
- Validate the JSON (shape + types) before returning; return a clear error message if parsing fails.
- Limits: max file size 20 MB and max 100 pages. Also check Supabase's current request-size and timeout limits for Edge Functions and tell me if they're lower. Return a friendly error ("Split this PDF into smaller parts").
- Shared-secret header (`x-app-secret`) checked against a Supabase secret. Note: this secret ships inside the app (`EXPO_PUBLIC_…`), so it only stops casual abuse. My real protection is the spend limit I set in the Anthropic Console.
- Log token usage (input/output) per request to the function logs so I can estimate cost.
- **Windows:** I don't have Docker. Deploy with `npx supabase functions deploy extract-objectives` (it falls back to API-based deploy without Docker). Skip `functions serve`; test the deployed function with a PowerShell `curl.exe` command you give me.

In the app, after extraction: show an editable list (edit text, delete, add, low-confidence items highlighted), then let the user pick which exam(s) the note covers before saving. Show a loading state (extraction can take 30+ seconds) and keep the picked file so the user can retry after an error.

## Screens

1. **Today** (home): the day's plan grouped by exam, total minutes, "Start review" button, behind-schedule warnings, "Exam today" banners. Empty states: "No courses yet → add one" / "Nothing due today 🎉".
2. **Review**: one objective at a time → "I've recalled it" → rate 1–4 (labels: 1 Couldn't recall · 2 Shaky · 3 Mostly solid · 4 Could teach it) → next. Big tap targets. Show progress (3 / 9).
3. **Courses**: list → course detail (exams with dates + readiness %, notes, objectives).
4. **Add/Edit exam**, **Add notes** (upload → extraction → edit → link to exams), **Add/Edit objective manually** (including which exams it's linked to).
5. **Settings**: daily minutes cap, reminder time, and a hidden **Developer** section (shown after tapping the version label 5×) with "Override today" and "Reset database".

Plain, clean UI using built-in React Native components. No UI library, no custom design work yet.

## Notifications

- Daily local notification at `reminder_time`, e.g. "Today: 9 objectives, ~35 min — Cardio exam Fri, Renal Dec 12."
- Content is computed locally, so on every app open (and after any rating or settings change) cancel and reschedule the next 7 days as 7 one-off date-triggered notifications. Compute each day's plan with the scheduler using the current data.
- Skip days with nothing due. Ask for notification permission the first time the user saves a reminder time, not on first launch.
- Tapping the notification opens the Today screen.

## Build phases — stop after each one so I can test on my phone

**Phase 0 — Scaffold**
Expo (SDK matching my Expo Go) + TypeScript + expo-router + expo-sqlite + Jest, app config as above, `git init` with a sensible `.gitignore`. Tell me how to start it (`npx expo start`, and `--tunnel` if my phone can't connect on Wi-Fi).
✅ I can scan the QR code and see the app with placeholder tabs on my iPhone.

**Phase 1 — Data + manual entry**
DB schema + migrations, courses, exams, manual objectives, link objectives to exams, delete/edit.
✅ I can create a course, two exams, and ten objectives by hand, and they persist after force-closing the app.

**Phase 2 — Scheduler + Today + Review**
Scheduler module with all unit tests passing, Today screen, Review flow, readiness %, dev "override today" setting.
✅ `npm test` passes. Rating objectives changes tomorrow's plan as expected when I override "today".

**Phase 3 — PDF upload + AI extraction**
Edge Function, upload flow, editable results, link to exams. Include step-by-step Supabase setup + deploy instructions for me (create project, link CLI, set secrets, deploy, test with curl).
✅ I upload one of her real handwritten PDFs and get a sensible, editable objective list. Usage is logged so I can compare Haiku vs Sonnet cost.

**Phase 4 — Notifications**
✅ I receive the morning summary on my phone in Expo Go (test with a reminder time 2 minutes from now).

**Phase 5 — TestFlight** *(only after I confirm my Apple Developer account is approved)*
Add `eas.json` (development / preview / production profiles, production with `autoIncrement`), then walk me through `eas build -p ios --profile production` and `eas submit -p ios` step by step, including what to answer at each prompt. Production builds need the Supabase URL + app secret as EAS environment variables, because `.env` isn't uploaded.
✅ The app is installed on her iPad via TestFlight.

## Working rules for Claude Code

- Work one phase at a time. At the end of each phase: run `npm test` and `npx tsc --noEmit`, summarize what changed, list exactly what I should test on my phone, then wait.
- At the end of each phase, propose a git commit message; commit once I confirm it works.
- Keep `PROGRESS.md` updated with completed phases, known issues, decisions made, and next steps.
- Never commit secrets. Use `.env` (gitignored) and Supabase secrets; provide a `.env.example`.
- Ask before adding any dependency that isn't listed above. Use `npx expo install <pkg>` (not plain `npm install`) for Expo/React Native packages so versions match the SDK.
- Prefer simple, readable code over clever abstractions. Short comments explaining *why* are welcome, since I'm learning.
- If anything in this file is ambiguous or contradicts what you find in current docs, ask me instead of guessing.

## Out of scope for now

Accounts/login, syncing between devices, AI grading, recordings, Android, payments, university/admin features, duplicate-page detection, Batch API.
