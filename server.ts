import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import next from "next";
import { Server } from "socket.io";
import type { Player, RoomState } from "./types/game";

const dev = process.env.NODE_ENV !== "production";
const hostname = process.env.HOSTNAME ?? "0.0.0.0";
const port = Number(process.env.PORT ?? 3000);
const app = next({ dev, hostname, port });
const handler = app.getRequestHandler();

type InternalPlayer = Player & { socketId: string; reconnectToken: string };
type InternalRoom = Omit<RoomState, "players"> & { players: Map<string, InternalPlayer> };

const rooms = new Map<string, InternalRoom>();
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function createCode() {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    let code = "";
    for (let i = 0; i < 6; i += 1) code += alphabet[Math.floor(Math.random() * alphabet.length)];
    if (!rooms.has(code)) return code;
  }
  throw new Error("ルームコードを発行できませんでした");
}

function publicRoom(room: InternalRoom): RoomState {
  return {
    code: room.code,
    phase: room.phase,
    targetKeyword: room.targetKeyword,
    round: room.round,
    createdAt: room.createdAt,
    players: [...room.players.values()].map(({ socketId: _s, reconnectToken: _r, ...player }) => player),
  };
}

function emitRoom(io: Server, room: InternalRoom) {
  io.to(room.code).emit("room:state", publicRoom(room));
}

function cleanName(value: unknown) {
  return String(value ?? "").trim().replace(/\s+/g, " ").slice(0, 20);
}

function findPlayer(socketId: string) {
  for (const room of rooms.values()) {
    const player = [...room.players.values()].find((entry) => entry.socketId === socketId);
    if (player) return { room, player };
  }
  return null;
}

await app.prepare();
const httpServer = createServer(handler);
const io = new Server(httpServer, {
  cors: { origin: true, credentials: true },
  pingInterval: 10000,
  pingTimeout: 10000,
});

io.on("connection", (socket) => {
  socket.on("room:create", ({ name }, ack) => {
    const safeName = cleanName(name);
    if (!safeName) return ack({ ok: false, error: "ガンマン名を入力してください" });

    const code = createCode();
    const playerId = randomBytes(8).toString("hex");
    const reconnectToken = randomBytes(20).toString("hex");
    const player: InternalPlayer = {
      id: playerId,
      name: safeName,
      ready: false,
      connected: true,
      isHost: true,
      isMaster: false,
      money: 1000,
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
    socket.join(code);
    ack({ ok: true, room: publicRoom(room), playerId, reconnectToken });
    emitRoom(io, room);
  });

  socket.on("room:join", ({ code, name, playerId, reconnectToken }, ack) => {
    const safeCode = String(code ?? "").trim().toUpperCase();
    const room = rooms.get(safeCode);
    if (!room) return ack({ ok: false, error: "ルームが見つかりません" });
    if (room.phase !== "lobby" && !playerId) return ack({ ok: false, error: "この決闘はすでに受付を締め切っています" });

    if (playerId && reconnectToken) {
      const existing = room.players.get(playerId);
      if (existing && existing.reconnectToken === reconnectToken) {
        existing.socketId = socket.id;
        existing.connected = true;
        socket.join(safeCode);
        ack({ ok: true, room: publicRoom(room), playerId, reconnectToken });
        emitRoom(io, room);
        return;
      }
    }

    if (room.players.size >= 24) return ack({ ok: false, error: "満員です（最大24人）" });
    const safeName = cleanName(name);
    if (!safeName) return ack({ ok: false, error: "ガンマン名を入力してください" });
    const newId = randomBytes(8).toString("hex");
    const newToken = randomBytes(20).toString("hex");
    room.players.set(newId, {
      id: newId,
      name: safeName,
      ready: false,
      connected: true,
      isHost: false,
      isMaster: false,
      money: 1000,
      socketId: socket.id,
      reconnectToken: newToken,
    });
    socket.join(safeCode);
    ack({ ok: true, room: publicRoom(room), playerId: newId, reconnectToken: newToken });
    emitRoom(io, room);
  });

  socket.on("player:ready", ({ ready }, ack) => {
    const found = findPlayer(socket.id);
    if (!found || found.room.phase !== "lobby") return ack?.({ ok: false, error: "READYを変更できません" });
    found.player.ready = Boolean(ready);
    emitRoom(io, found.room);
    ack?.({ ok: true });
  });

  socket.on("game:set", (_, ack) => {
    const found = findPlayer(socket.id);
    if (!found || !found.player.isHost) return ack?.({ ok: false, error: "ホストだけがSETできます" });
    const candidates = [...found.room.players.values()].filter((p) => p.ready && p.connected);
    if (candidates.length < 2) return ack?.({ ok: false, error: "READYした参加者が2人以上必要です" });
    for (const player of found.room.players.values()) player.isMaster = false;
    const master = candidates[Math.floor(Math.random() * candidates.length)];
    master.isMaster = true;
    found.room.phase = "master-select";
    emitRoom(io, found.room);
    io.to(master.socketId).emit("master:selected", { message: "あなたが今回のマスターです" });
    setTimeout(() => {
      if (found.room.phase === "master-select") {
        found.room.phase = "keyword";
        emitRoom(io, found.room);
      }
    }, 2200);
    ack?.({ ok: true });
  });

  socket.on("master:keyword", ({ keyword }, ack) => {
    const found = findPlayer(socket.id);
    if (!found || !found.player.isMaster) return ack?.({ ok: false, error: "マスターだけが標的を設定できます" });
    const safeKeyword = String(keyword ?? "").trim().slice(0, 24);
    if (!safeKeyword) return ack?.({ ok: false, error: "標的を選択してください" });
    found.room.targetKeyword = safeKeyword;
    found.room.phase = "armed";
    emitRoom(io, found.room);
    io.to(found.room.code).emit("keyword:configured", { keyword: safeKeyword });
    ack?.({ ok: true });
  });

  socket.on("disconnect", () => {
    const found = findPlayer(socket.id);
    if (!found) return;
    found.player.connected = false;
    emitRoom(io, found.room);
    setTimeout(() => {
      if (found.player.connected) return;
      if (found.room.phase === "lobby") found.room.players.delete(found.player.id);
      if (found.room.players.size === 0) rooms.delete(found.room.code);
      else emitRoom(io, found.room);
    }, 30000);
  });
});

httpServer.listen(port, hostname, () => {
  console.log(`> Wild West Duel ready on http://localhost:${port}`);
});
