import { DRAW_REVEAL_MS, type RoomTimeline } from "../types/game";

const BOUNDARY_RENDER_GRACE_MS = 16;

export type CountdownBoundaryTimeline = Pick<
  RoomTimeline,
  "countdownStartsAt" | "duelStartsAt"
>;

export function getCountdownBoundaryTimes(
  timeline: CountdownBoundaryTimeline,
  drawRevealMs = DRAW_REVEAL_MS,
): number[] {
  const { countdownStartsAt, duelStartsAt } = timeline;
  if (countdownStartsAt === null || duelStartsAt === null) return [];

  return [
    countdownStartsAt,
    duelStartsAt - 2_000,
    duelStartsAt - 1_000,
    duelStartsAt,
    duelStartsAt + drawRevealMs,
  ];
}

export function getCountdownBoundaryDelays(
  timeline: CountdownBoundaryTimeline,
  serverNow: number,
  drawRevealMs = DRAW_REVEAL_MS,
): number[] {
  return getCountdownBoundaryTimes(timeline, drawRevealMs)
    .filter((boundary) => boundary >= serverNow - BOUNDARY_RENDER_GRACE_MS)
    .map((boundary) =>
      Math.max(0, boundary - serverNow + BOUNDARY_RENDER_GRACE_MS),
    );
}
