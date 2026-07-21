# Milestone 1.4.1 — Server-authoritative round state

This milestone introduces the server-owned round lifecycle without adding target cards or shooting yet.

## Added

- `RoundState` with an opaque round ID and absolute server timestamps
- Explicit `decoy -> target -> complete` round stages
- Server timers that advance stages and emit canonical `room:state` snapshots
- `result` room phase and reset support
- Pure round-flow functions with boundary tests
- Socket protocol version 6

## Intentionally deferred

- Target and decoy card generation (1.4.2)
- Shooting, foul, and duplicate-shot validation (1.4.3)
- Reaction-time ranking and rewards (1.4.4)
- Visibility invalidation and full results UI (1.4.5)

## Verification

Run:

```powershell
npm run check
npm run dev
```

Expected automated test count: 21.
