import assert from "node:assert/strict";
import test from "node:test";

import {
  createClockSample,
  createServerClockCalibration,
  getSyncedServerNow,
} from "../shared/server-clock";

test("calculates the server offset from a four-timestamp exchange", () => {
  const sample = createClockSample({
    clientSentAt: 1_000,
    serverReceivedAt: 6_040,
    serverSentAt: 6_042,
    clientReceivedAt: 1_082,
    clientReceivedPerformanceAt: 500,
  });

  assert.equal(sample.offsetMs, 5_000);
  assert.equal(sample.roundTripMs, 80);
});

test("prefers low-latency samples when calibrating the clock", () => {
  const calibration = createServerClockCalibration(
    [
      {
        offsetMs: 5_120,
        roundTripMs: 240,
        clientReceivedAt: 0,
        clientReceivedPerformanceAt: 0,
      },
      {
        offsetMs: 5_001,
        roundTripMs: 20,
        clientReceivedAt: 0,
        clientReceivedPerformanceAt: 0,
      },
      {
        offsetMs: 4_999,
        roundTripMs: 22,
        clientReceivedAt: 0,
        clientReceivedPerformanceAt: 0,
      },
      {
        offsetMs: 5_000,
        roundTripMs: 24,
        clientReceivedAt: 0,
        clientReceivedPerformanceAt: 0,
      },
    ],
    10_000,
    500,
  );

  assert.equal(calibration.offsetMs, 5_000);
  assert.equal(calibration.roundTripMs, 20);
  assert.equal(calibration.serverTimeAtAnchor, 15_000);
  assert.equal(calibration.sampleCount, 4);
});

test("advances synchronized time with the monotonic performance clock", () => {
  const calibration = createServerClockCalibration(
    [
      {
        offsetMs: 5_000,
        roundTripMs: 20,
        clientReceivedAt: 0,
        clientReceivedPerformanceAt: 0,
      },
    ],
    10_000,
    500,
  );

  assert.equal(getSyncedServerNow(calibration, 1_250), 15_750);
});
