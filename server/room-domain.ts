import {
  MAX_PLAYER_NAME_LENGTH,
  ROOM_CODE_LENGTH,
  TARGET_KEYWORDS,
  type Player,
  type RoomStats,
  type TargetKeyword,
} from "../types/game";

const roomCodePattern = new RegExp(
  `^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{${ROOM_CODE_LENGTH}}$`,
);
const controlCharacters = /[\u0000-\u001F\u007F-\u009F]/gu;
const zeroWidthCharacters = /[\u200B-\u200D\u2060\uFEFF]/gu;

export function normalizePlayerName(value: unknown): string {
  const normalized = String(value ?? "")
    .normalize("NFKC")
    .replace(controlCharacters, "")
    .replace(zeroWidthCharacters, "")
    .trim()
    .replace(/\s+/gu, " ");

  return Array.from(normalized).slice(0, MAX_PLAYER_NAME_LENGTH).join("");
}

export function normalizeRoomCode(value: unknown): string {
  const normalized = String(value ?? "")
    .normalize("NFKC")
    .trim()
    .toUpperCase();

  return roomCodePattern.test(normalized) ? normalized : "";
}

export function normalizeTargetKeyword(
  value: unknown,
): TargetKeyword | null {
  const normalized = String(value ?? "").normalize("NFKC").trim();

  return TARGET_KEYWORDS.includes(normalized as TargetKeyword)
    ? (normalized as TargetKeyword)
    : null;
}

function normalizedNameKey(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase("ja-JP");
}

export function isPlayerNameTaken(
  players: Iterable<Pick<Player, "id" | "name">>,
  candidate: string,
  excludedPlayerId?: string,
): boolean {
  const candidateKey = normalizedNameKey(candidate);

  for (const player of players) {
    if (player.id === excludedPlayerId) continue;
    if (normalizedNameKey(player.name) === candidateKey) return true;
  }

  return false;
}

export function getRoomStats(players: Iterable<Player>): RoomStats {
  let totalPlayers = 0;
  let connectedPlayers = 0;
  let readyPlayers = 0;
  let participatingPlayers = 0;

  for (const player of players) {
    totalPlayers += 1;
    if (player.connected) connectedPlayers += 1;
    if (player.connected && player.ready) readyPlayers += 1;
    if (player.participating) participatingPlayers += 1;
  }

  return {
    totalPlayers,
    connectedPlayers,
    readyPlayers,
    participatingPlayers,
  };
}
