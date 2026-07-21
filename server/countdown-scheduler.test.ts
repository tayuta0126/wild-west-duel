import assert from "node:assert/strict";
import test from "node:test";

import {
  getCountdownBoundaryDelays,
  getCountdownBoundaryTimes,
} from "../shared/countdown-scheduler";

test("schedules every visible countdown boundary", () => {
  const timeline = {
    countdownStartsAt: 12_500,
    duelStartsAt: 15_500,
  };

  assert.deepEqual(getCountdownBoundaryTimes(timeline, 900), [
    12_500,
    13_500,
    14_500,
    15_500,
    16_400,
  ]);
});

test("keeps future boundary refreshes when a render tick is delayed", () => {
  const delays = getCountdownBoundaryDelays(
    {
      countdownStartsAt: 12_500,
      duelStartsAt: 15_500,
    },
    13_720,
    900,
  );

  assert.deepEqual(delays, [796, 1_796, 2_696]);
});
