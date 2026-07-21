import assert from "node:assert/strict";
import test from "node:test";

import {
  getCountdownAnimationElapsed,
  getCountdownPresentationSchedule,
} from "../shared/countdown-presentation";

test("builds one compositor stage for every countdown frame", () => {
  const schedule = getCountdownPresentationSchedule(2_500, 3, 900);

  assert.deepEqual(schedule.stages, [
    { id: "standby", startMs: 0, durationMs: 2_500 },
    { id: "3", startMs: 2_500, durationMs: 1_000 },
    { id: "2", startMs: 3_500, durationMs: 1_000 },
    { id: "1", startMs: 4_500, durationMs: 1_000 },
    { id: "draw", startMs: 5_500, durationMs: 900 },
  ]);
  assert.equal(schedule.totalDurationMs, 6_400);
});

test("anchors the animation to the absolute countdown start", () => {
  const timeline = { countdownStartsAt: 10_000 };

  assert.equal(getCountdownAnimationElapsed(timeline, 7_500, 6_400), 0);
  assert.equal(getCountdownAnimationElapsed(timeline, 9_250, 6_400), 1_750);
  assert.equal(getCountdownAnimationElapsed(timeline, 14_500, 6_400), 6_400);
});

test("returns zero when no countdown timeline exists", () => {
  assert.equal(
    getCountdownAnimationElapsed(
      { countdownStartsAt: null },
      10_000,
      6_400,
    ),
    0,
  );
});
