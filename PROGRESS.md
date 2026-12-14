# Progress

## Phases

- [x] **Phase 0 — Scaffold** (built 2026-12-14; waiting for phone test + commit)
- [ ] Phase 1 — Data + manual entry
- [ ] Phase 2 — Scheduler + Today + Review
- [ ] Phase 3 — PDF upload + AI extraction
- [ ] Phase 4 — Notifications
- [ ] Phase 5 — TestFlight (only after Apple Developer account is approved)

## Decisions

- **Expo SDK 58** (matches the installed Expo Go). Created with `create-expo-app --template default@sdk-58`. React Native 0.88, React 19.3, TypeScript 6.
- **Bundle identifier:** `com.arnav.recallplanner`. It becomes permanent once the app is created in App Store Connect (Phase 5).
- **Routes live in `src/app/`** (SDK 58 template default). Root `Stack` → `(tabs)` group with Today / Courses / Settings.
- **Tabs use the JavaScript tab bar** (`expo-router/js-tabs`) rather than the template's `NativeTabs`: each tab gets a header for free and the options are simpler. In SDK 58 `Stack` and `Tabs` are imported from `expo-router/stack` and `expo-router/js-tabs`, not from `expo-router`.
- **Tab icons** are SF Symbols via `expo-symbols` (already in the template, iOS only, which is fine since Android is out of scope).
- **Light mode only** for now (`userInterfaceStyle: "light"`), so plain built-in components need no theming code.
- **Template demo removed:** demo screens/components/images, `reset-project` script, web config, Expo's `LICENSE`/`README`. Unused template dependencies (e.g. `react-native-web`, `expo-image`) were left installed; they're harmless in Expo Go.
- **Jest:** `jest-expo` preset, with a `moduleNameMapper` so tests can use the `@/` import alias.

## Known issues

- None yet. Phase 0 has not been opened on a real device yet.

## Next steps

1. Confirm Phase 0 on the iPhone (QR code → three placeholder tabs), then commit.
2. Phase 1: SQLite schema + migrations, courses, exams, manual objectives.
