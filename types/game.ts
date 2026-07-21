export const MAX_PLAYERS = 24;
export const MAX_PLAYER_NAME_LENGTH = 20;
export const ROOM_CODE_LENGTH = 6;

export const COUNTDOWN_SECONDS = 3;
export const COUNTDOWN_LEAD_IN_MS = 2_500;
export const DRAW_REVEAL_MS = 900;
export const CARD_DISPLAY_MS = 900;
export const TARGET_WINDOW_MS = 3_000;
export const SHOT_SETTLEMENT_MS = 650;
export const WIN_REWARD = 250;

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

export type RoomPhase =
  | "lobby"
  | "master-select"
  | "keyword"
  | "armed"
  | "countdown"
  | "duel"
  | "result";

export type RoomTimeline = {
  phaseStartedAt: number;
  countdownStartsAt: number | null;
  duelStartsAt: number | null;
};

export type DuelCard = {
  id: string;
  label: string;
  emoji: string;
  isTarget: boolean;
  appearsAt: number;
  disappearsAt: number;
};

export type ShotResult = {
  playerId: string;
  playerName: string;
  reactionMs: number | null;
  status: "hit" | "foul" | "away" | "timeout";
  rank: number | null;
};

export type RoundState = {
  id: string;
  cards: DuelCard[];
  targetAppearsAt: number | null;
  targetExpiresAt: number | null;
  results: ShotResult[];
  winnerPlayerId: string | null;
};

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
  serverTime: number;
  flowRevision: number;
  timeline: RoomTimeline;
  roundState: RoundState | null;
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
