import { randomBytes, randomInt } from "node:crypto";
import { createServer } from "node:http";

import next from "next";
import { Server, type Socket } from "socket.io";

import type { Player, RoomState } from "./types/game";
import {
  SOCKET_PROTOCOL_VERSION,
  type ClientToServerEvents,
  type InterServerEvents,
  type ServerToClientEvents,
  type SocketData,
} from "./types/socket";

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

type InternalRoom = Omit<RoomState, "players"> & {
  players: Map<string, InternalPlayer>;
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
const roomAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const reconnectGraceMs = 30_000;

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

function cleanName(value: unknown): string {
  return String(value ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 20);
}

function toPublicRoom(room: InternalRoom): RoomState {
  return {
    code: room.code,
    phase: room.phase,
    targetKeyword: room.targetKeyword,
    round: room.round,
    createdAt: room.createdAt,
    players: [...room.players.values()].map((player) => ({
      id: player.id,
      name: player.name,
      ready: player.ready,
      connected: player.connected,
      isHost: player.isHost,
      isMaster: player.isMaster,
      money: player.money,
    })),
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

function bindSocketToPlayer(
  socket: GameSocket,
  room: InternalRoom,
  player: InternalPlayer,
): void {
  socket.data.roomCode = room.code;
  socket.data.playerId = player.id;
  socket.join(room.code);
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
  if ([...room.players.values()].some((player) => player.isHost)) return;

  const nextHost = [...room.players.values()].find((player) => player.connected);
  if (nextHost) nextHost.isHost = true;
}

function removePlayer(io: GameServer, room: InternalRoom, playerId: string): void {
  room.players.delete(playerId);
  promoteHost(room);

  if (room.players.size === 0) {
    rooms.delete(room.code);
    return;
  }

  emitRoom(io, room);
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
      const safeName = cleanName(name);
      if (!safeName) {
        ack?.({ ok: false, error: "ガンマン名を入力してください" });
        return;
      }

      const code = createRoomCode();
      const playerId = randomBytes(8).toString("hex");
      const reconnectToken = randomBytes(20).toString("hex");
      const player: InternalPlayer = {
        id: playerId,
        name: safeName,
        ready: false,
        connected: true,
        isHost: true,
        isMaster: false,
        money: 1_000,
        socketId: socket.id,
        reconnectToken,
      };
      const room: InternalRoom = {
        code,
        phase: "lobby",
        players: new Map([[playerId, player]]),
        targetKeyword: null,
        round: 1,
        createdAt: Date.now(),
      };

      rooms.set(code, room);
      bindSocketToPlayer(socket, room, player);
      emitHello(socket);
      ack?.({ ok: true, room: toPublicRoom(room), playerId, reconnectToken });
      emitRoom(io, room);
    });

    socket.on(
      "room:join",
      ({ code, name, playerId, reconnectToken }, ack) => {
        const safeCode = String(code ?? "").trim().toUpperCase();
        const room = rooms.get(safeCode);

        if (!room) {
          ack?.({ ok: false, error: "ルームが見つかりません" });
          return;
        }

        if (room.phase !== "lobby" && !playerId) {
          ack?.({
            ok: false,
            error: "この決闘はすでに受付を締め切っています",
          });
          return;
        }

        if (playerId && reconnectToken) {
          const existing = room.players.get(playerId);

          if (existing && existing.reconnectToken === reconnectToken) {
            const previousSocketId = existing.socketId;
            existing.socketId = socket.id;
            existing.connected = true;
            bindSocketToPlayer(socket, room, existing);
            emitHello(socket);

            if (previousSocketId !== socket.id) {
              io.sockets.sockets.get(previousSocketId)?.disconnect(true);
            }

            ack?.({
              ok: true,
              room: toPublicRoom(room),
              playerId,
              reconnectToken,
            });
            emitRoom(io, room);
            return;
          }
        }

        if (room.players.size >= 24) {
          ack?.({ ok: false, error: "満員です（最大24人）" });
          return;
        }

        const safeName = cleanName(name);
        if (!safeName) {
          ack?.({ ok: false, error: "ガンマン名を入力してください" });
          return;
        }

        const newId = randomBytes(8).toString("hex");
        const newToken = randomBytes(20).toString("hex");
        const player: InternalPlayer = {
          id: newId,
          name: safeName,
          ready: false,
          connected: true,
          isHost: false,
          isMaster: false,
          money: 1_000,
          socketId: socket.id,
          reconnectToken: newToken,
        };

        room.players.set(newId, player);
        bindSocketToPlayer(socket, room, player);
        emitHello(socket);
        ack?.({
          ok: true,
          room: toPublicRoom(room),
          playerId: newId,
          reconnectToken: newToken,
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

      found.player.ready = Boolean(ready);
      emitRoom(io, found.room);
      ack?.({ ok: true });
    });

    socket.on("game:set", (ack) => {
      const found = findPlayer(socket);
      if (
        !found ||
        !found.player.isHost ||
        found.room.phase !== "lobby"
      ) {
        ack?.({ ok: false, error: "ホストだけがSETできます" });
        return;
      }

      const candidates = [...found.room.players.values()].filter(
        (player) => player.ready && player.connected,
      );

      if (candidates.length < 2) {
        ack?.({
          ok: false,
          error: "READYした参加者が2人以上必要です",
        });
        return;
      }

      for (const player of found.room.players.values()) {
        player.isMaster = false;
      }

      const master = candidates[randomInt(candidates.length)];
      master.isMaster = true;
      found.room.phase = "master-select";
      emitRoom(io, found.room);
      io.to(master.socketId).emit("master:selected", {
        message: "あなたが今回のマスターです",
      });

      const roomCode = found.room.code;
      setTimeout(() => {
        const room = rooms.get(roomCode);
        if (!room || room.phase !== "master-select") return;

        room.phase = "keyword";
        emitRoom(io, room);
      }, 2_200).unref();

      ack?.({ ok: true });
    });

    socket.on("master:keyword", ({ keyword }, ack) => {
      const found = findPlayer(socket);
      if (
        !found ||
        !found.player.isMaster ||
        found.room.phase !== "keyword"
      ) {
        ack?.({
          ok: false,
          error: "マスターだけが標的を設定できます",
        });
        return;
      }

      const safeKeyword = String(keyword ?? "").trim().slice(0, 24);
      if (!safeKeyword) {
        ack?.({ ok: false, error: "標的を選択してください" });
        return;
      }

      found.room.targetKeyword = safeKeyword;
      found.room.phase = "armed";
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
      emitRoom(io, found.room);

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
