import type { OperationAck, RoomAck, RoomState } from "./game";

export const SOCKET_PROTOCOL_VERSION = 2 as const;

export type ServerHello = {
  protocolVersion: typeof SOCKET_PROTOCOL_VERSION;
  serverTime: number;
};

export type CreateRoomPayload = {
  name: string;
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
}

export interface ClientToServerEvents {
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
