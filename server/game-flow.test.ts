import assert from "node:assert/strict";
import test from "node:test";

import {
  canTransition,
  createCountdownTimeline,
  getCountdownFrame,
  isRoundInProgress,
} from "../shared/game-flow";

test("allows only explicit game-flow transitions", () => {
  assert.equal(canTransition("lobby", "master-select"), true);
  assert.equal(canTransition("armed", "countdown"), true);
  assert.equal(canTransition("countdown", "duel"), true);
  assert.equal(canTransition("lobby", "duel"), false);
  assert.equal(canTransition("duel", "result"), true);
  assert.equal(canTransition("result", "lobby"), true);
  assert.equal(canTransition("duel", "keyword"), false);
});

test("builds a deterministic three-second countdown timeline", () => {
  const timeline = createCountdownTimeline(10_000, 1_500);

  assert.deepEqual(timeline, {
    phaseStartedAt: 10_000,
    countdownStartsAt: 11_500,
    duelStartsAt: 14_500,
  });
});

test("gives every countdown number a complete one-second window", () => {
  const timeline = createCountdownTimeline(10_000, 1_500);

  assert.equal(getCountdownFrame(timeline, 11_499), "standby");
  assert.equal(getCountdownFrame(timeline, 11_500), 3);
  assert.equal(getCountdownFrame(timeline, 12_499), 3);
  assert.equal(getCountdownFrame(timeline, 12_500), 2);
  assert.equal(getCountdownFrame(timeline, 13_499), 2);
  assert.equal(getCountdownFrame(timeline, 13_500), 1);
  assert.equal(getCountdownFrame(timeline, 14_499), 1);
  assert.equal(getCountdownFrame(timeline, 14_500), "draw");
});

test("recognizes active round phases", () => {
  assert.equal(isRoundInProgress("countdown"), true);
  assert.equal(isRoundInProgress("duel"), true);
  assert.equal(isRoundInProgress("result"), true);
  assert.equal(isRoundInProgress("armed"), false);
});
