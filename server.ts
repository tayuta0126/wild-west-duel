import { randomBytes, randomInt } from "node:crypto";
import { createServer } from "node:http";

import next from "next";
import { Server, type Socket } from "socket.io";

import {
  MAX_PLAYERS,
  type Player,
  type RoomState,
} from "./types/game";
import {
  SOCKET_PROTOCOL_VERSION,
  type ClientToServerEvents,
  type InterServerEvents,
  type ServerToClientEvents,
  type SocketData,
} from "./types/socket";
import {
  getRoomStats,
  isPlayerNameTaken,
  normalizePlayerName,
  normalizeRoomCode,
  normalizeTargetKeyword,
} from "./server/room-domain";

const productionRequested =
  process.argv.includes("--production") || process.env.NODE_ENV === "production";
const dev = !productionRequested;
const hostname = process.env.HOST ?? "0.0.0.0";
const port = Number(process.env.PORT ?? 3000);

if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new Error(`Invalid PORT value: ${process.env.PORT ?? ""}`);
}

type InternalPlayer = Player & {
  socketId: string;
  reconnectToken: string;
};

type InternalRoom = Omit<RoomState, "players" | "stats"> & {
  players: Map<string, InternalPlayer>;
  lastActivityAt: number;
};

type GameServer = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>;

type GameSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>;

const rooms = new Map<string, InternalRoom>();
const roomCleanupTimers = new Map<string, NodeJS.Timeout>();
const roomAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const reconnectGraceMs = 30_000;
const emptyRoomTtlMs = 5 * 60_000;

function createRoomCode(): string {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    let code = "";

    for (let index = 0; index < 6; index += 1) {
      code += roomAlphabet[randomInt(roomAlphabet.length)];
    }

    if (!rooms.has(code)) return code;
  }

  throw new Error("ルームコードを発行できませんでした");
}

function touchRoom(room: InternalRoom): void {
  room.lastActivityAt = Date.now();
}

function toPublicRoom(room: InternalRoom): RoomState {
  const players = [...room.players.values()].map((player) => ({
    id: player.id,
    name: player.name,
    ready: player.ready,
    connected: player.connected,
    participating: player.participating,
    isHost: player.isHost,
    isMaster: player.isMaster,
    money: player.money,
  }));

  return {
    code: room.code,
    phase: room.phase,
    targetKeyword: room.targetKeyword,
    round: room.round,
    createdAt: room.createdAt,
    players,
    stats: getRoomStats(players),
  };
}

function emitRoom(io: GameServer, room: InternalRoom): void {
  io.to(room.code).emit("room:state", toPublicRoom(room));
}

function emitHello(socket: GameSocket): void {
  socket.emit("server:hello", {
    protocolVersion: SOCKET_PROTOCOL_VERSION,
    serverTime: Date.now(),
  });
}

function clearRoomCleanup(roomCode: string): void {
  const timer = roomCleanupTimers.get(roomCode);
  if (!timer) return;

  clearTimeout(timer);
  roomCleanupTimers.delete(roomCode);
}

function deleteRoom(roomCode: string): void {
  clearRoomCleanup(roomCode);
  rooms.delete(roomCode);
}

function scheduleEmptyRoomCleanup(room: InternalRoom): void {
  clearRoomCleanup(room.code);

  const hasConnectedPlayer = [...room.players.values()].some(
    (player) => player.connected,
  );
  if (hasConnectedPlayer) return;

  const timer = setTimeout(() => {
    const current = rooms.get(room.code);
    if (!current) return;

    const stillEmpty = [...current.players.values()].every(
      (player) => !player.connected,
    );
    if (stillEmpty) deleteRoom(current.code);
  }, emptyRoomTtlMs);

  timer.unref();
  roomCleanupTimers.set(room.code, timer);
}

function bindSocketToPlayer(
  socket: GameSocket,
  room: InternalRoom,
  player: InternalPlayer,
): void {
  clearRoomCleanup(room.code);
  socket.data.roomCode = room.code;
  socket.data.playerId = player.id;
  socket.join(room.code);
  touchRoom(room);
}

function findPlayer(socket: GameSocket) {
  const { roomCode, playerId } = socket.data;
  if (!roomCode || !playerId) return null;

  const room = rooms.get(roomCode);
  const player = room?.players.get(playerId);
  if (!room || !player) return null;

  return { room, player };
}

function promoteHost(room: InternalRoom): void {
  const connectedHost = [...room.players.values()].find(
    (player) => player.isHost && player.connected,
  );
  if (connectedHost) return;

  for (const player of room.players.values()) {
    player.isHost = false;
  }

  const nextHost = [...room.players.values()].find(
    (player) => player.connected,
  );
  if (nextHost) nextHost.isHost = true;
}

function resetToLobbyAfterMasterLoss(room: InternalRoom): void {
  if (room.phase !== "master-select" && room.phase !== "keyword") return;

  room.phase = "lobby";
  room.targetKeyword = null;
  for (const player of room.players.values()) {
    player.isMaster = false;
    player.participating = false;
  }
}

function removePlayer(io: GameServer, room: InternalRoom, playerId: string): void {
  const player = room.players.get(playerId);
  if (!player) return;

  if (player.isMaster) resetToLobbyAfterMasterLoss(room);
  room.players.delete(playerId);
  promoteHost(room);
  touchRoom(room);

  if (room.players.size === 0) {
    deleteRoom(room.code);
    return;
  }

  emitRoom(io, room);
  scheduleEmptyRoomCleanup(room);
}

function createInternalPlayer(
  name: string,
  socketId: string,
  isHost: boolean,
): InternalPlayer {
  return {
    id: randomBytes(8).toString("hex"),
    name,
    ready: false,
    connected: true,
    participating: false,
    isHost,
    isMaster: false,
    money: 1_000,
    socketId,
    reconnectToken: randomBytes(20).toString("hex"),
  };
}

async function main(): Promise<void> {
  const app = next({ dev, hostname, port });
  const handler = app.getRequestHandler();

  await app.prepare();

  const httpServer = createServer((request, response) => {
    handler(request, response);
  });

  const io: GameServer = new Server(httpServer, {
    pingInterval: 10_000,
    pingTimeout: 10_000,
  });

  io.on("connection", (socket) => {
    emitHello(socket);

    socket.on("room:create", ({ name }, ack) => {
      if (findPlayer(socket)) {
        ack?.({ ok: false, error: "すでに別のルームへ参加しています" });
        return;
      }

      const safeName = normalizePlayerName(name);
      if (!safeName) {
        ack?.({ ok: false, error: "ガンマン名を入力してください" });
        return;
      }

      const code = createRoomCode();
      const player = createInternalPlayer(safeName, socket.id, true);
      const room: InternalRoom = {
        code,
        phase: "lobby",
        players: new Map([[player.id, player]]),
        targetKeyword: null,
        round: 1,
        createdAt: Date.now(),
        lastActivityAt: Date.now(),
      };

      rooms.set(code, room);
      bindSocketToPlayer(socket, room, player);
      ack?.({
        ok: true,
        room: toPublicRoom(room),
        playerId: player.id,
        reconnectToken: player.reconnectToken,
      });
      emitRoom(io, room);
    });

    socket.on(
      "room:join",
      ({ code, name, playerId, reconnectToken }, ack) => {
        const safeCode = normalizeRoomCode(code);
        if (!safeCode) {
          ack?.({ ok: false, error: "ルームコードの形式が正しくありません" });
          return;
        }

        const room = rooms.get(safeCode);
        if (!room) {
          ack?.({ ok: false, error: "ルームが見つかりません" });
          return;
        }

        const current = findPlayer(socket);
        if (current) {
          const isSameSession =
            current.room.code === safeCode &&
            current.player.id === playerId &&
            current.player.reconnectToken === reconnectToken;

          if (!isSameSession) {
            ack?.({ ok: false, error: "すでに別のルームへ参加しています" });
            return;
          }

          ack?.({
            ok: true,
            room: toPublicRoom(current.room),
            playerId: current.player.id,
            reconnectToken: current.player.reconnectToken,
          });
          return;
        }

        if (playerId || reconnectToken) {
          if (!playerId || !reconnectToken) {
            ack?.({ ok: false, error: "参加情報が破損しています" });
            return;
          }

          const existing = room.players.get(playerId);
          if (!existing || existing.reconnectToken !== reconnectToken) {
            ack?.({ ok: false, error: "参加情報の有効期限が切れています" });
            return;
          }

          const previousSocketId = existing.socketId;
          existing.socketId = socket.id;
          existing.connected = true;
          bindSocketToPlayer(socket, room, existing);
          promoteHost(room);

          if (previousSocketId !== socket.id) {
            io.sockets.sockets.get(previousSocketId)?.disconnect(true);
          }

          ack?.({
            ok: true,
            room: toPublicRoom(room),
            playerId: existing.id,
            reconnectToken: existing.reconnectToken,
          });
          emitRoom(io, room);
          return;
        }

        if (room.phase !== "lobby") {
          ack?.({
            ok: false,
            error: "この決闘はすでに受付を締め切っています",
          });
          return;
        }

        if (room.players.size >= MAX_PLAYERS) {
          ack?.({ ok: false, error: `満員です（最大${MAX_PLAYERS}人）` });
          return;
        }

        const safeName = normalizePlayerName(name);
        if (!safeName) {
          ack?.({ ok: false, error: "ガンマン名を入力してください" });
          return;
        }

        if (isPlayerNameTaken(room.players.values(), safeName)) {
          ack?.({ ok: false, error: "そのガンマン名はすでに使われています" });
          return;
        }

        const player = createInternalPlayer(safeName, socket.id, false);
        room.players.set(player.id, player);
        bindSocketToPlayer(socket, room, player);
        promoteHost(room);

        ack?.({
          ok: true,
          room: toPublicRoom(room),
          playerId: player.id,
          reconnectToken: player.reconnectToken,
        });
        emitRoom(io, room);
      },
    );

    socket.on("room:leave", (ack) => {
      const found = findPlayer(socket);
      if (!found) {
        ack?.({ ok: false, error: "参加中のルームがありません" });
        return;
      }

      socket.leave(found.room.code);
      socket.data.roomCode = undefined;
      socket.data.playerId = undefined;
      removePlayer(io, found.room, found.player.id);
      ack?.({ ok: true });
    });

    socket.on("player:ready", ({ ready }, ack) => {
      const found = findPlayer(socket);
      if (!found || found.room.phase !== "lobby") {
        ack?.({ ok: false, error: "READYを変更できません" });
        return;
      }

      if (!found.player.connected || found.player.socketId !== socket.id) {
        ack?.({ ok: false, error: "接続状態を確認してください" });
        return;
      }

      found.player.ready = Boolean(ready);
      touchRoom(found.room);
      emitRoom(io, found.room);
      ack?.({ ok: true });
    });

    socket.on("game:set", (ack) => {
      const found = findPlayer(socket);
      if (
        !found ||
        !found.player.isHost ||
        !found.player.connected ||
        found.room.phase !== "lobby"
      ) {
        ack?.({ ok: false, error: "接続中のホストだけがSETできます" });
        return;
      }

      const candidates = [...found.room.players.values()].filter(
        (player) => player.ready && player.connected,
      );

      if (candidates.length < 2) {
        ack?.({
          ok: false,
          error: "接続中かつREADYの参加者が2人以上必要です",
        });
        return;
      }

      for (const player of found.room.players.values()) {
        player.participating = candidates.some(
          (candidate) => candidate.id === player.id,
        );
        player.isMaster = false;
      }

      const master = candidates[randomInt(candidates.length)];
      master.isMaster = true;
      found.room.phase = "master-select";
      touchRoom(found.room);
      emitRoom(io, found.room);
      io.to(master.socketId).emit("master:selected", {
        message: "あなたが今回のマスターです",
      });

      const roomCode = found.room.code;
      setTimeout(() => {
        const room = rooms.get(roomCode);
        if (!room || room.phase !== "master-select") return;

        const activeMaster = [...room.players.values()].find(
          (player) => player.isMaster && player.connected,
        );
        if (!activeMaster) {
          resetToLobbyAfterMasterLoss(room);
        } else {
          room.phase = "keyword";
        }

        touchRoom(room);
        emitRoom(io, room);
      }, 2_200).unref();

      ack?.({ ok: true });
    });

    socket.on("master:keyword", ({ keyword }, ack) => {
      const found = findPlayer(socket);
      if (
        !found ||
        !found.player.isMaster ||
        !found.player.connected ||
        found.room.phase !== "keyword"
      ) {
        ack?.({
          ok: false,
          error: "接続中のマスターだけが標的を設定できます",
        });
        return;
      }

      const safeKeyword = normalizeTargetKeyword(keyword);
      if (!safeKeyword) {
        ack?.({ ok: false, error: "標的の選択が正しくありません" });
        return;
      }

      found.room.targetKeyword = safeKeyword;
      found.room.phase = "armed";
      touchRoom(found.room);
      emitRoom(io, found.room);
      io.to(found.room.code).emit("keyword:configured", {
        keyword: safeKeyword,
      });
      ack?.({ ok: true });
    });

    socket.on("disconnect", () => {
      const found = findPlayer(socket);
      if (!found || found.player.socketId !== socket.id) return;

      const disconnectedSocketId = socket.id;
      const roomCode = found.room.code;
      const playerId = found.player.id;

      found.player.connected = false;
      if (found.player.isHost) found.player.isHost = false;
      if (found.player.isMaster) resetToLobbyAfterMasterLoss(found.room);
      promoteHost(found.room);
      touchRoom(found.room);
      emitRoom(io, found.room);
      scheduleEmptyRoomCleanup(found.room);

      setTimeout(() => {
        const room = rooms.get(roomCode);
        const player = room?.players.get(playerId);

        if (
          !room ||
          !player ||
          player.connected ||
          player.socketId !== disconnectedSocketId
        ) {
          return;
        }

        if (room.phase === "lobby") {
          removePlayer(io, room, playerId);
          return;
        }

        scheduleEmptyRoomCleanup(room);
        emitRoom(io, room);
      }, reconnectGraceMs).unref();
    });
  });

  httpServer.on("error", (error) => {
    console.error("HTTP server error", error);
  });

  httpServer.listen(port, hostname, () => {
    const mode = dev ? "development" : "production";
    console.log(
      `> Wild West Duel (${mode}) ready on http://localhost:${port}`,
    );
  });
}

main().catch((error: unknown) => {
  console.error("Failed to start Wild West Duel", error);
  process.exitCode = 1;
});
