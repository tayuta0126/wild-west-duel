"use client";

import { motion } from "framer-motion";
import {
  Check,
  Copy,
  Crown,
  LogOut,
  Radio,
  Settings,
  Shield,
  Target,
  Users,
} from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useMemo, useState } from "react";

import { WesternButton } from "@/components/ui/western-button";
import { getSocket } from "@/lib/socket";
import {
  MAX_PLAYERS,
  TARGET_KEYWORDS,
  type OperationAck,
  type RoomAck,
  type RoomState,
} from "@/types/game";
import type { ServerHello } from "@/types/socket";

const keywords = TARGET_KEYWORDS;

type Identity = {
  playerId: string;
  reconnectToken: string;
  name: string;
};

type ConnectionState =
  | "connecting"
  | "online"
  | "reconnecting"
  | "offline";

export default function RoomPage() {
  const params = useParams<{ code: string }>();
  const router = useRouter();
  const code = String(params.code).toUpperCase();

  const [room, setRoom] = useState<RoomState | null>(null);
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [keyword, setKeyword] = useState<(typeof keywords)[number]>(
    keywords[0],
  );
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [masterNotice, setMasterNotice] = useState(false);
  const [connectionState, setConnectionState] =
    useState<ConnectionState>("connecting");
  const [serverHello, setServerHello] = useState<ServerHello | null>(null);

  const inviteUrl =
    typeof window === "undefined"
      ? ""
      : `${window.location.origin}/?room=${code}`;

  useEffect(() => {
    const raw = sessionStorage.getItem(`wwd:${code}`);
    if (!raw) {
      router.replace(`/?room=${code}`);
      return;
    }

    let stored: Identity;
    try {
      stored = JSON.parse(raw) as Identity;
    } catch {
      sessionStorage.removeItem(`wwd:${code}`);
      router.replace(`/?room=${code}`);
      return;
    }

    const socket = getSocket();

    const joinRoom = () => {
      setConnectionState("online");
      socket.emit("room:join", { code, ...stored }, (result: RoomAck) => {
        if (!result.ok) {
          setError(result.error);
          return;
        }

        setError("");
        const refreshedIdentity: Identity = {
          playerId: result.playerId,
          reconnectToken: result.reconnectToken,
          name: stored.name,
        };
        sessionStorage.setItem(
          `wwd:${code}`,
          JSON.stringify(refreshedIdentity),
        );
        setIdentity(refreshedIdentity);
        setRoom(result.room);
      });
    };

    const onState = (state: RoomState) => {
      if (state.code === code) setRoom(state);
    };
    const onHello = (hello: ServerHello) => setServerHello(hello);
    const onMaster = () => {
      setMasterNotice(true);
      window.setTimeout(() => setMasterNotice(false), 2_600);
    };
    const onDisconnect = () => {
      setConnectionState(socket.active ? "reconnecting" : "offline");
    };
    const onConnectError = () => {
      setConnectionState(socket.active ? "reconnecting" : "offline");
    };

    socket.on("connect", joinRoom);
    socket.on("disconnect", onDisconnect);
    socket.on("connect_error", onConnectError);
    socket.on("server:hello", onHello);
    socket.on("room:state", onState);
    socket.on("master:selected", onMaster);

    if (socket.connected) joinRoom();
    else socket.connect();

    return () => {
      socket.off("connect", joinRoom);
      socket.off("disconnect", onDisconnect);
      socket.off("connect_error", onConnectError);
      socket.off("server:hello", onHello);
      socket.off("room:state", onState);
      socket.off("master:selected", onMaster);
    };
  }, [code, router]);

  const me = useMemo(
    () => room?.players.find((player) => player.id === identity?.playerId),
    [room, identity],
  );
  const readyCount = room?.stats.readyPlayers ?? 0;
  const connectedCount = room?.stats.connectedPlayers ?? 0;
  const participantCount = room?.stats.participatingPlayers ?? 0;

  const handleActionResult = (result: OperationAck) => {
    if (!result.ok) {
      setError(result.error);
      return;
    }

    setError("");
  };

  const copyInvite = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1_600);
    } catch {
      setError("URLをコピーできませんでした");
    }
  };

  const leaveRoom = () => {
    const socket = getSocket();
    let completed = false;

    const finish = () => {
      if (completed) return;
      completed = true;
      sessionStorage.removeItem(`wwd:${code}`);
      router.push("/");
    };

    if (!socket.connected) {
      finish();
      return;
    }

    socket.emit("room:leave", finish);
    window.setTimeout(finish, 1_200);
  };

  const connectionLabel =
    connectionState === "online"
      ? `ONLINE ${connectedCount}`
      : connectionState === "connecting"
        ? "CONNECTING"
        : connectionState === "reconnecting"
          ? "RECONNECTING"
          : "OFFLINE";

  if (!room || !me) {
    return (
      <main className="room-page">
        <div className="loading-poster">
          {error ||
            (connectionState === "reconnecting"
              ? "荒野の通信を再接続中…"
              : connectionState === "offline"
                ? "通信が切断されました"
                : "荒野の通信を接続中…")}
        </div>
      </main>
    );
  }

  return (
    <main className="room-page">
      <div className="room-sky" aria-hidden="true" />

      <header className="room-header">
        <button
          type="button"
          className="brand-mark room-brand"
          onClick={leaveRoom}
        >
          <span className="brand-star">★</span>
          WILD WEST DUEL
        </button>
        <div
          className="connection-pill"
          data-state={connectionState}
          title={
            serverHello
              ? `Socket protocol v${serverHello.protocolVersion}`
              : "Socket handshake pending"
          }
        >
          <Radio size={15} />
          {connectionLabel}
        </div>
      </header>

      <section className="room-titlebar">
        <div>
          <p>SALOON ROOM</p>
          <h1>{code}</h1>
        </div>
        <button type="button" className="copy-code" onClick={copyInvite}>
          {copied ? <Check size={18} /> : <Copy size={18} />}
          {copied ? "COPIED" : "招待URLをコピー"}
        </button>
      </section>

      <section className="room-grid">
        <div className="lobby-main">
          <div className="room-metrics">
            <div>
              <Users size={21} />
              <span>接続中</span>
              <strong>{connectedCount}</strong>
            </div>
            <div>
              <Shield size={21} />
              <span>READY</span>
              <strong>{readyCount}</strong>
            </div>
            <div>
              <Target size={21} />
              <span>ROUND</span>
              <strong>{room.round}</strong>
            </div>
          </div>

          <div className="saloon-panel player-panel">
            <div className="panel-heading">
              <div>
                <p>GUNSLINGERS</p>
                <h2>参加ガンマン</h2>
              </div>
              <span>{room.stats.totalPlayers}/{MAX_PLAYERS}</span>
            </div>
            <div className="player-list">
              {room.players.map((player, index) => (
                <motion.div
                  layout
                  key={player.id}
                  className={`player-row ${player.connected && player.ready ? "is-ready" : ""} ${!player.connected ? "is-offline" : ""}`}
                >
                  <span className="player-rank">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="player-avatar">
                    {player.isMaster
                      ? "★"
                      : player.name.slice(0, 1).toUpperCase()}
                  </span>
                  <div className="player-name">
                    <strong>
                      {player.name}
                      {player.id === me.id ? "（あなた）" : ""}
                    </strong>
                    <small>
                      {player.isHost
                        ? "HOST"
                        : player.isMaster
                          ? "MASTER"
                          : player.connected
                            ? "CONNECTED"
                            : "RECONNECTING"}
                    </small>
                  </div>
                  <span className="money">
                    ${player.money.toLocaleString()}
                  </span>
                  <span
                    className={`ready-badge ${player.connected && player.ready ? "active" : ""}`}
                  >
                    {!player.connected
                      ? "AWAY"
                      : room.phase !== "lobby"
                        ? player.participating
                          ? "DUELIST"
                          : "WATCH"
                        : player.ready
                          ? "READY"
                          : "WAIT"}
                  </span>
                </motion.div>
              ))}
            </div>
          </div>

          <div className="lobby-actions">
            {room.phase === "lobby" && (
              <>
                <WesternButton
                  onClick={() =>
                    getSocket().emit(
                      "player:ready",
                      { ready: !me.ready },
                      handleActionResult,
                    )
                  }
                  variant={me.ready ? "secondary" : "primary"}
                  disabled={connectionState !== "online"}
                >
                  {me.ready ? "READYを解除" : "READY"}
                </WesternButton>
                {me.isHost && (
                  <WesternButton
                    onClick={() =>
                      getSocket().emit("game:set", handleActionResult)
                    }
                    icon={Settings}
                    disabled={
                      readyCount < 2 || connectionState !== "online"
                    }
                  >
                    SET — メンバー決定
                  </WesternButton>
                )}
              </>
            )}

            {room.phase === "master-select" && (
              <div className="phase-message">
                <Crown size={27} />
                <div>
                  <strong>マスター抽選中…</strong>
                  <span>酒場が静まり返る。</span>
                </div>
              </div>
            )}

            {room.phase === "keyword" && me.isMaster && (
              <div className="keyword-setter saloon-panel">
                <p>MASTER&apos;S ORDER</p>
                <h2>今回の標的を選択</h2>
                <div className="keyword-grid">
                  {keywords.map((item) => (
                    <button
                      type="button"
                      key={item}
                      className={keyword === item ? "selected" : ""}
                      onClick={() => setKeyword(item)}
                    >
                      {item}
                    </button>
                  ))}
                </div>
                <WesternButton
                  onClick={() =>
                    getSocket().emit(
                      "master:keyword",
                      { keyword },
                      handleActionResult,
                    )
                  }
                  icon={Target}
                  disabled={connectionState !== "online"}
                >
                  標的をセット
                </WesternButton>
              </div>
            )}

            {room.phase === "keyword" && !me.isMaster && (
              <div className="phase-message">
                <Target size={27} />
                <div>
                  <strong>マスターが標的を選択中</strong>
                  <span>引き金から指を離して待て。</span>
                </div>
              </div>
            )}

            {room.phase === "armed" && (
              <div className="armed-banner">
                <span>TARGET LOCKED</span>
                <strong>{room.targetKeyword}</strong>
                <p>
                  {participantCount}人の決闘参加者で、次のカウントダウンへ進みます。
                </p>
              </div>
            )}
          </div>

          {error && (
            <p className="form-error room-error" role="alert">
              {error}
            </p>
          )}
        </div>

        <aside className="room-sidebar">
          <div className="saloon-panel qr-panel">
            <p>INVITATION</p>
            <h2>仲間を呼ぶ</h2>
            <div className="qr-wrap">
              {inviteUrl && (
                <QRCodeSVG
                  value={inviteUrl}
                  size={156}
                  bgColor="#f4dfb6"
                  fgColor="#28150f"
                />
              )}
            </div>
            <strong>{code}</strong>
            <span>
              同じWi-FiならPCのIPアドレスでアクセスしてください
            </span>
          </div>

          <div className="saloon-panel rules-panel">
            <p>HOUSE RULES</p>
            <h2>決闘の掟</h2>
            <ol>
              <li>READYで参加を確定</li>
              <li>SETでマスターを抽選</li>
              <li>マスターが標的を設定</li>
              <li>標的以外を撃つとお手つき</li>
            </ol>
          </div>

          <button type="button" className="leave-button" onClick={leaveRoom}>
            <LogOut size={17} />
            酒場を出る
          </button>
        </aside>
      </section>

      {masterNotice && (
        <motion.div
          className="master-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <motion.div
            initial={{ scale: 0.7, rotate: -4 }}
            animate={{ scale: 1, rotate: 0 }}
          >
            <Crown size={42} />
            <span>YOU ARE THE MASTER</span>
            <strong>今回の決闘を仕切れ！</strong>
          </motion.div>
        </motion.div>
      )}
    </main>
  );
}
