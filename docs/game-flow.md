# Game-flow state machine

Milestone 1.3.3 maintains an explicit, server-authoritative state machine.

```text
lobby
  -> master-select
  -> keyword
  -> armed
  -> countdown
  -> duel
  -> lobby
```

Failure paths return to `lobby`:

- selected master disconnects before the target is locked;
- fewer than two connected duel participants remain during countdown or duel;
- the connected host explicitly resets the round.

Every transition increments `flowRevision`. Delayed callbacks capture the
revision they were created for and refuse to mutate a newer flow. This prevents
an old master-selection timeout or countdown timer from advancing a room that
has already been reset.

## Authoritative timeline

`RoomState.timeline` contains:

- `phaseStartedAt`
- `countdownStartsAt`
- `duelStartsAt`

All values are server epoch milliseconds. The server sends one absolute schedule;
it does not stream individual countdown numbers. Each browser derives
`STAND BY`, `3`, `2`, `1`, and `DRAW!` from that shared schedule.

The lead-in window is 2.5 seconds. On receipt of the countdown packet, each
client performs a short five-sample clock recalibration before the numerical
countdown begins.

## Clock synchronization

Clients calibrate against the server with a four-timestamp exchange. Seven
samples are collected after connection and the median offset from the three
lowest-latency samples is used. The calibrated server clock then advances from
`performance.now()`, avoiding wall-clock jumps during a round.

Clock calibration is normally locked while countdown or duel timing is active.
One bounded recalibration is permitted during the lead-in and is discarded if it
finishes too close to the first number boundary. Reconnecting clients recover the
absolute timeline from `RoomState`.

## Render boundary scheduler

Browsers may throttle `requestAnimationFrame` differently across windows. The
countdown therefore uses explicit timeout refreshes at every shared boundary, an
80 ms heartbeat while the overlay is active, and immediate refreshes on focus,
page-show, and visibility restoration. Each refresh still derives the frame from
the authoritative server timeline; timers never advance game state themselves.

## Current boundary

The `duel` phase is reachable and synchronized. Milestone 1.4 will attach the
decoy/target image sequence, early-shot penalties, and server-side winner
resolution to this phase.
