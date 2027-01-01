# Progress

## Phases

- [x] **Phase 0 — Scaffold** (confirmed on iPhone and committed 2026-12-14)
- [x] **Phase 1 — Data + manual entry** (confirmed on iPhone and committed 2026-12-14)
- [x] **Phase 2 — Scheduler + Today + Review** (confirmed on iPhone and committed 2026-12-14)
- [ ] **Phase 3 — PDF upload + AI extraction** (built and deployed; upload from a phone still to be tested)
- [ ] Phase 4 — Notifications
- [ ] Phase 5 — TestFlight (only after Apple Developer account is approved)

## Decisions

### Phase 0
- **Expo SDK 58** (matches the installed Expo Go). Created with `create-expo-app --template default@sdk-58`. React Native 0.88, React 19.3, TypeScript 6.
- **Bundle identifier:** `com.arnav.recallplanner`. It becomes permanent once the app is created in App Store Connect (Phase 5).
- **Routes live in `src/app/`** (SDK 58 template default). Root `Stack` → `(tabs)` group with Today / Courses / Settings.
- **Tabs use the JavaScript tab bar** (`expo-router/js-tabs`) rather than the template's `NativeTabs`: each tab gets a header for free and the options are simpler. In SDK 58 `Stack` and `Tabs` are imported from `expo-router/stack` and `expo-router/js-tabs`, not from `expo-router`.
- **Tab icons** are SF Symbols via `expo-symbols` (already in the template, iOS only, which is fine since Android is out of scope).
- **Light mode only** for now (`userInterfaceStyle: "light"`), so plain built-in components need no theming code.
- **Template demo removed:** demo screens/components/images, `reset-project` script, web config, Expo's `LICENSE`/`README`. Unused template dependencies (e.g. `react-native-web`, `expo-image`) were left installed; they're harmless in Expo Go.
- **Jest:** `jest-expo` preset, with a `moduleNameMapper` so tests can use the `@/` import alias.
- **Expo account:** the PC must be logged in (`npx expo login`) with the same account as Expo Go.

### Phase 1
- **Whole schema created in migration 1** (`src/db/migrations.ts`), including tables used by later phases (notes, reviews, settings + default settings), so later phases don't need a migration just to add them.
- **All SQL lives in `src/db/queries.ts`**; screens call those functions with the database from `useSQLiteContext()`.
- **Screens reload their data whenever they come into view** (`src/hooks/useFocusLoad.ts`), so lists are fresh after an edit without any shared state.
- **Exam date is chosen from a calendar** that opens under the date box (`src/components/DateField.tsx`). Uses `@react-native-community/datetimepicker` (added on request 2026-12-14; included in Expo Go, so no development build needed).
- **Deleting an exam keeps its objectives** (only the links go). **Deleting a note** (Phase 3) will keep its objectives too (`note_id` set to NULL). Deleting a course deletes everything under it.
- **New manual objectives start with no exams ticked.** "Save and add another" keeps the ticked exams for the next one.
- **`src/scheduler/dates.ts` started early** (day arithmetic, validation, display format) because exam dates need validating; its DST/boundary tests are already in place for Phase 2.

### Phase 2
- **Scheduler is pure** (`src/scheduler/`: `dates.ts`, `review.ts`, `plan.ts`, `types.ts`). `src/db/schedule.ts` is the only bridge to SQLite; `src/db/settings.ts` has `getToday()`, the one place "today" comes from.
- **DEVIATION from task.md, needs sign-off — extra tie-break.** task.md's sort order (priority, exam date, rating, id) cannot pass its own required simulation test: when more is due than fits in a day, the lowest ids win every day, so in the 30-objective simulation objectives 16–30 never got a review on examDate − 1 or − 2. Added "longest-unreviewed first" between rating and id. Nothing else in the order changed.
- **ADDITION to task.md, needs sign-off — the plan knows what was already done today.** task.md's algorithm has no memory within a day, so reopening Today after finishing would hand out a fresh quota of new objectives and a fresh 45 minutes, endlessly. `buildPlan` takes an optional `reviewedToday` list (from the reviews table): minutes already spent count against the cap and new objectives already started count against the quota. Future-day plans (notifications, Phase 4) pass nothing.
- **"Stop when the next item would exceed the cap" is literal:** it stops at the first item that doesn't fit, it doesn't skip ahead to a smaller one.
- **Behind-schedule warning is literal** too: cumulative work for this exam and all earlier ones vs. days left × cap. Exams happening today are excluded.
- **Exam names on Today/Review include the course** ("Cardiology – Midterm") so same-named exams can be told apart.
- **Review order** is grouped by exam (nearest first), priority order within each exam. The list is fixed when a session starts.
- **Reminder time setting is not on the Settings screen yet**; it arrives with notifications in Phase 4 (the default is already stored).
- **Database tests** (`src/db/__tests__/db.test.ts`) run the app's real SQL against Node's built-in SQLite through a small adapter (`src/db/testing/testDb.ts`). Needs Node 22.5+ (22.20 installed); prints a harmless "ExperimentalWarning: SQLite".
- **Type check:** use `npm run typecheck`. It first regenerates the router's route types, which otherwise only refresh while the dev server runs (plain `npx tsc --noEmit` can report a false error right after a new screen is added).

### Phase 2 additions (requested 2026-12-14 after the first phone test)
- **Review more:** when today's plan is finished, Today offers the next planned day's work early (`buildAheadPlan`). It can be repeated to keep moving forward; objectives already reviewed today are never offered again. Reviews are saved with today's real date.
- **The daily limit stays a limit, not a target.** Raising it only adds work when something was cut off by it; it does not pull in extra new objectives by itself (the per-exam daily quota spreads those out). "Review more" is the way to do extra. Open question for the user: fill up to the limit automatically instead?
- **Next 7 days** on the Today screen (`forecastDays`): an estimate that assumes each day's plan is finished, rated objectives keep their rating, and new ones get a 3. Recalculated every time Today comes into view.
- **Exam screen** (`src/app/exam/[id].tsx`): tapping an exam now opens a breakdown (count at each rating, bar, objectives weakest first); editing the exam moved to a button there. Headline is "X of Y at Could teach it" plus both "All 4s %" and "Rated 3 or 4 %".
- **Readiness definition unchanged for now:** the course list and the scheduler still use task.md's "rated 3 or 4". The user described ready as "all 4s". Open question: switch the definition (and the scheduler's target) to 4?
- **"What I missed" note** per objective (migration 2: `objectives.recall_note`). Written on the Review screen after "I've recalled it" (so it can't give the answer away), saved with the rating, shown again at the next review, on the exam screen, and editable on the objective screen. One note per objective, not a history. This replaces task.md's "no explanations stored".

### Phase 3
- **Edge Function** in `supabase/functions/extract-objectives/`: `index.ts` (Deno; request handling and the Claude call) and `logic.ts` (prompt, output schema, validation, PDF checks; plain TypeScript, unit tested from `src/api/__tests__/extractLogic.test.ts`). Setup and deploy steps: `docs/supabase-setup.md`.
- **Checked against current docs (2026-12-14):** model IDs `claude-haiku-5-5` (default) and `claude-sonnet-5-5`; PDFs go in a base64 `document` block before the text; the API allows 600 pages / 128 MB for these 1M-context models, so the 20 MB / 100 page limits are this app's own (task.md's "100 pages" was the old API limit).
- **Uses the official Anthropic SDK** (`npm:@anthropic-ai/sdk`) with streaming, and **structured outputs** (`output_config.format`) so the reply is constrained to the JSON shape. The reply is still validated before returning.
- **No prompt caching:** the static system prompt is about 500 tokens, right at the 512-token minimum for these models, so it would not cache or would save a fraction of a cent. Not padded, as task.md asks.
- **Thinking/effort left at the model defaults**, so the same code works for Haiku and Sonnet. Thinking tokens are billed as output and show up in the logged `output_tokens`.
- **Supabase limits (docs, 2026-12-14):** 150 s before a response must start, 150 s wall clock on Free (400 s Pro), 256 MB memory, 2 s CPU. No documented request-size limit. The function gives up on Claude after 140 s and returns a "split this PDF" error. This time limit is more likely to bite than the page limit.
- **Page limit check is an estimate:** counts `/Type /Page` markers; PDFs that compress them can't be counted up front.
- **JWT verification is off** for the function (no user accounts); it checks `x-app-secret` itself.
- **Upload** uses `expo/fetch` with a `File` from `expo-file-system` in `FormData` (the documented SDK 58 way), so the PDF is not loaded into JS memory.
- **Low-confidence objectives are highlighted** on the review screen; the confidence is not stored.
- **Deleting a note** asks whether to keep or delete its objectives.

### Phase 3 additions (requested 2026-12-25)
- **No repeats across documents:** the app sends the course's existing objectives (id + text) with each PDF. Claude leaves out ones that test the same thing and returns their ids in `already_covered`; `parseExtraction` in `logic.ts` also drops exact repeats itself. All in the one request, no tool call.
- **Repeated objectives still get the new exams:** the upload screen lists them under "Already in this course" (each can be unticked), and saving links them to the ticked exams. Ratings and existing links are kept. Migration 3 adds `note_shared_objectives` to remember them.
- **Tag a whole document to exams:** tapping a document on the course screen opens `src/app/note/[id].tsx`. Ticking an exam links every objective in the document; unticking unlinks them all, including ones shared with another document.
- **Deleting a document with its objectives** keeps any objective another document also covers.
- **Professor's objective lists** keep their original wording (rule in `SYSTEM_PROMPT`).
- **Secrets are trimmed** in the function, because pasting into a dashboard can add a line break.
- **Objectives must not give away the answer** (rule in `SYSTEM_PROMPT`, added after a live test showed some that did).

### Scheduler change (requested 2027-01-01)
- **Exam cap is a third of the days left**, not half as in task.md (user's choice: more reviews before each exam). `EXAM_FRACTION` in `src/scheduler/review.ts`.
- **Repeated 4s lengthen the gap:** 7, 14, then 28 days at most (`MAX_INTERVAL_DAYS`), for cumulative finals. It doubles the gap actually remembered rather than counting 4s, so 4s on neighbouring days before a midterm don't add up to a 28-day gap. Any lower rating resets it. The exam cap still applies.
- **Existing due dates are not recalculated;** each objective picks up the new rule at its next review.
- **FSRS (Anki's algorithm) considered and put off:** it doesn't know about exam dates, and most exams are 2-4 weeks away. Revisit after a semester of review history.

## Before anyone else can install the app

- Replace the shared app secret with per-user sign-in, and add per-user daily limits in the function.

## Known issues

- Not tested yet: PDF upload from a phone, handwritten notes, large files. Live tests so far used two small typed PDFs.
- Near-repeats with different wording can get through when several documents overlap; the review screen is where they get caught.
- Server-side bundling (`--use-api`) has a 5 MB limit; if a deploy ever exceeds it, switch the function to a plain `fetch` call.
- Changing an objective's exam links does not recalculate its `next_due`; it is corrected at its next review.
- Lint is not set up.

## Next steps

1. Upload a real handwritten PDF from the phone (course > Notes > Add PDF) to finish Phase 3.
2. Phase 4: daily local notification with the morning summary; reminder time on the Settings screen.

Private working notes are in `NOTES.private.md`, which is not in git.
