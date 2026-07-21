import { randomBytes, randomInt } from "node:crypto";
import { createServer } from "node:http";

import next from "next";
import { Server, type Socket } from "socket.io";

import {
  CARD_DISPLAY_MS,
  MAX_PLAYERS,
  SHOT_SETTLEMENT_MS,
  TARGET_WINDOW_MS,
  WIN_REWARD,
  type DuelCard,
  type Player,
  type RoomPhase,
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
import {
  canTransition,
  createCountdownTimeline,
  createLobbyTimeline,
  isRoundInProgress,
} from "./shared/game-flow";

const productionRequested =
  process.argv.includes("--production") ||
  process.env.NODE_ENV === "production";
const dev = !productionRequested;
const hostname = process.env.HOST ?? "0.0.0.0";
const port = Number(process.env.PORT ?? 3000);

if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new Error(`Invalid PORT value: ${process.env.PORT ?? ""}`);
}

type InternalPlayer = Player & {
  socketId: string;
  reconnectToken: string;
  roundInvalid: boolean;
  shotReactionMs: number | null;
  shotStatus: "hit" | "foul" | "away" | null;
};

type InternalRoom = Omit<RoomState, "players" | "stats" | "serverTime"> & {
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
const phaseTimers = new Map<string, NodeJS.Timeout>();
const settlementTimers = new Map<string, NodeJS.Timeout>();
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
    serverTime: Date.now(),
    flowRevision: room.flowRevision,
    timeline: room.timeline,
    roundState: room.roundState,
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

function clearPhaseTimer(roomCode: string): void {
  const timer = phaseTimers.get(roomCode);
  if (!timer) return;

  clearTimeout(timer);
  phaseTimers.delete(roomCode);
}

function deleteRoom(roomCode: string): void {
  clearRoomCleanup(roomCode);
  clearPhaseTimer(roomCode);
  const settlement = settlementTimers.get(roomCode);
  if (settlement) clearTimeout(settlement);
  settlementTimers.delete(roomCode);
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

function setRoomPhase(
  room: InternalRoom,
  nextPhase: RoomPhase,
  now = Date.now(),
): void {
  if (!canTransition(room.phase, nextPhase)) {
    throw new Error(
      `Invalid room phase transition: ${room.phase} -> ${nextPhase}`,
    );
  }

  room.phase = nextPhase;
  room.flowRevision += 1;
  room.timeline = {
    ...room.timeline,
    phaseStartedAt: now,
  };

  if (nextPhase !== "countdown" && nextPhase !== "duel") {
    room.timeline.countdownStartsAt = null;
    room.timeline.duelStartsAt = null;
  }
}

function resetRoomToLobby(
  room: InternalRoom,
  options: { clearReady: boolean },
): void {
  clearPhaseTimer(room.code);

  if (room.phase !== "lobby") {
    if (!canTransition(room.phase, "lobby")) {
      throw new Error(`Cannot reset ${room.phase} to lobby`);
    }
    setRoomPhase(room, "lobby");
  } else {
    room.flowRevision += 1;
    room.timeline = createLobbyTimeline(Date.now());
  }

  room.targetKeyword = null;
  room.roundState = null;
  for (const player of room.players.values()) {
    player.isMaster = false;
    player.participating = false;
    player.roundInvalid = false;
    player.shotReactionMs = null;
    player.shotStatus = null;
    if (options.clearReady) player.ready = false;
  }
}

function connectedParticipantCount(room: InternalRoom): number {
  let count = 0;
  for (const player of room.players.values()) {
    if (player.connected && player.participating) count += 1;
  }
  return count;
}

const duelCardCatalog = [
  { label: "サボテン", emoji: "🌵" },
  { label: "馬", emoji: "🐎" },
  { label: "保安官", emoji: "⭐" },
  { label: "金貨", emoji: "🪙" },
  { label: "列車", emoji: "🚂" },
  { label: "バッファロー", emoji: "🐃" },
  { label: "ブーツ", emoji: "🥾" },
  { label: "酒場", emoji: "🍺" },
  { label: "拳銃", emoji: "🔫" },
  { label: "カウボーイハット", emoji: "🤠" },
] as const;

function emojiForKeyword(keyword: string): string {
  return duelCardCatalog.find((card) => card.label === keyword)?.emoji ?? "🎯";
}

function buildDuelCards(room: InternalRoom, duelStartsAt: number): DuelCard[] {
  const target = room.targetKeyword;
  if (!target) return [];
  const decoyCount = randomInt(2, 5);
  const decoys = duelCardCatalog.filter((card) => card.label !== target);
  const cards: DuelCard[] = [];
  for (let index = 0; index < decoyCount; index += 1) {
    const card = decoys[randomInt(decoys.length)];
    const appearsAt = duelStartsAt + 700 + index * CARD_DISPLAY_MS;
    cards.push({
      id: randomBytes(6).toString("hex"),
      label: card.label,
      emoji: card.emoji,
      isTarget: false,
      appearsAt,
      disappearsAt: appearsAt + CARD_DISPLAY_MS - 100,
    });
  }
  const appearsAt = duelStartsAt + 700 + decoyCount * CARD_DISPLAY_MS;
  cards.push({
    id: randomBytes(6).toString("hex"),
    label: target,
    emoji: emojiForKeyword(target),
    isTarget: true,
    appearsAt,
    disappearsAt: appearsAt + TARGET_WINDOW_MS,
  });
  return cards;
}

function finalizeRound(io: GameServer, room: InternalRoom): void {
  if (room.phase !== "duel" || !room.roundState) return;
  const hits = [...room.players.values()]
    .filter(
      (player) =>
        player.participating &&
        player.shotStatus === "hit" &&
        player.shotReactionMs !== null,
    )
    .sort(
      (a, b) => (a.shotReactionMs ?? Infinity) - (b.shotReactionMs ?? Infinity),
    );
  const winner = hits[0] ?? null;
  if (winner) winner.money += WIN_REWARD;
  const resultRows = [...room.players.values()]
    .filter((player) => player.participating)
    .map((player) => {
      const rankIndex = hits.findIndex((hit) => hit.id === player.id);
      const status: "hit" | "foul" | "away" | "timeout" =
        player.shotStatus ?? (player.roundInvalid ? "away" : "timeout");
      return {
        playerId: player.id,
        playerName: player.name,
        reactionMs: player.shotReactionMs,
        status,
        rank: status === "hit" && rankIndex >= 0 ? rankIndex + 1 : null,
      };
    });
  room.roundState = {
    ...room.roundState,
    results: resultRows,
    winnerPlayerId: winner?.id ?? null,
  };
  setRoomPhase(room, "result");
  touchRoom(room);
  emitRoom(io, room);
}

function scheduleRoundExpiry(io: GameServer, room: InternalRoom): void {
  if (!room.roundState?.targetExpiresAt) return;
  const roomCode = room.code;
  const roundId = room.roundState.id;
  const timer = setTimeout(
    () => {
      settlementTimers.delete(roomCode);
      const current = rooms.get(roomCode);
      if (
        !current ||
        current.roundState?.id !== roundId ||
        current.phase !== "duel"
      )
        return;
      finalizeRound(io, current);
    },
    Math.max(0, room.roundState.targetExpiresAt - Date.now() + 50),
  );
  timer.unref();
  settlementTimers.set(roomCode, timer);
}

function scheduleShotSettlement(io: GameServer, room: InternalRoom): void {
  if (settlementTimers.has(room.code)) return;
  const roundId = room.roundState?.id;
  if (!roundId) return;
  const timer = setTimeout(() => {
    settlementTimers.delete(room.code);
    const current = rooms.get(room.code);
    if (
      !current ||
      current.roundState?.id !== roundId ||
      current.phase !== "duel"
    )
      return;
    finalizeRound(io, current);
  }, SHOT_SETTLEMENT_MS);
  timer.unref();
  settlementTimers.set(room.code, timer);
}

function scheduleDuelStart(io: GameServer, room: InternalRoom): void {
  clearPhaseTimer(room.code);

  const duelStartsAt = room.timeline.duelStartsAt;
  if (room.phase !== "countdown" || duelStartsAt === null) return;

  const revision = room.flowRevision;
  const timer = setTimeout(
    () => {
      phaseTimers.delete(room.code);

      const current = rooms.get(room.code);
      if (
        !current ||
        current.phase !== "countdown" ||
        current.flowRevision !== revision ||
        current.timeline.duelStartsAt !== duelStartsAt
      ) {
        return;
      }

      if (connectedParticipantCount(current) < 2) {
        resetRoomToLobby(current, { clearReady: true });
      } else {
        setRoomPhase(current, "duel", duelStartsAt);
        const cards = buildDuelCards(current, duelStartsAt);
        const target = cards.find((card) => card.isTarget) ?? null;
        current.roundState = {
          id: randomBytes(10).toString("hex"),
          cards,
          targetAppearsAt: target?.appearsAt ?? null,
          targetExpiresAt: target?.disappearsAt ?? null,
          results: [],
          winnerPlayerId: null,
        };
        for (const player of current.players.values()) {
          player.roundInvalid = !player.connected || !player.participating;
          player.shotReactionMs = null;
          player.shotStatus = null;
        }
        io.to(current.code).emit("game:sequence", {
          roomCode: current.code,
          flowRevision: current.flowRevision,
          round: current.round,
          roundState: current.roundState,
        });
        scheduleRoundExpiry(io, current);
      }

      touchRoom(current);
      emitRoom(io, current);
    },
    Math.max(0, duelStartsAt - Date.now()),
  );

  timer.unref();
  phaseTimers.set(room.code, timer);
}

function resetToLobbyAfterMasterLoss(room: InternalRoom): void {
  if (room.phase !== "master-select" && room.phase !== "keyword") return;
  resetRoomToLobby(room, { clearReady: false });
}

function removePlayer(
  io: GameServer,
  room: InternalRoom,
  playerId: string,
): void {
  const player = room.players.get(playerId);
  if (!player) return;

  if (player.isMaster) resetToLobbyAfterMasterLoss(room);
  room.players.delete(playerId);

  if (isRoundInProgress(room.phase) && connectedParticipantCount(room) < 2) {
    resetRoomToLobby(room, { clearReady: true });
  }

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
    roundInvalid: false,
    shotReactionMs: null,
    shotStatus: null,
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

    socket.on("clock:sync", ({ clientSentAt, sequence }, ack) => {
      const serverReceivedAt = Date.now();
      ack({
        clientSentAt,
        sequence,
        serverReceivedAt,
        serverSentAt: Date.now(),
      });
    });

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
      const now = Date.now();
      const room: InternalRoom = {
        code,
        phase: "lobby",
        players: new Map([[player.id, player]]),
        targetKeyword: null,
        round: 1,
        createdAt: now,
        flowRevision: 0,
        timeline: createLobbyTimeline(now),
        roundState: null,
        lastActivityAt: now,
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

    socket.on("room:join", ({ code, name, playerId, reconnectToken }, ack) => {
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
    });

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
      setRoomPhase(found.room, "master-select");
      touchRoom(found.room);
      emitRoom(io, found.room);
      io.to(master.socketId).emit("master:selected", {
        message: "あなたが今回のマスターです",
      });

      const roomCode = found.room.code;
      const selectionRevision = found.room.flowRevision;
      setTimeout(() => {
        const room = rooms.get(roomCode);
        if (
          !room ||
          room.phase !== "master-select" ||
          room.flowRevision !== selectionRevision
        ) {
          return;
        }

        const activeMaster = [...room.players.values()].find(
          (player) => player.isMaster && player.connected,
        );
        if (!activeMaster) {
          resetToLobbyAfterMasterLoss(room);
        } else {
          setRoomPhase(room, "keyword");
        }

        touchRoom(room);
        emitRoom(io, room);
      }, 2_200).unref();

      ack?.({ ok: true });
    });

    socket.on("game:start", (ack) => {
      const found = findPlayer(socket);
      if (
        !found ||
        !found.player.isHost ||
        !found.player.connected ||
        found.room.phase !== "armed"
      ) {
        ack?.({
          ok: false,
          error: "接続中のホストだけが決闘を開始できます",
        });
        return;
      }

      if (connectedParticipantCount(found.room) < 2) {
        ack?.({
          ok: false,
          error: "接続中の決闘参加者が2人以上必要です",
        });
        return;
      }

      const targetKeyword = found.room.targetKeyword;
      if (!targetKeyword) {
        ack?.({
          ok: false,
          error: "標的が設定されていません",
        });
        return;
      }

      const now = Date.now();
      setRoomPhase(found.room, "countdown", now);
      found.room.timeline = createCountdownTimeline(now);
      touchRoom(found.room);
      scheduleDuelStart(io, found.room);
      emitRoom(io, found.room);
      io.to(found.room.code).emit("game:countdown", {
        roomCode: found.room.code,
        flowRevision: found.room.flowRevision,
        round: found.room.round,
        targetKeyword,
        timeline: { ...found.room.timeline },
      });
      ack?.({ ok: true });
    });

    socket.on("game:reset", (ack) => {
      const found = findPlayer(socket);
      if (
        !found ||
        !found.player.isHost ||
        !found.player.connected ||
        !["armed", "countdown", "duel", "result"].includes(found.room.phase)
      ) {
        ack?.({
          ok: false,
          error: "接続中のホストだけが決闘をリセットできます",
        });
        return;
      }

      resetRoomToLobby(found.room, { clearReady: true });
      touchRoom(found.room);
      emitRoom(io, found.room);
      ack?.({ ok: true });
    });

    socket.on("player:visibility", ({ visible }) => {
      const found = findPlayer(socket);
      if (
        !found ||
        !isRoundInProgress(found.room.phase) ||
        !found.player.participating
      )
        return;
      if (!visible) {
        found.player.roundInvalid = true;
        found.player.shotStatus = "away";
        emitRoom(io, found.room);
      }
    });

    socket.on("game:shoot", ({ roundId, reactionMs, visible }, ack) => {
      const found = findPlayer(socket);
      if (!found || found.room.phase !== "duel" || !found.room.roundState) {
        ack?.({ ok: false, error: "発砲を受け付けられません" });
        return;
      }
      const roundState = found.room.roundState;
      if (roundState.id !== roundId || !found.player.participating) {
        ack?.({ ok: false, error: "ラウンド情報が一致しません" });
        return;
      }
      if (found.player.shotStatus !== null) {
        ack?.({ ok: false, error: "発砲は1回だけです" });
        return;
      }
      const now = Date.now();
      if (!visible || found.player.roundInvalid) {
        found.player.roundInvalid = true;
        found.player.shotStatus = "away";
        ack?.({ ok: false, error: "画面が非表示になったため無効です" });
        emitRoom(io, found.room);
        return;
      }
      if (
        roundState.targetAppearsAt === null ||
        now < roundState.targetAppearsAt
      ) {
        found.player.shotStatus = "foul";
        found.player.shotReactionMs = null;
        ack?.({ ok: false, error: "フライング！標的が出る前です" });
        emitRoom(io, found.room);
        return;
      }
      if (
        roundState.targetExpiresAt === null ||
        now > roundState.targetExpiresAt + 500
      ) {
        ack?.({ ok: false, error: "発砲受付時間を過ぎています" });
        return;
      }
      const safeReaction = Math.round(Number(reactionMs));
      const authoritativeElapsed = now - roundState.targetAppearsAt;
      if (
        !Number.isFinite(safeReaction) ||
        safeReaction < 0 ||
        safeReaction > TARGET_WINDOW_MS ||
        Math.abs(safeReaction - authoritativeElapsed) > 1_200
      ) {
        ack?.({ ok: false, error: "反応時間を検証できませんでした" });
        return;
      }
      found.player.shotStatus = "hit";
      found.player.shotReactionMs = safeReaction;
      touchRoom(found.room);
      emitRoom(io, found.room);
      scheduleShotSettlement(io, found.room);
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
      setRoomPhase(found.room, "armed");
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

      if (
        isRoundInProgress(found.room.phase) &&
        connectedParticipantCount(found.room) < 2
      ) {
        resetRoomToLobby(found.room, { clearReady: true });
      }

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
    console.log(`> Wild West Duel (${mode}) ready on http://localhost:${port}`);
  });
}

main().catch((error: unknown) => {
  console.error("Failed to start Wild West Duel", error);
  process.exitCode = 1;
});
