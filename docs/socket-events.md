# Socket event contract

Milestone 1.3.2 keeps the browser and server event contract in
`types/socket.ts`. The Socket.IO protocol version is `5` because the contract
now includes an NTP-style clock synchronization exchange.

## Server to client

| Event | Payload | Purpose |
| --- | --- | --- |
| `server:hello` | `{ protocolVersion, serverTime }` | Confirms the typed Socket.IO handshake and provides a coarse initial clock anchor. |
| `room:state` | `RoomState` | Authoritative public room snapshot, including absolute timeline timestamps. |
| `master:selected` | `{ message }` | Private notice for the selected master. |
| `keyword:configured` | `{ keyword }` | Announces that the target is locked. |
| `game:countdown` | `CountdownSync` | Sends the absolute round schedule immediately when START is accepted. |

## Client to server

| Event | Payload | Acknowledgement |
| --- | --- | --- |
| `clock:sync` | `{ clientSentAt, sequence }` | `{ clientSentAt, sequence, serverReceivedAt, serverSentAt }` |
| `room:create` | `{ name }` | `RoomAck` |
| `room:join` | `{ code, name, playerId?, reconnectToken? }` | `RoomAck` |
| `room:leave` | none | `OperationAck` |
| `player:ready` | `{ ready }` | `OperationAck` |
| `game:set` | none | `OperationAck` |
| `master:keyword` | `{ keyword }` | `OperationAck` |
| `game:start` | none | `OperationAck` |
| `game:reset` | none | `OperationAck` |

## Authoritative countdown

`game:start` is accepted only from the connected host while the room is `armed`.
The server publishes `countdownStartsAt` and `duelStartsAt` as epoch
milliseconds in both the authoritative `RoomState` and one immediate
`game:countdown` schedule packet. Browsers calculate every visible frame from
that schedule and their calibrated estimate of server time. No individual
number event exists, so packet jitter cannot skip only the `2` frame.

## Lobby and round invariants

- READY count includes only players who are both connected and ready.
- SET snapshots connected READY players as duel participants.
- Display names are unique within a room after Unicode normalization.
- Invalid or incomplete reconnect credentials never create a second player.
- A disconnected host is replaced by the first connected player.
- Losing the selected master before keyword lock safely returns the room to the lobby.
- Countdown and duel phases require at least two connected participants.
- A stale phase timer cannot advance a reset or superseded round.
- An entirely disconnected room expires after five minutes.

## Reconnection rule

The browser rejoins the application room after every transport reconnect using
the session-scoped `playerId` and `reconnectToken`. The server keeps a
disconnected lobby player for 30 seconds. A stale socket cannot mark a
successfully reconnected player offline because disconnect processing verifies
the active `socketId`.
