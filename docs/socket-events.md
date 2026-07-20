# Socket event contract

Milestone 1.1 keeps the browser and server event contract in `types/socket.ts`.
Both `socket.io` and `socket.io-client` consume these interfaces directly.

## Server to client

| Event | Payload | Purpose |
| --- | --- | --- |
| `server:hello` | `{ protocolVersion, serverTime }` | Confirms the typed Socket.IO handshake. |
| `room:state` | `RoomState` | Authoritative public room snapshot. |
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

## Reconnection rule

The browser rejoins the application room after every transport reconnect using the
session-scoped `playerId` and `reconnectToken`. The server keeps a disconnected
player for 30 seconds. A stale socket cannot mark a successfully reconnected
player offline because disconnect processing verifies the active `socketId`.
