export type RoomPhase = "lobby" | "master-select" | "keyword" | "armed";

export type Player = {
  id: string;
  name: string;
  ready: boolean;
  connected: boolean;
  isHost: boolean;
  isMaster: boolean;
  money: number;
};

export type RoomState = {
  code: string;
  phase: RoomPhase;
  players: Player[];
  targetKeyword: string | null;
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
