import assert from "node:assert/strict";
import test from "node:test";

import type { Player } from "../types/game";
import {
  getRoomStats,
  isPlayerNameTaken,
  normalizePlayerName,
  normalizeRoomCode,
  normalizeTargetKeyword,
} from "./room-domain";

function player(overrides: Partial<Player> = {}): Player {
  return {
    id: "player-1",
    name: "SHERIFF",
    ready: false,
    connected: true,
    participating: false,
    isHost: false,
    isMaster: false,
    money: 1_000,
    ...overrides,
  };
}

test("normalizes player names and strips invisible characters", () => {
  assert.equal(normalizePlayerName("  SHERIFF\u200B   KEN  "), "SHERIFF KEN");
});

test("accepts only the six-character room alphabet", () => {
  assert.equal(normalizeRoomCode(" svsj3a "), "SVSJ3A");
  assert.equal(normalizeRoomCode("ABC10O"), "");
  assert.equal(normalizeRoomCode("ABC1234"), "");
});

test("detects duplicate names without case sensitivity", () => {
  const players = [player({ id: "one", name: "Sheriff Ken" })];
  assert.equal(isPlayerNameTaken(players, "SHERIFF KEN"), true);
  assert.equal(isPlayerNameTaken(players, "Deputy"), false);
});

test("ready stats ignore disconnected players", () => {
  const stats = getRoomStats([
    player({ id: "one", ready: true, connected: true }),
    player({ id: "two", ready: true, connected: false }),
    player({ id: "three", participating: true }),
  ]);

  assert.deepEqual(stats, {
    totalPlayers: 3,
    connectedPlayers: 2,
    readyPlayers: 1,
    participatingPlayers: 1,
  });
});

test("target keyword must be in the server allow-list", () => {
  assert.equal(normalizeTargetKeyword("拳銃"), "拳銃");
  assert.equal(normalizeTargetKeyword("任意の文字列"), null);
});
