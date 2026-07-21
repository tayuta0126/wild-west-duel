import {
  COUNTDOWN_LEAD_IN_MS,
  COUNTDOWN_SECONDS,
  type RoomPhase,
  type RoomTimeline,
} from "../types/game";

export type CountdownFrame = "standby" | 3 | 2 | 1 | "draw";

const allowedTransitions: Readonly<Record<RoomPhase, readonly RoomPhase[]>> = {
  lobby: ["master-select"],
  "master-select": ["keyword", "lobby"],
  keyword: ["armed", "lobby"],
  armed: ["countdown", "lobby"],
  countdown: ["duel", "lobby"],
  duel: ["result", "lobby"],
  result: ["lobby"],
};

export function canTransition(
  current: RoomPhase,
  next: RoomPhase,
): boolean {
  return allowedTransitions[current].includes(next);
}

export function createLobbyTimeline(now: number): RoomTimeline {
  return {
    phaseStartedAt: now,
    countdownStartsAt: null,
    duelStartsAt: null,
  };
}

export function createCountdownTimeline(
  now: number,
  leadInMs = COUNTDOWN_LEAD_IN_MS,
): RoomTimeline {
  const countdownStartsAt = now + leadInMs;

  return {
    phaseStartedAt: now,
    countdownStartsAt,
    duelStartsAt: countdownStartsAt + COUNTDOWN_SECONDS * 1_000,
  };
}

export function getCountdownFrame(
  timeline: RoomTimeline,
  serverNow: number,
): CountdownFrame | null {
  const { countdownStartsAt, duelStartsAt } = timeline;
  if (countdownStartsAt === null || duelStartsAt === null) return null;

  if (serverNow < countdownStartsAt) return "standby";

  const millisecondsUntilDuel = duelStartsAt - serverNow;
  if (millisecondsUntilDuel > 2_000) return 3;
  if (millisecondsUntilDuel > 1_000) return 2;
  if (millisecondsUntilDuel > 0) return 1;

  return "draw";
}

export function isRoundInProgress(phase: RoomPhase): boolean {
  return phase === "countdown" || phase === "duel" || phase === "result";
}
