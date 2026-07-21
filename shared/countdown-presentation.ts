import {
  COUNTDOWN_LEAD_IN_MS,
  COUNTDOWN_SECONDS,
  DRAW_REVEAL_MS,
  type RoomTimeline,
} from "../types/game";

export type CountdownStageId = "standby" | "3" | "2" | "1" | "draw";

export type CountdownStage = {
  id: CountdownStageId;
  startMs: number;
  durationMs: number;
};

export type CountdownPresentationSchedule = {
  stages: readonly CountdownStage[];
  totalDurationMs: number;
};

export function getCountdownPresentationSchedule(
  leadInMs = COUNTDOWN_LEAD_IN_MS,
  countdownSeconds = COUNTDOWN_SECONDS,
  drawRevealMs = DRAW_REVEAL_MS,
): CountdownPresentationSchedule {
  const numericStages = Array.from(
    { length: countdownSeconds },
    (_, index): CountdownStage => ({
      id: String(countdownSeconds - index) as CountdownStageId,
      startMs: leadInMs + index * 1_000,
      durationMs: 1_000,
    }),
  );
  const drawStartMs = leadInMs + countdownSeconds * 1_000;

  return {
    stages: [
      {
        id: "standby",
        startMs: 0,
        durationMs: leadInMs,
      },
      ...numericStages,
      {
        id: "draw",
        startMs: drawStartMs,
        durationMs: drawRevealMs,
      },
    ],
    totalDurationMs: drawStartMs + drawRevealMs,
  };
}

export function getCountdownAnimationElapsed(
  timeline: Pick<RoomTimeline, "countdownStartsAt">,
  serverNow: number,
  totalDurationMs: number,
  leadInMs = COUNTDOWN_LEAD_IN_MS,
): number {
  if (timeline.countdownStartsAt === null) return 0;

  const animationStartsAt = timeline.countdownStartsAt - leadInMs;
  return Math.min(
    totalDurationMs,
    Math.max(0, serverNow - animationStartsAt),
  );
}
