# Progress

## Phases

- [x] **Phase 0 — Scaffold** (confirmed on iPhone and committed 2026-12-14)
- [x] **Phase 1 — Data + manual entry** (built 2026-12-14; waiting for phone test + commit)
- [ ] Phase 2 — Scheduler + Today + Review
- [ ] Phase 3 — PDF upload + AI extraction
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
- **Database code checked outside the phone:** the migration and every query were run against Node's built-in SQLite in a throwaway script (not part of the repo). Jest can't run them because expo-sqlite is a native module.

## Known issues

- None known. Phase 1 has not been tried on a real device yet.
- Readiness % and the Notes section on the course screen come in Phases 2 and 3.

## Next steps

1. Confirm Phase 1 on the iPhone (checklist in chat), then commit.
2. Phase 2: scheduler module + unit tests, Today screen, Review flow, readiness %, dev "override today".
