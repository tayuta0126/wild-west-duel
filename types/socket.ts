import type {
  OperationAck,
  RoomAck,
  RoomState,
  RoomTimeline,
  TargetKeyword,
  RoundState,
} from "./game";

export const SOCKET_PROTOCOL_VERSION = 6 as const;

export type ServerHello = {
  protocolVersion: typeof SOCKET_PROTOCOL_VERSION;
  serverTime: number;
};

export type ClockSyncRequest = {
  clientSentAt: number;
  sequence: number;
};

export type ClockSyncResponse = {
  clientSentAt: number;
  sequence: number;
  serverReceivedAt: number;
  serverSentAt: number;
};

export type CreateRoomPayload = {
  name: string;
};

export type CountdownSync = {
  roomCode: string;
  flowRevision: number;
  round: number;
  targetKeyword: TargetKeyword;
  timeline: RoomTimeline;
};

export type DuelSequenceSync = {
  roomCode: string;
  flowRevision: number;
  round: number;
  roundState: RoundState;
};

export type ShotPayload = {
  roundId: string;
  reactionMs: number;
  visible: boolean;
};

export type JoinRoomPayload = {
  code: string;
  name: string;
  playerId?: string;
  reconnectToken?: string;
};

export interface ServerToClientEvents {
  "server:hello": (payload: ServerHello) => void;
  "room:state": (state: RoomState) => void;
  "master:selected": (payload: { message: string }) => void;
  "keyword:configured": (payload: { keyword: string }) => void;
  "game:countdown": (payload: CountdownSync) => void;
  "game:sequence": (payload: DuelSequenceSync) => void;
}

export interface ClientToServerEvents {
  "clock:sync": (
    payload: ClockSyncRequest,
    ack: (response: ClockSyncResponse) => void,
  ) => void;
  "room:create": (
    payload: CreateRoomPayload,
    ack?: (result: RoomAck) => void,
  ) => void;
  "room:join": (
    payload: JoinRoomPayload,
    ack?: (result: RoomAck) => void,
  ) => void;
  "room:leave": (ack?: (result: OperationAck) => void) => void;
  "player:ready": (
    payload: { ready: boolean },
    ack?: (result: OperationAck) => void,
  ) => void;
  "game:set": (ack?: (result: OperationAck) => void) => void;
  "game:start": (ack?: (result: OperationAck) => void) => void;
  "game:reset": (ack?: (result: OperationAck) => void) => void;
  "player:visibility": (payload: { visible: boolean }) => void;
  "game:shoot": (
    payload: ShotPayload,
    ack?: (result: OperationAck) => void,
  ) => void;
  "master:keyword": (
    payload: { keyword: string },
    ack?: (result: OperationAck) => void,
  ) => void;
}

export type InterServerEvents = Record<never, never>;

export type SocketData = {
  roomCode?: string;
  playerId?: string;
};
