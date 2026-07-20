# Socket event contract

Milestone 1.2 keeps the browser and server event contract in `types/socket.ts`.
The Socket.IO protocol version is `2` because `RoomState` now includes authoritative
room statistics and an explicit `participating` flag for each player.

## Server to client

| Event | Payload | Purpose |
| --- | --- | --- |
| `server:hello` | `{ protocolVersion, serverTime }` | Confirms the typed Socket.IO handshake. |
| `room:state` | `RoomState` | Authoritative public room snapshot, including connected, ready, and participating counts. |
| `master:selected` | `{ message }` | Private notice for the selected master. |
| `keyword:configured` | `{ keyword }` | Announces that the target is locked. |

## Client to server

| Event | Payload | Acknowledgement |
| --- | --- | --- |
| `room:create` | `{ name }` | `RoomAck` |
| `room:join` | `{ code, name, playerId?, reconnectToken? }` | `RoomAck` |
| `room:leave` | none | `OperationAck` |
| `player:ready` | `{ ready }` | `OperationAck` |
| `game:set` | none | `OperationAck` |
| `master:keyword` | `{ keyword }` | `OperationAck` |

## Lobby invariants

- READY count includes only players who are both connected and ready.
- SET snapshots connected READY players as duel participants.
- Display names are unique within a room after Unicode normalization.
- Invalid or incomplete reconnect credentials never create a second player.
- A disconnected host is replaced by the first connected player.
- Losing the selected master before keyword lock safely returns the room to the lobby.
- An entirely disconnected room expires after five minutes.

## Reconnection rule

The browser rejoins the application room after every transport reconnect using the
session-scoped `playerId` and `reconnectToken`. The server keeps a disconnected
lobby player for 30 seconds. A stale socket cannot mark a successfully reconnected
player offline because disconnect processing verifies the active `socketId`.
