# Milestone 1.4 — Quick-draw engine

Implemented:

- Server-authored decoy/target card sequence with absolute timestamps
- One-shot-per-player enforcement
- Early-shot (foul), away/background, timeout, and hit outcomes
- Client reaction-time measurement from the first rendered target frame
- Server plausibility checks against authoritative target timestamps
- Server-side ranking, winner selection, and $250 reward
- Synchronized result board
- Visibility/focus reporting; hidden players are invalidated for the round
- Mobile-friendly shooting surface

## Validation

Run:

```powershell
npm run check
```

Then:

```powershell
npm run dev
```

Test with two foreground devices on the same network. During the duel, tap/click the arena only when the configured target appears.
