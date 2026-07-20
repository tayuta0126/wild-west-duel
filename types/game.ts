export const MAX_PLAYERS = 24;
export const MAX_PLAYER_NAME_LENGTH = 20;
export const ROOM_CODE_LENGTH = 6;

export const TARGET_KEYWORDS = [
  "保安官",
  "馬",
  "サボテン",
  "拳銃",
  "カウボーイハット",
  "酒場",
  "金貨",
  "列車",
  "バッファロー",
  "ブーツ",
] as const;

export type TargetKeyword = (typeof TARGET_KEYWORDS)[number];

export type RoomPhase = "lobby" | "master-select" | "keyword" | "armed";

export type Player = {
  id: string;
  name: string;
  ready: boolean;
  connected: boolean;
  participating: boolean;
  isHost: boolean;
  isMaster: boolean;
  money: number;
};

export type RoomStats = {
  totalPlayers: number;
  connectedPlayers: number;
  readyPlayers: number;
  participatingPlayers: number;
};

export type RoomState = {
  code: string;
  phase: RoomPhase;
  players: Player[];
  stats: RoomStats;
  targetKeyword: TargetKeyword | null;
  round: number;
  createdAt: number;
};

export type RoomAck =
  | {
      ok: true;
      room: RoomState;
      playerId: string;
      reconnectToken: string;
    }
  | { ok: false; error: string };

export type OperationAck = { ok: true } | { ok: false; error: string };
