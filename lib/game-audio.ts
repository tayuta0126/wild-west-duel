"use client";

import type { CountdownFrame } from "../shared/game-flow";
import {
  COUNTDOWN_LEAD_IN_MS,
  type RoomTimeline,
} from "../types/game";

let audioContext: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;

  audioContext ??= new AudioContext();
  return audioContext;
}

export async function unlockGameAudio(): Promise<void> {
  const context = getAudioContext();
  if (!context || context.state === "running") return;

  try {
    await context.resume();
  } catch {
    // Browsers can reject resume until a direct user gesture occurs.
  }
}

type ToneSpec = {
  frequency: number;
  durationSeconds: number;
  gainValue: number;
};

function getToneSpec(frame: CountdownFrame): readonly ToneSpec[] {
  if (frame === "standby") {
    return [{ frequency: 180, durationSeconds: 0.08, gainValue: 0.035 }];
  }

  if (frame === "draw") {
    return [
      { frequency: 110, durationSeconds: 0.32, gainValue: 0.11 },
      { frequency: 880, durationSeconds: 0.18, gainValue: 0.075 },
    ];
  }

  return [
    {
      frequency: frame === 1 ? 520 : 360,
      durationSeconds: 0.12,
      gainValue: 0.065,
    },
  ];
}

function scheduleTone(
  context: AudioContext,
  spec: ToneSpec,
  startTime: number,
): OscillatorNode {
  const oscillator = context.createOscillator();
  const gain = context.createGain();

  oscillator.type = "triangle";
  oscillator.frequency.setValueAtTime(spec.frequency, startTime);
  gain.gain.setValueAtTime(spec.gainValue, startTime);
  gain.gain.exponentialRampToValueAtTime(
    0.001,
    startTime + spec.durationSeconds,
  );

  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start(startTime);
  oscillator.stop(startTime + spec.durationSeconds);

  return oscillator;
}

export function playCountdownCue(frame: CountdownFrame): void {
  const context = getAudioContext();
  if (!context || context.state !== "running") return;

  const startTime = context.currentTime;
  for (const spec of getToneSpec(frame)) {
    scheduleTone(context, spec, startTime);
  }
}

export function scheduleCountdownCues(
  timeline: Pick<RoomTimeline, "countdownStartsAt" | "duelStartsAt">,
  serverNow: number,
): () => void {
  const context = getAudioContext();
  const { countdownStartsAt, duelStartsAt } = timeline;

  if (
    !context ||
    context.state !== "running" ||
    countdownStartsAt === null ||
    duelStartsAt === null
  ) {
    return () => undefined;
  }

  const cues: ReadonlyArray<{
    frame: CountdownFrame;
    serverTime: number;
  }> = [
    {
      frame: "standby",
      serverTime: countdownStartsAt - COUNTDOWN_LEAD_IN_MS,
    },
    { frame: 3, serverTime: countdownStartsAt },
    { frame: 2, serverTime: countdownStartsAt + 1_000 },
    { frame: 1, serverTime: countdownStartsAt + 2_000 },
    { frame: "draw", serverTime: duelStartsAt },
  ];
  const oscillators: OscillatorNode[] = [];

  for (const cue of cues) {
    const delayMs = cue.serverTime - serverNow;
    if (delayMs < -100) continue;

    const startTime =
      context.currentTime + Math.max(10, delayMs) / 1_000;
    for (const spec of getToneSpec(cue.frame)) {
      oscillators.push(scheduleTone(context, spec, startTime));
    }
  }

  return () => {
    for (const oscillator of oscillators) {
      try {
        oscillator.stop();
      } catch {
        // A completed oscillator cannot be stopped twice.
      }
      oscillator.disconnect();
    }
  };
}
