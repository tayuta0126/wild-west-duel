# Milestone 1.3.4 - Compositor-synchronized countdown

This patch moves the visible countdown away from React timer-driven rerenders.

## Why

Inactive browser windows can throttle JavaScript timers. During local two-window testing,
one client could display `2` while the other had already advanced to `1`, even though both
used the same server timeline.

## Changes

- Renders `STAND BY`, `3`, `2`, `1`, and `DRAW!` as CSS compositor animation stages.
- Anchors the animation to the absolute server countdown timestamp.
- Uses a negative CSS animation delay so reconnecting clients join at the correct stage.
- Schedules countdown sounds on the Web Audio clock instead of React render ticks.
- Keeps the server authoritative; this patch changes presentation timing only.
- Adds countdown presentation schedule tests.

## Verification

Run:

```powershell
npm run check
```

Then start the development server and test with two clients:

```powershell
npm run dev
```
