# Recall Planner

An iPhone/iPad study app for material you need to **explain**, not just memorize. It turns lecture PDFs into learning objectives, and plans what to review each day around your exam dates.

**Status:** working prototype, still in development. See [what's unfinished](#whats-unfinished).

## The problem

Flashcards work well for facts, but much of advanced coursework is about explaining processes. This project started with a student pursuing advanced studies in medicine who liked the Feynman method (explain it as if you were teaching it) and was practicing it in Claude chat. That helped, but it was hard to organize, and there was no good way to track what she could actually explain or what to revisit before an exam.

## How it works

1. Create a course and its exams.
2. Upload a PDF of notes, or a professor's list of objectives. Claude turns it into objectives, which you check and edit before saving.
3. Each day, the app lists what to review and roughly how long it will take.
4. Explain each objective from memory, then rate yourself from 1 (Couldn't recall) to 4 (Could teach it). You can note what you missed for next time.

There is also a 7-day forecast, a breakdown of readiness for each exam, and a "review more" option for days when you finish early.

## Architecture

```
iPhone app (Expo / React Native)
  ├─ SQLite: courses, exams, objectives, reviews
  ├─ Scheduler: pure TypeScript functions
  └─ PDF upload ──► Supabase Edge Function ──► Claude API
```

Only PDF extraction needs the network. It sends the PDF, the course name, any context you type and the course's existing objectives. Ratings, exam dates and personal notes stay on the phone.

## Key decisions

| Decision | Why | Tradeoff |
| --- | --- | --- |
| Exam-aware scheduler instead of a general spaced-repetition algorithm | Exams are mostly 2–4 weeks away, and general algorithms don't plan around a deadline | Doesn't adapt to an individual's memory |
| Gaps of at most a third of the time left, and up to 28 days after repeated top ratings | More reviews before an exam, without weekly repeats for a cumulative final | Slightly fuller days before exams |
| Whole PDF sent to Claude instead of extracted text | Claude also sees page images, which handwriting and diagrams need | More tokens, and long files can time out |
| One request with structured outputs instead of an agent | Cheaper, faster and more predictable | Some near-repeats get through, so results are reviewed before saving |
| Existing objectives sent with each PDF | Avoids repeats across documents in a course | Slightly longer requests |
| Self-rating instead of AI grading | Free, quick and works offline | Only as accurate as the student's own judgement |
| Data stored on the device | Private, offline and no login | No sync or backup |

More detail is in [PROGRESS.md](PROGRESS.md), and the original spec is in [task.md](task.md).

## Running it

You need Node 22.5 or later and an iPhone or iPad with a version of Expo Go that supports SDK 58.

```
npm install
npx expo start
```

Scan the QR code with the phone. Everything except PDF extraction works without further setup. For extraction you need your own Supabase project and Anthropic API key: follow [docs/supabase-setup.md](docs/supabase-setup.md).

```
npm test
npm run typecheck
```

The tests cover the scheduler (including multi-day simulations), the app's SQL, and the checks on Claude's replies.

## What's unfinished

- PDF extraction has been tested live with small typed PDFs only. Uploading from a phone, handwriting and large files are still to be tested.
- Daily reminders are not built yet.
- The extraction function is protected by a single shared secret, which is only suitable for personal use. Per-user sign-in and limits are needed before sharing the app.
- It has not been measured whether the app improves study results.

## How it was built

Built with [Claude Code](https://claude.com/claude-code), which wrote most of the code. I set the goals and requirements, tested it on a phone, and made the product and scheduling decisions.
