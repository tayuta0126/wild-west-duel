"use client";

import type { GameSocket } from "@/lib/socket";
import {
  createClockSample,
  createServerClockCalibration,
  type ClockSample,
  type ServerClockCalibration,
} from "@/shared/server-clock";

const DEFAULT_SAMPLE_COUNT = 7;
const SAMPLE_GAP_MS = 35;
const SAMPLE_TIMEOUT_MS = 1_200;

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, milliseconds);
  });
}

function requestClockSample(
  socket: GameSocket,
  sequence: number,
): Promise<ClockSample> {
  return new Promise((resolve, reject) => {
    const clientSentAt = Date.now();
    let settled = false;

    const timeout = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error("Clock synchronization timed out"));
    }, SAMPLE_TIMEOUT_MS);

    socket.emit(
      "clock:sync",
      { clientSentAt, sequence },
      (response) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeout);

        const clientReceivedAt = Date.now();
        const clientReceivedPerformanceAt = performance.now();
        resolve(
          createClockSample({
            clientSentAt: response.clientSentAt,
            serverReceivedAt: response.serverReceivedAt,
            serverSentAt: response.serverSentAt,
            clientReceivedAt,
            clientReceivedPerformanceAt,
          }),
        );
      },
    );
  });
}

export async function calibrateServerClock(
  socket: GameSocket,
  sampleCount = DEFAULT_SAMPLE_COUNT,
): Promise<ServerClockCalibration> {
  const samples: ClockSample[] = [];

  for (let sequence = 0; sequence < sampleCount; sequence += 1) {
    if (!socket.connected) break;

    try {
      samples.push(await requestClockSample(socket, sequence));
    } catch {
      // A later sample may still succeed during transient network jitter.
    }

    if (sequence < sampleCount - 1) {
      await delay(SAMPLE_GAP_MS);
    }
  }

  if (samples.length === 0) {
    throw new Error("Unable to synchronize the server clock");
  }

  return createServerClockCalibration(
    samples,
    Date.now(),
    performance.now(),
  );
}
