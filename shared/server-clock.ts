export type ClockExchange = {
  clientSentAt: number;
  serverReceivedAt: number;
  serverSentAt: number;
  clientReceivedAt: number;
  clientReceivedPerformanceAt: number;
};

export type ClockSample = {
  offsetMs: number;
  roundTripMs: number;
  clientReceivedAt: number;
  clientReceivedPerformanceAt: number;
};

export type ServerClockCalibration = {
  offsetMs: number;
  roundTripMs: number;
  serverTimeAtAnchor: number;
  clientPerformanceAtAnchor: number;
  sampleCount: number;
};

export function createClockSample(exchange: ClockExchange): ClockSample {
  const serverProcessingMs = Math.max(
    0,
    exchange.serverSentAt - exchange.serverReceivedAt,
  );
  const roundTripMs = Math.max(
    0,
    exchange.clientReceivedAt - exchange.clientSentAt - serverProcessingMs,
  );
  const offsetMs =
    (exchange.serverReceivedAt - exchange.clientSentAt +
      (exchange.serverSentAt - exchange.clientReceivedAt)) /
    2;

  return {
    offsetMs,
    roundTripMs,
    clientReceivedAt: exchange.clientReceivedAt,
    clientReceivedPerformanceAt: exchange.clientReceivedPerformanceAt,
  };
}

function median(values: readonly number[]): number {
  if (values.length === 0) {
    throw new Error("At least one clock sample is required");
  }

  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);

  if (sorted.length % 2 === 1) return sorted[middle];
  return (sorted[middle - 1] + sorted[middle]) / 2;
}

export function createServerClockCalibration(
  samples: readonly ClockSample[],
  clientNow: number,
  clientPerformanceNow: number,
): ServerClockCalibration {
  if (samples.length === 0) {
    throw new Error("At least one clock sample is required");
  }

  const bestSamples = [...samples]
    .sort((left, right) => left.roundTripMs - right.roundTripMs)
    .slice(0, Math.min(3, samples.length));
  const offsetMs = median(bestSamples.map((sample) => sample.offsetMs));
  const roundTripMs = Math.min(
    ...bestSamples.map((sample) => sample.roundTripMs),
  );

  return {
    offsetMs,
    roundTripMs,
    serverTimeAtAnchor: clientNow + offsetMs,
    clientPerformanceAtAnchor: clientPerformanceNow,
    sampleCount: samples.length,
  };
}

export function createCoarseServerClockCalibration(
  serverTime: number,
  clientReceivedAt: number,
  clientPerformanceAt: number,
): ServerClockCalibration {
  return {
    offsetMs: serverTime - clientReceivedAt,
    roundTripMs: Number.POSITIVE_INFINITY,
    serverTimeAtAnchor: serverTime,
    clientPerformanceAtAnchor: clientPerformanceAt,
    sampleCount: 0,
  };
}

export function getSyncedServerNow(
  calibration: ServerClockCalibration,
  clientPerformanceNow: number,
): number {
  return (
    calibration.serverTimeAtAnchor +
    (clientPerformanceNow - calibration.clientPerformanceAtAnchor)
  );
}
