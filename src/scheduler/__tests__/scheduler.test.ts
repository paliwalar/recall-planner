import { addDays, daysBetween } from '../dates';
import { buildAheadPlan, buildPlan, estimateMinutes, examReadiness, forecastDays, newPerDay } from '../plan';
import { examFor, nextDueAfterReview } from '../review';
import type { Plan, SchedulerExam, SchedulerObjective } from '../types';

const TODAY = '2026-03-01';

function exam(id: number, date: string): SchedulerExam {
  return { id, name: `Exam ${id}`, date };
}

function objective(id: number, overrides: Partial<SchedulerObjective> = {}): SchedulerObjective {
  return {
    id,
    text: `Objective ${id}`,
    rating: 0,
    lastReviewed: null,
    nextDue: null,
    createdAt: '2026-02-01T10:00:00.000Z',
    sourcePage: null,
    examIds: [1],
    ...overrides,
  };
}

function newObjectives(count: number, overrides: Partial<SchedulerObjective> = {}): SchedulerObjective[] {
  return Array.from({ length: count }, (_, i) => objective(i + 1, overrides));
}

function ids(plan: Plan): number[] {
  return plan.items.map((item) => item.objective.id);
}

/** Pretends the user reviews everything in a plan, giving each objective `rating`. */
function reviewAll(plan: Plan, today: string, rating: number): void {
  for (const item of plan.items) {
    item.objective.nextDue = nextDueAfterReview(rating, today, item.exam.date, item.objective);
    item.objective.rating = rating;
    item.objective.lastReviewed = today;
  }
}

describe('nextDueAfterReview', () => {
  it('uses the base interval when the exam is far away', () => {
    const farExam = addDays(TODAY, 60);
    expect(nextDueAfterReview(1, TODAY, farExam)).toBe('2026-03-02');
    expect(nextDueAfterReview(2, TODAY, farExam)).toBe('2026-03-03');
    expect(nextDueAfterReview(3, TODAY, farExam)).toBe('2026-03-05');
    expect(nextDueAfterReview(4, TODAY, farExam)).toBe('2026-03-08');
  });

  it('caps the interval at a third of the days left as the exam approaches', () => {
    // 14 days left → at most 4 days
    expect(nextDueAfterReview(4, TODAY, addDays(TODAY, 14))).toBe(addDays(TODAY, 4));
    // 10 days left → at most 3 days
    expect(nextDueAfterReview(4, TODAY, addDays(TODAY, 10))).toBe(addDays(TODAY, 3));
    // 6 days left → at most 2 days
    expect(nextDueAfterReview(4, TODAY, addDays(TODAY, 6))).toBe(addDays(TODAY, 2));
    expect(nextDueAfterReview(3, TODAY, addDays(TODAY, 6))).toBe(addDays(TODAY, 2));
    // 5 days left → 1 day
    expect(nextDueAfterReview(3, TODAY, addDays(TODAY, 5))).toBe(addDays(TODAY, 1));
    // 3 days left → 1 day
    expect(nextDueAfterReview(4, TODAY, addDays(TODAY, 3))).toBe(addDays(TODAY, 1));
    // a low rating is not lengthened by the cap
    expect(nextDueAfterReview(1, TODAY, addDays(TODAY, 10))).toBe(addDays(TODAY, 1));
  });

  it('lands the final review on the day before the exam', () => {
    const examDate = addDays(TODAY, 2);
    for (const rating of [1, 2, 3, 4]) {
      expect(nextDueAfterReview(rating, TODAY, examDate)).toBe(addDays(examDate, -1));
    }
  });

  it('never schedules a review on or after exam day while the exam is still ahead', () => {
    for (let daysLeft = 2; daysLeft <= 40; daysLeft++) {
      const examDate = addDays(TODAY, daysLeft);
      for (const rating of [1, 2, 3, 4]) {
        const due = nextDueAfterReview(rating, TODAY, examDate);
        expect(due > TODAY).toBe(true);
        expect(due <= addDays(examDate, -1)).toBe(true);
      }
    }
  });

  it('sets next_due to the day after the exam when reviewed the day before it (or on it)', () => {
    const examDate = '2026-03-10';
    expect(nextDueAfterReview(3, '2026-03-09', examDate)).toBe('2026-03-11');
    expect(nextDueAfterReview(1, '2026-03-09', examDate)).toBe('2026-03-11');
    expect(nextDueAfterReview(4, '2026-03-10', examDate)).toBe('2026-03-11');
  });

  it('uses the plain interval when there is no upcoming exam', () => {
    expect(nextDueAfterReview(3, TODAY, null)).toBe('2026-03-05');
  });

  it('grows the gap 7 → 14 → 28 (and no further) while on-time reviews are rated 4', () => {
    const farExam = addDays(TODAY, 365);
    let previous = { rating: 0, lastReviewed: null as string | null };
    let today = TODAY;
    const gaps: number[] = [];
    for (let i = 0; i < 4; i++) {
      const due = nextDueAfterReview(4, today, farExam, previous);
      gaps.push(daysBetween(today, due));
      previous = { rating: 4, lastReviewed: today };
      today = due;
    }
    expect(gaps).toEqual([7, 14, 28, 28]);
  });

  it('only grows the gap for a 4 after a 4', () => {
    const farExam = addDays(TODAY, 365);
    const after = (rating: number) => ({ rating, lastReviewed: addDays(TODAY, -14) });
    expect(nextDueAfterReview(3, TODAY, farExam, after(4))).toBe(addDays(TODAY, 4));
    expect(nextDueAfterReview(4, TODAY, farExam, after(3))).toBe(addDays(TODAY, 7));
  });

  it('does not grow the gap for 4s on neighbouring days', () => {
    const previous = { rating: 4, lastReviewed: addDays(TODAY, -1) };
    expect(nextDueAfterReview(4, TODAY, addDays(TODAY, 365), previous)).toBe(addDays(TODAY, 7));
  });

  it('still caps a grown gap at a third of the days left', () => {
    const previous = { rating: 4, lastReviewed: addDays(TODAY, -14) };
    expect(nextDueAfterReview(4, TODAY, addDays(TODAY, 30), previous)).toBe(addDays(TODAY, 10));
  });

  it('rejects ratings outside 1-4', () => {
    expect(() => nextDueAfterReview(0, TODAY, null)).toThrow();
    expect(() => nextDueAfterReview(5, TODAY, null)).toThrow();
  });
});

describe('examFor', () => {
  const exams = new Map([
    [1, exam(1, '2026-03-10')],
    [2, exam(2, '2026-03-20')],
    [3, exam(3, '2026-02-01')],
  ]);

  it('picks the nearest upcoming linked exam', () => {
    expect(examFor(objective(1, { examIds: [2, 1] }), exams, TODAY)?.id).toBe(1);
  });

  it('still counts an exam that is today', () => {
    expect(examFor(objective(1, { examIds: [1, 2] }), exams, '2026-03-10')?.id).toBe(1);
  });

  it('switches to the later exam once the first has passed', () => {
    expect(examFor(objective(1, { examIds: [1, 2] }), exams, '2026-03-11')?.id).toBe(2);
  });

  it('ignores past exams and returns null when nothing is upcoming', () => {
    expect(examFor(objective(1, { examIds: [3, 2] }), exams, TODAY)?.id).toBe(2);
    expect(examFor(objective(1, { examIds: [3] }), exams, TODAY)).toBeNull();
    expect(examFor(objective(1, { examIds: [] }), exams, TODAY)).toBeNull();
  });
});

describe('new objectives', () => {
  it('computes the daily quota from the unrated count and days left', () => {
    expect(newPerDay(30, 14)).toBe(3); // 30 / (14 − 2) = 2.5 → 3
    expect(newPerDay(5, 10)).toBe(1);
    expect(newPerDay(10, 3)).toBe(10); // only one day left to introduce them
    expect(newPerDay(10, 2)).toBe(10);
    expect(newPerDay(10, 1)).toBe(10);
    expect(newPerDay(0, 5)).toBe(0);
  });

  it('introduces only the quota on day one, not everything', () => {
    const plan = buildPlan({
      today: TODAY,
      exams: [exam(1, addDays(TODAY, 14))],
      objectives: newObjectives(30),
      dailyMinutesCap: 45,
    });
    expect(ids(plan)).toEqual([1, 2, 3]);
    expect(plan.items.every((item) => item.isNew)).toBe(true);
    expect(plan.totalMinutes).toBe(18);
  });

  it('introduces in a stable order: created_at, then source_page, then id', () => {
    const objectives = [
      objective(1, { createdAt: '2026-02-02T00:00:00.000Z', sourcePage: 1 }),
      objective(2, { createdAt: '2026-02-01T00:00:00.000Z', sourcePage: 5 }),
      objective(3, { createdAt: '2026-02-01T00:00:00.000Z', sourcePage: 2 }),
      objective(4, { createdAt: '2026-02-01T00:00:00.000Z', sourcePage: 2 }),
    ];
    // 5 days left → quota is 4 / (5 − 2) → 2 per day, so we can see who goes first.
    const exams = [exam(1, addDays(TODAY, 5))];
    const day1 = buildPlan({ today: TODAY, exams, objectives, dailyMinutesCap: 100 });
    expect(ids(day1)).toEqual([3, 4]); // same created_at and page → lower id first
    reviewAll(day1, TODAY, 4);

    // Next day: 2 unrated, 4 days left → quota 1. Objective 2 was created before objective 1.
    const day2 = buildPlan({ today: addDays(TODAY, 1), exams, objectives, dailyMinutesCap: 100 });
    // (3 and 4 are back as well, for review: with the exam this close, gaps are one day.)
    expect(day2.items.filter((item) => item.isNew).map((item) => item.objective.id)).toEqual([2]);
  });

  it('spreads new objectives over the days and introduces all of them by examDate − 2', () => {
    const examDate = addDays(TODAY, 14);
    const objectives = newObjectives(30);
    const firstSeen = new Map<number, string>();
    const newPerDayLog: number[] = [];

    for (let day = 0; day < 14; day++) {
      const today = addDays(TODAY, day);
      const plan = buildPlan({ today, exams: [exam(1, examDate)], objectives, dailyMinutesCap: 45 });
      newPerDayLog.push(plan.items.filter((item) => item.isNew).length);
      for (const item of plan.items) {
        if (item.isNew) firstSeen.set(item.objective.id, today);
      }
      reviewAll(plan, today, 3);
    }

    expect(Math.max(...newPerDayLog)).toBeLessThanOrEqual(3);
    expect(newPerDayLog.filter((count) => count > 0).length).toBeGreaterThanOrEqual(10);
    expect(firstSeen.size).toBe(30);
    for (const date of firstSeen.values()) {
      expect(date <= addDays(examDate, -2)).toBe(true);
    }
  });

  it('raises the quota by itself after skipped days', () => {
    const examDate = addDays(TODAY, 14);
    const input = { exams: [exam(1, examDate)], objectives: newObjectives(30), dailyMinutesCap: 45 };
    expect(buildPlan({ ...input, today: TODAY }).items.length).toBe(3);
    // Nothing reviewed for 8 days: 30 unrated, 6 days left → 30 / 4 = 7.5 → 8 (48 min),
    // which the 45-minute cap then trims to 7.
    const later = buildPlan({ ...input, today: addDays(TODAY, 8) });
    expect(later.items.length).toBe(7);
  });
});

describe('daily cap', () => {
  const farExam = exam(1, addDays(TODAY, 60));

  function dueObjectives(count: number, rating: number): SchedulerObjective[] {
    return newObjectives(count, { rating, lastReviewed: addDays(TODAY, -3), nextDue: addDays(TODAY, -1) });
  }

  it('stops before going over the cap', () => {
    // 20 objectives rated 1 → 5 minutes each → 9 fit in 45 minutes.
    const plan = buildPlan({ today: TODAY, exams: [farExam], objectives: dueObjectives(20, 1), dailyMinutesCap: 45 });
    expect(plan.items.length).toBe(9);
    expect(plan.totalMinutes).toBe(45);
  });

  it('rolls the overflow over to the next day', () => {
    const objectives = dueObjectives(20, 1);
    const day1 = buildPlan({ today: TODAY, exams: [farExam], objectives, dailyMinutesCap: 45 });
    reviewAll(day1, TODAY, 4);

    const tomorrow = addDays(TODAY, 1);
    const day2 = buildPlan({ today: tomorrow, exams: [farExam], objectives, dailyMinutesCap: 45 });
    expect(day2.items.length).toBe(9);
    // None of yesterday's objectives again: these are the ones that didn't fit.
    expect(ids(day2).some((id) => ids(day1).includes(id))).toBe(false);
  });

  it('always includes at least one item, even with a tiny cap', () => {
    const plan = buildPlan({ today: TODAY, exams: [farExam], objectives: newObjectives(5), dailyMinutesCap: 3 });
    expect(plan.items.length).toBe(1);
    expect(plan.totalMinutes).toBe(6);
  });

  it('estimates minutes from the rating', () => {
    expect([0, 1, 2, 3, 4].map(estimateMinutes)).toEqual([6, 5, 4, 3, 2]);
  });

  it('returns an empty plan when nothing is due', () => {
    const objectives = newObjectives(3, { rating: 3, lastReviewed: TODAY, nextDue: addDays(TODAY, 4) });
    const plan = buildPlan({ today: TODAY, exams: [farExam], objectives, dailyMinutesCap: 45 });
    expect(plan.items).toEqual([]);
    expect(plan.groups).toEqual([]);
    expect(plan.totalMinutes).toBe(0);
  });
});

describe('priority order', () => {
  const due = { lastReviewed: addDays(TODAY, -5), nextDue: TODAY };

  it('puts weaker objectives and nearer exams first, and is deterministic', () => {
    const exams = [exam(1, addDays(TODAY, 3)), exam(2, addDays(TODAY, 9))];
    const objectives = [
      objective(1, { ...due, rating: 4, examIds: [2] }), // 1 × 1/10 = 0.10
      objective(2, { ...due, rating: 1, examIds: [2] }), // 4 × 1/10 = 0.40
      objective(3, { ...due, rating: 4, examIds: [1] }), // 1 × 1/4  = 0.25
      objective(4, { ...due, rating: 1, examIds: [1] }), // 4 × 1/4  = 1.00
      objective(5, { ...due, rating: 1, examIds: [1] }), // same as 4 → id decides
    ];
    const plan = buildPlan({ today: TODAY, exams, objectives, dailyMinutesCap: 12 });
    // Priority order is 4, 5, 2, 3, 1. With a 12-minute cap only 4 and 5 fit (5 min each).
    expect(ids(plan)).toEqual([4, 5]);

    const all = buildPlan({ today: TODAY, exams, objectives, dailyMinutesCap: 100 });
    // Shown grouped by exam (nearest exam first), priority order inside each group.
    expect(all.groups.map((group) => group.exam.id)).toEqual([1, 2]);
    expect(ids(all)).toEqual([4, 5, 3, 2, 1]);
  });

  it('breaks exact ties with the longest-unreviewed objective first, then id', () => {
    const exams = [exam(1, addDays(TODAY, 20))];
    const objectives = [
      objective(1, { rating: 3, lastReviewed: addDays(TODAY, -1), nextDue: TODAY }),
      objective(2, { rating: 3, lastReviewed: addDays(TODAY, -4), nextDue: TODAY }),
      objective(3, { rating: 3, lastReviewed: addDays(TODAY, -4), nextDue: TODAY }),
    ];
    const plan = buildPlan({ today: TODAY, exams, objectives, dailyMinutesCap: 45 });
    expect(ids(plan)).toEqual([2, 3, 1]);
  });
});

describe('objectives linked to two exams', () => {
  const first = exam(1, '2026-03-10');
  const second = exam(2, '2026-03-20');

  it('is planned under the nearest exam, then under the later one after the first has passed', () => {
    const objectives = [objective(1, { examIds: [1, 2], rating: 2, lastReviewed: '2026-03-06', nextDue: '2026-03-09' })];

    const before = buildPlan({ today: '2026-03-09', exams: [first, second], objectives, dailyMinutesCap: 45 });
    expect(before.groups.map((group) => group.exam.id)).toEqual([1]);

    // Reviewed the day before exam 1 → comes back the day after it...
    reviewAll(before, '2026-03-09', 3);
    expect(objectives[0].nextDue).toBe('2026-03-11');

    // ...is left out on exam day...
    const examDay = buildPlan({ today: '2026-03-10', exams: [first, second], objectives, dailyMinutesCap: 45 });
    expect(examDay.items).toEqual([]);
    expect(examDay.examsToday.map((e) => e.id)).toEqual([1]);

    // ...and is then planned under exam 2.
    const after = buildPlan({ today: '2026-03-11', exams: [first, second], objectives, dailyMinutesCap: 45 });
    expect(after.groups.map((group) => group.exam.id)).toEqual([2]);
    expect(ids(after)).toEqual([1]);
  });
});

describe('past exams and exam day', () => {
  it('leaves out objectives whose only exams are in the past', () => {
    const objectives = [
      objective(1, { examIds: [1] }),
      objective(2, { examIds: [1], rating: 2, lastReviewed: '2026-02-20', nextDue: '2026-02-22' }),
      objective(3, { examIds: [] }),
    ];
    const plan = buildPlan({ today: TODAY, exams: [exam(1, '2026-02-25')], objectives, dailyMinutesCap: 45 });
    expect(plan.items).toEqual([]);
    expect(plan.warnings).toEqual([]);
    expect(plan.examsToday).toEqual([]);
  });

  it('leaves exam-day objectives out and reports the exam instead', () => {
    const objectives = [
      objective(1, { examIds: [1] }),
      objective(2, { examIds: [1], rating: 1, lastReviewed: addDays(TODAY, -1), nextDue: TODAY }),
      objective(3, { examIds: [2] }),
    ];
    const exams = [exam(1, TODAY), exam(2, addDays(TODAY, 10))];
    const plan = buildPlan({ today: TODAY, exams, objectives, dailyMinutesCap: 45 });
    expect(ids(plan)).toEqual([3]);
    expect(plan.examsToday.map((e) => e.id)).toEqual([1]);
  });
});

describe('behind-schedule warning', () => {
  it('warns when the remaining work does not fit before the exam', () => {
    // 20 new objectives × 6 min × 2 reviews = 240 min; 2 days × 45 = 90 min.
    const plan = buildPlan({
      today: TODAY,
      exams: [exam(1, addDays(TODAY, 2))],
      objectives: newObjectives(20),
      dailyMinutesCap: 45,
    });
    expect(plan.warnings).toEqual([
      { exam: exam(1, addDays(TODAY, 2)), minutesNeeded: 240, minutesAvailable: 90 },
    ]);
  });

  it('does not warn when there is enough time', () => {
    const plan = buildPlan({
      today: TODAY,
      exams: [exam(1, addDays(TODAY, 30))],
      objectives: newObjectives(20),
      dailyMinutesCap: 45,
    });
    expect(plan.warnings).toEqual([]);
  });

  it('counts well-known objectives once and weak ones twice', () => {
    const objectives = [
      objective(1, { rating: 3, lastReviewed: TODAY, nextDue: addDays(TODAY, 1) }), // 3 × 1
      objective(2, { rating: 4, lastReviewed: TODAY, nextDue: addDays(TODAY, 1) }), // 2 × 1
      objective(3, { rating: 2, lastReviewed: TODAY, nextDue: addDays(TODAY, 1) }), // 4 × 2
      objective(4, { rating: 1, lastReviewed: TODAY, nextDue: addDays(TODAY, 1) }), // 5 × 2
    ];
    // 23 minutes needed, 1 day × 20 minutes available.
    const plan = buildPlan({ today: TODAY, exams: [exam(1, addDays(TODAY, 1))], objectives, dailyMinutesCap: 20 });
    expect(plan.warnings.map((w) => [w.minutesNeeded, w.minutesAvailable])).toEqual([[23, 20]]);
  });

  it('makes exams close together share the same minutes', () => {
    const examA = exam(1, addDays(TODAY, 4)); // 180 min available
    const examB = exam(2, addDays(TODAY, 5)); // 225 min available
    const objectives = [
      ...newObjectives(10, { examIds: [1] }), // 120 min for A
      ...newObjectives(10, { examIds: [2] }).map((o) => ({ ...o, id: o.id + 100 })), // 120 min for B
    ];
    const plan = buildPlan({ today: TODAY, exams: [examB, examA], objectives, dailyMinutesCap: 45 });
    // A alone fits (120 ≤ 180). B alone would fit too (120 ≤ 225), but A + B = 240 > 225.
    expect(plan.warnings.map((w) => [w.exam.id, w.minutesNeeded, w.minutesAvailable])).toEqual([[2, 240, 225]]);

    // Without exam A's objectives, B is fine.
    const onlyB = buildPlan({
      today: TODAY,
      exams: [examB, examA],
      objectives: objectives.filter((o) => o.examIds[0] === 2),
      dailyMinutesCap: 45,
    });
    expect(onlyB.warnings).toEqual([]);
  });
});

describe('examReadiness', () => {
  it('is the percentage of linked objectives rated 3 or higher', () => {
    const objectives = [
      objective(1, { rating: 0 }),
      objective(2, { rating: 2 }),
      objective(3, { rating: 3 }),
      objective(4, { rating: 4 }),
      objective(5, { rating: 4, examIds: [2] }), // other exam: not counted
    ];
    expect(examReadiness(1, objectives)).toBe(50);
    expect(examReadiness(2, objectives)).toBe(100);
  });

  it('is null when the exam has no objectives', () => {
    expect(examReadiness(9, [objective(1)])).toBeNull();
  });
});

describe('rebuilding the plan later the same day', () => {
  const examDate = addDays(TODAY, 14);

  it('does not hand out a second helping of new objectives', () => {
    const objectives = newObjectives(30);
    const morning = buildPlan({ today: TODAY, exams: [exam(1, examDate)], objectives, dailyMinutesCap: 45 });
    expect(morning.items.length).toBe(3);
    reviewAll(morning, TODAY, 3);

    const reviewedToday = ids(morning).map((objectiveId) => ({ objectiveId, previousRating: 0 }));
    const afternoon = buildPlan({
      today: TODAY,
      exams: [exam(1, examDate)],
      objectives,
      dailyMinutesCap: 45,
      reviewedToday,
    });
    expect(afternoon.items).toEqual([]);
  });

  it('shows only what is left when a session was stopped halfway', () => {
    const objectives = newObjectives(30);
    const morning = buildPlan({ today: TODAY, exams: [exam(1, examDate)], objectives, dailyMinutesCap: 45 });
    // Review just the first of the three.
    const first = morning.items[0];
    first.objective.rating = 2;
    first.objective.lastReviewed = TODAY;
    first.objective.nextDue = nextDueAfterReview(2, TODAY, examDate);

    const rest = buildPlan({
      today: TODAY,
      exams: [exam(1, examDate)],
      objectives,
      dailyMinutesCap: 45,
      reviewedToday: [{ objectiveId: first.objective.id, previousRating: 0 }],
    });
    expect(ids(rest)).toEqual([2, 3]);
  });

  it('counts minutes already spent today against the cap', () => {
    const farExam = exam(1, addDays(TODAY, 60));
    // 12 due objectives rated 1 (5 min each); 6 of them were already reviewed today = 30 min.
    const stillDue = newObjectives(6, { rating: 1, lastReviewed: addDays(TODAY, -2), nextDue: TODAY });
    const done = newObjectives(6, { rating: 3, lastReviewed: TODAY, nextDue: addDays(TODAY, 4) }).map((o) => ({
      ...o,
      id: o.id + 100,
    }));
    const plan = buildPlan({
      today: TODAY,
      exams: [farExam],
      objectives: [...stillDue, ...done],
      dailyMinutesCap: 45,
      reviewedToday: done.map((o) => ({ objectiveId: o.id, previousRating: 1 })),
    });
    // 15 minutes left → 3 more objectives.
    expect(plan.items.length).toBe(3);
    expect(plan.totalMinutes).toBe(15);
  });
});

describe('review more (pulling work forward)', () => {
  const examDate = addDays(TODAY, 14);
  const exams = [exam(1, examDate)];

  it("offers tomorrow's plan once today's is finished, without repeating today's objectives", () => {
    const objectives = newObjectives(30);
    const morning = buildPlan({ today: TODAY, exams, objectives, dailyMinutesCap: 45 });
    reviewAll(morning, TODAY, 1); // rated 1 → due again tomorrow
    const reviewedToday = ids(morning).map((objectiveId) => ({ objectiveId, previousRating: 0 }));

    const ahead = buildAheadPlan({ today: TODAY, exams, objectives, dailyMinutesCap: 45, reviewedToday });
    expect(ahead?.fromDate).toBe(addDays(TODAY, 1));
    // Tomorrow's three new objectives, but not the three just reviewed.
    expect(ids(ahead!.plan)).toEqual([4, 5, 6]);
  });

  it('can be repeated to keep moving forward', () => {
    const objectives = newObjectives(30);
    const reviewedToday: { objectiveId: number; previousRating: number }[] = [];
    const seen: number[] = [];
    for (let round = 0; round < 3; round++) {
      const ahead = buildAheadPlan({ today: TODAY, exams, objectives, dailyMinutesCap: 45, reviewedToday });
      for (const item of ahead!.plan.items) {
        seen.push(item.objective.id);
        reviewedToday.push({ objectiveId: item.objective.id, previousRating: item.objective.rating });
      }
      reviewAll(ahead!.plan, TODAY, 3);
    }
    expect(new Set(seen).size).toBe(seen.length); // nothing offered twice
    expect(seen.length).toBeGreaterThanOrEqual(9);
  });

  it('skips empty days to find the next day with work', () => {
    const objectives = [objective(1, { rating: 4, lastReviewed: addDays(TODAY, -1), nextDue: addDays(TODAY, 5) })];
    const ahead = buildAheadPlan({ today: TODAY, exams, objectives, dailyMinutesCap: 45 });
    expect(ahead?.fromDate).toBe(addDays(TODAY, 5));
    expect(ids(ahead!.plan)).toEqual([1]);
  });

  it('returns null when nothing is coming up', () => {
    expect(buildAheadPlan({ today: TODAY, exams, objectives: [], dailyMinutesCap: 45 })).toBeNull();
    const pastOnly = [objective(1, { examIds: [2] })];
    expect(
      buildAheadPlan({ today: TODAY, exams: [exam(2, addDays(TODAY, -3))], objectives: pastOnly, dailyMinutesCap: 45 })
    ).toBeNull();
  });
});

describe('week forecast', () => {
  const examDate = addDays(TODAY, 14);
  const exams = [exam(1, examDate)];

  it('starts with today and estimates each following day', () => {
    const objectives = newObjectives(30);
    const forecast = forecastDays({ today: TODAY, exams, objectives, dailyMinutesCap: 45 }, 8);
    expect(forecast.map((day) => day.date)).toEqual(Array.from({ length: 8 }, (_, i) => addDays(TODAY, i)));
    // Matches the real plan for today...
    expect(forecast[0].items.map((item) => item.objective.id)).toEqual([1, 2, 3]);
    // ...then new objectives keep arriving, and day 5 also has the first reviews coming back.
    expect(forecast[1].items.map((item) => item.objective.id)).toEqual([4, 5, 6]);
    expect(forecast[4].items.length).toBe(6);
    expect(forecast[4].totalMinutes).toBe(27);
  });

  it('does not change the real data', () => {
    const objectives = newObjectives(30);
    forecastDays({ today: TODAY, exams, objectives, dailyMinutesCap: 45 }, 8);
    expect(objectives.every((o) => o.rating === 0 && o.nextDue === null)).toBe(true);
  });

  it('shrinks later days when work is done early', () => {
    const objectives = newObjectives(30);
    const before = forecastDays({ today: TODAY, exams, objectives, dailyMinutesCap: 45 }, 3);
    // Review today's plan AND tomorrow's new objectives today.
    const morning = buildPlan({ today: TODAY, exams, objectives, dailyMinutesCap: 45 });
    reviewAll(morning, TODAY, 3);
    const reviewedToday = ids(morning).map((objectiveId) => ({ objectiveId, previousRating: 0 }));
    const ahead = buildAheadPlan({ today: TODAY, exams, objectives, dailyMinutesCap: 45, reviewedToday })!;
    reviewAll(ahead.plan, TODAY, 3);
    reviewedToday.push(...ids(ahead.plan).map((objectiveId) => ({ objectiveId, previousRating: 0 })));

    const after = forecastDays({ today: TODAY, exams, objectives, dailyMinutesCap: 45, reviewedToday }, 3);
    expect(after[0].items).toEqual([]);
    const total = (days: typeof after) => days.reduce((sum, day) => sum + day.items.length, 0);
    expect(total(after)).toBeLessThan(total(before));
  });

  it('shows exam days', () => {
    const forecast = forecastDays({ today: TODAY, exams: [exam(1, addDays(TODAY, 2))], objectives: [], dailyMinutesCap: 45 }, 4);
    expect(forecast.map((day) => day.examsToday.length)).toEqual([0, 0, 1, 0]);
  });
});

describe('multi-day simulation: 30 objectives, exam in 14 days, always rating 3', () => {
  const examDate = addDays(TODAY, 14);
  const objectives = newObjectives(30);
  const reviewDays = new Map<number, string[]>();
  const minutesPerDay: number[] = [];
  let examDayPlan: Plan;

  beforeAll(() => {
    for (let day = 0; day <= 14; day++) {
      const today = addDays(TODAY, day);
      const plan = buildPlan({ today, exams: [exam(1, examDate)], objectives, dailyMinutesCap: 45 });
      if (today === examDate) examDayPlan = plan;
      minutesPerDay.push(plan.totalMinutes);
      for (const item of plan.items) {
        reviewDays.set(item.objective.id, [...(reviewDays.get(item.objective.id) ?? []), today]);
      }
      reviewAll(plan, today, 3);
    }
  });

  it('gets every objective to rating 3 or higher', () => {
    expect(objectives.every((o) => o.rating >= 3)).toBe(true);
  });

  it('reviews every objective on examDate − 1 or examDate − 2', () => {
    const lastTwoDays = [addDays(examDate, -1), addDays(examDate, -2)];
    for (const o of objectives) {
      const days = reviewDays.get(o.id) ?? [];
      expect(days.some((day) => lastTwoDays.includes(day))).toBe(true);
    }
  });

  it('never plans more than the daily cap', () => {
    expect(Math.max(...minutesPerDay)).toBeLessThanOrEqual(45);
  });

  it('plans nothing on exam day', () => {
    expect(examDayPlan.items).toEqual([]);
    expect(examDayPlan.examsToday.map((e) => e.id)).toEqual([1]);
  });
});
