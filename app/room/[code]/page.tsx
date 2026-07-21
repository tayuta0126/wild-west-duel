"use client";

import { motion } from "framer-motion";
import {
  Check,
  Copy,
  Crown,
  LogOut,
  Play,
  Radio,
  RotateCcw,
  Settings,
  Shield,
  Target,
  Crosshair,
  Trophy,
  Users,
} from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";

import { WesternButton } from "@/components/ui/western-button";
import { scheduleCountdownCues, unlockGameAudio } from "@/lib/game-audio";
import { calibrateServerClock } from "@/lib/server-clock";
import { getSocket } from "@/lib/socket";
import {
  getCountdownAnimationElapsed,
  getCountdownPresentationSchedule,
} from "@/shared/countdown-presentation";
import {
  createCoarseServerClockCalibration,
  getSyncedServerNow,
  type ServerClockCalibration,
} from "@/shared/server-clock";
import {
  MAX_PLAYERS,
  TARGET_KEYWORDS,
  type OperationAck,
  type RoomAck,
  type RoomState,
  type DuelCard,
} from "@/types/game";
import type {
  CountdownSync,
  DuelSequenceSync,
  ServerHello,
} from "@/types/socket";

const keywords = TARGET_KEYWORDS;
const countdownSchedule = getCountdownPresentationSchedule();

type Identity = {
  playerId: string;
  reconnectToken: string;
  name: string;
};

type ConnectionState = "connecting" | "online" | "reconnecting" | "offline";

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
  const [clockCalibration, setClockCalibration] =
    useState<ServerClockCalibration | null>(null);
  const [countdownSync, setCountdownSync] = useState<CountdownSync | null>(
    null,
  );
  const [countdownAnimation, setCountdownAnimation] = useState<{
    flowRevision: number;
    elapsedMs: number;
  } | null>(null);
  const clockCalibrationRef = useRef<ServerClockCalibration | null>(null);
  const countdownSyncRef = useRef<CountdownSync | null>(null);
  const [duelSequence, setDuelSequence] = useState<DuelSequenceSync | null>(
    null,
  );
  const [duelNow, setDuelNow] = useState(() => Date.now());
  const [hasShot, setHasShot] = useState(false);
  const targetRenderedAtRef = useRef<number | null>(null);
  const targetCardIdRef = useRef<string | null>(null);

  const inviteUrl =
    typeof window === "undefined"
      ? ""
      : `${window.location.origin}/?room=${code}`;

  useEffect(() => {
    const unlock = () => {
      void unlockGameAudio();
    };

    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);

    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  useEffect(() => {
    const reportVisibility = () => {
      getSocket().emit("player:visibility", {
        visible: document.visibilityState === "visible" && document.hasFocus(),
      });
    };
    document.addEventListener("visibilitychange", reportVisibility);
    window.addEventListener("focus", reportVisibility);
    window.addEventListener("blur", reportVisibility);
    return () => {
      document.removeEventListener("visibilitychange", reportVisibility);
      window.removeEventListener("focus", reportVisibility);
      window.removeEventListener("blur", reportVisibility);
    };
  }, []);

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
    let disposed = false;
    let clockSyncGeneration = 0;
    let roundTimingLocked = false;

    const synchronizeClock = async (
      sampleCount = 7,
      options: {
        allowDuringRound?: boolean;
        applyBeforeServerTime?: number;
      } = {},
    ) => {
      const generation = ++clockSyncGeneration;

      try {
        const calibration = await calibrateServerClock(socket, sampleCount);
        if (
          disposed ||
          generation !== clockSyncGeneration ||
          (roundTimingLocked && !options.allowDuringRound)
        ) {
          return;
        }

        const calibratedServerNow = getSyncedServerNow(
          calibration,
          performance.now(),
        );
        if (
          options.applyBeforeServerTime !== undefined &&
          calibratedServerNow >= options.applyBeforeServerTime - 120
        ) {
          return;
        }

        clockCalibrationRef.current = calibration;
        setClockCalibration(calibration);

        const activeCountdown = countdownSyncRef.current;
        if (activeCountdown) {
          setCountdownAnimation({
            flowRevision: activeCountdown.flowRevision,
            elapsedMs: getCountdownAnimationElapsed(
              activeCountdown.timeline,
              calibratedServerNow,
              countdownSchedule.totalDurationMs,
            ),
          });
        }
      } catch {
        // The coarse server:hello anchor remains available until a retry succeeds.
      }
    };

    const acceptRoomState = (state: RoomState) => {
      roundTimingLocked = state.phase === "countdown" || state.phase === "duel";
      if (state.phase === "lobby" || state.phase === "armed") {
        setDuelSequence(null);
        setHasShot(false);
        targetRenderedAtRef.current = null;
        targetCardIdRef.current = null;
      }
      setRoom(state);

      if (state.phase === "countdown" || state.phase === "duel") {
        setCountdownAnimation((current) =>
          current
            ? current
            : {
                flowRevision: state.flowRevision,
                elapsedMs: getCountdownAnimationElapsed(
                  state.timeline,
                  state.serverTime,
                  countdownSchedule.totalDurationMs,
                ),
              },
        );
      } else {
        countdownSyncRef.current = null;
        setCountdownAnimation(null);
      }

      setCountdownSync((current) => {
        if (!current) return null;
        if (
          state.phase === "lobby" ||
          state.flowRevision > current.flowRevision
        ) {
          countdownSyncRef.current = null;
          return null;
        }
        return current;
      });
    };

    const joinRoom = () => {
      setConnectionState("online");
      void synchronizeClock();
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
        acceptRoomState(result.room);
      });
    };

    const onState = (state: RoomState) => {
      if (state.code === code) acceptRoomState(state);
    };
    const onHello = (hello: ServerHello) => {
      const clientReceivedAt = Date.now();
      const clientPerformanceAt = performance.now();
      setServerHello(hello);
      const coarseCalibration = createCoarseServerClockCalibration(
        hello.serverTime,
        clientReceivedAt,
        clientPerformanceAt,
      );
      if (!clockCalibrationRef.current) {
        clockCalibrationRef.current = coarseCalibration;
      }
      setClockCalibration((current) => current ?? coarseCalibration);
    };
    const onCountdown = (payload: CountdownSync) => {
      if (payload.roomCode !== code) return;

      roundTimingLocked = true;
      countdownSyncRef.current = payload;
      setCountdownSync((current) =>
        !current || payload.flowRevision >= current.flowRevision
          ? payload
          : current,
      );

      const calibration = clockCalibrationRef.current;
      const estimatedServerNow = calibration
        ? getSyncedServerNow(calibration, performance.now())
        : payload.timeline.phaseStartedAt;
      setCountdownAnimation((current) =>
        !current || payload.flowRevision >= current.flowRevision
          ? {
              flowRevision: payload.flowRevision,
              elapsedMs: getCountdownAnimationElapsed(
                payload.timeline,
                estimatedServerNow,
                countdownSchedule.totalDurationMs,
              ),
            }
          : current,
      );

      const countdownStartsAt = payload.timeline.countdownStartsAt;
      if (countdownStartsAt !== null) {
        void synchronizeClock(5, {
          allowDuringRound: true,
          applyBeforeServerTime: countdownStartsAt,
        });
      }
    };
    const onSequence = (payload: DuelSequenceSync) => {
      if (payload.roomCode !== code) return;
      setDuelSequence(payload);
      setHasShot(false);
      targetRenderedAtRef.current = null;
      targetCardIdRef.current = null;
    };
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
    socket.on("game:countdown", onCountdown);
    socket.on("game:sequence", onSequence);
    socket.on("master:selected", onMaster);

    const resyncTimer = window.setInterval(() => {
      if (socket.connected) void synchronizeClock(3);
    }, 30_000);

    if (socket.connected) joinRoom();
    else socket.connect();

    return () => {
      disposed = true;
      clockSyncGeneration += 1;
      window.clearInterval(resyncTimer);
      socket.off("connect", joinRoom);
      socket.off("disconnect", onDisconnect);
      socket.off("connect_error", onConnectError);
      socket.off("server:hello", onHello);
      socket.off("room:state", onState);
      socket.off("game:countdown", onCountdown);
      socket.off("game:sequence", onSequence);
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

  const roomRevision = room?.flowRevision ?? 0;
  const countdownPacket =
    countdownSync && countdownSync.flowRevision >= roomRevision
      ? countdownSync
      : null;
  const activeTimeline = countdownPacket?.timeline ?? room?.timeline ?? null;
  const activeRound = countdownPacket?.round ?? room?.round ?? 1;
  const activeTarget = countdownPacket?.targetKeyword ?? room?.targetKeyword;
  const activePhase = countdownPacket ? "countdown" : room?.phase;
  const countdownStartsAt = activeTimeline?.countdownStartsAt ?? null;
  const duelStartsAt = activeTimeline?.duelStartsAt ?? null;

  const hasCountdownTimeline =
    countdownStartsAt !== null &&
    duelStartsAt !== null &&
    (activePhase === "countdown" || activePhase === "duel");
  const countdownAnimationStyle = {
    "--countdown-elapsed": `${countdownAnimation?.elapsedMs ?? 0}ms`,
    "--countdown-total": `${countdownSchedule.totalDurationMs}ms`,
  } as CSSProperties;

  const activeRoundState = room?.roundState ?? duelSequence?.roundState ?? null;
  const activeCard: DuelCard | null = useMemo(() => {
    if (!activeRoundState) return null;
    return (
      activeRoundState.cards.find(
        (card) => duelNow >= card.appearsAt && duelNow < card.disappearsAt,
      ) ?? null
    );
  }, [activeRoundState, duelNow]);

  useEffect(() => {
    if (room?.phase !== "duel") return;
    const tick = () => {
      const calibration = clockCalibrationRef.current;
      setDuelNow(
        calibration
          ? getSyncedServerNow(calibration, performance.now())
          : Date.now(),
      );
    };
    tick();
    const timer = window.setInterval(tick, 40);
    return () => window.clearInterval(timer);
  }, [room?.phase]);

  useEffect(() => {
    if (!activeCard?.isTarget) return;
    if (targetCardIdRef.current === activeCard.id) return;
    targetCardIdRef.current = activeCard.id;
    targetRenderedAtRef.current = performance.now();
  }, [activeCard]);

  const shoot = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!activeRoundState || hasShot) return;
    const renderedAt = targetRenderedAtRef.current;
    const reactionMs = renderedAt === null ? -1 : event.timeStamp - renderedAt;
    setHasShot(true);
    getSocket().emit(
      "game:shoot",
      {
        roundId: activeRoundState.id,
        reactionMs,
        visible: document.visibilityState === "visible" && document.hasFocus(),
      },
      handleActionResult,
    );
  };

  useEffect(() => {
    if (
      !clockCalibration ||
      countdownStartsAt === null ||
      duelStartsAt === null
    ) {
      return;
    }

    const serverNow = getSyncedServerNow(clockCalibration, performance.now());

    return scheduleCountdownCues(
      {
        countdownStartsAt,
        duelStartsAt,
      },
      serverNow,
    );
  }, [clockCalibration, countdownStartsAt, duelStartsAt]);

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
              ? `Socket protocol v${serverHello.protocolVersion}${
                  clockCalibration &&
                  Number.isFinite(clockCalibration.roundTripMs)
                    ? ` · clock RTT ${Math.round(clockCalibration.roundTripMs)}ms`
                    : ""
                }`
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
              <span>
                {room.stats.totalPlayers}/{MAX_PLAYERS}
              </span>
            </div>
            <div className="player-list">
              {room.players.map((player, index) => (
                <motion.div
                  layout
                  key={player.id}
                  className={`player-row ${
                    player.connected && player.ready ? "is-ready" : ""
                  } ${!player.connected ? "is-offline" : ""}`}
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
                    className={`ready-badge ${
                      player.connected && player.ready ? "active" : ""
                    }`}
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
                  onClick={() => {
                    void unlockGameAudio();
                    getSocket().emit(
                      "player:ready",
                      { ready: !me.ready },
                      handleActionResult,
                    );
                  }}
                  variant={me.ready ? "secondary" : "primary"}
                  disabled={connectionState !== "online"}
                >
                  {me.ready ? "READYを解除" : "READY"}
                </WesternButton>
                {me.isHost && (
                  <WesternButton
                    onClick={() => {
                      void unlockGameAudio();
                      getSocket().emit("game:set", handleActionResult);
                    }}
                    icon={Settings}
                    disabled={readyCount < 2 || connectionState !== "online"}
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
                  onClick={() => {
                    void unlockGameAudio();
                    getSocket().emit(
                      "master:keyword",
                      { keyword },
                      handleActionResult,
                    );
                  }}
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
                  {participantCount}
                  人の決闘参加者。全端末へ同じ開始時刻を送信します。
                </p>
                <div className="armed-controls">
                  {me.isHost ? (
                    <>
                      <WesternButton
                        onClick={() => {
                          void unlockGameAudio();
                          getSocket().emit("game:start", handleActionResult);
                        }}
                        icon={Play}
                        disabled={connectionState !== "online"}
                      >
                        START — 決闘開始
                      </WesternButton>
                      <WesternButton
                        variant="secondary"
                        onClick={() =>
                          getSocket().emit("game:reset", handleActionResult)
                        }
                        icon={RotateCcw}
                      >
                        ロビーへ戻す
                      </WesternButton>
                    </>
                  ) : (
                    <div className="phase-message armed-wait">
                      <Radio size={24} />
                      <div>
                        <strong>ホストのSTARTを待機中</strong>
                        <span>カウントダウンは全端末で同期されます。</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {room.phase === "countdown" && (
              <>
                <div className="phase-message">
                  <Radio size={27} />
                  <div>
                    <strong>同期カウントダウン進行中</strong>
                    <span>サーバー時刻を基準に全端末で進行しています。</span>
                  </div>
                </div>
                {me.isHost && (
                  <WesternButton
                    variant="secondary"
                    onClick={() =>
                      getSocket().emit("game:reset", handleActionResult)
                    }
                    icon={RotateCcw}
                  >
                    中止
                  </WesternButton>
                )}
              </>
            )}

            {room.phase === "duel" && (
              <div className="duel-arena">
                <div className="duel-arena-header">
                  <span>ROUND {room.round}</span>
                  <strong>TARGET: {room.targetKeyword}</strong>
                </div>
                <button
                  type="button"
                  className={`shooting-stage ${activeCard?.isTarget ? "target-live" : ""}`}
                  onPointerDown={shoot}
                  disabled={hasShot || !me.participating}
                  aria-label="撃つ"
                >
                  {activeCard ? (
                    <motion.div
                      key={activeCard.id}
                      className="duel-card"
                      initial={{ scale: 0.65, opacity: 0, rotate: -5 }}
                      animate={{ scale: 1, opacity: 1, rotate: 0 }}
                    >
                      <span>{activeCard.emoji}</span>
                      <strong>{activeCard.label}</strong>
                      <small>
                        {activeCard.isTarget ? "FIRE!" : "DON'T SHOOT"}
                      </small>
                    </motion.div>
                  ) : (
                    <div className="duel-waiting">
                      <Crosshair size={54} />
                      <strong>
                        {hasShot ? "SHOT SENT" : "WATCH THE TARGET"}
                      </strong>
                      <span>フェイクでは撃つな</span>
                    </div>
                  )}
                </button>
              </div>
            )}

            {room.phase === "result" && room.roundState && (
              <div className="result-board">
                <Trophy size={38} />
                <h2>ROUND RESULT</h2>
                {room.roundState.results.map((result) => (
                  <div
                    className={`result-row status-${result.status}`}
                    key={result.playerId}
                  >
                    <strong>
                      {result.rank ? `#${result.rank}` : "—"}{" "}
                      {result.playerName}
                    </strong>
                    <span>
                      {result.status === "hit" && result.reactionMs !== null
                        ? `${result.reactionMs} ms`
                        : result.status.toUpperCase()}
                    </span>
                  </div>
                ))}
                {me.isHost && (
                  <WesternButton
                    variant="secondary"
                    onClick={() =>
                      getSocket().emit("game:reset", handleActionResult)
                    }
                    icon={RotateCcw}
                  >
                    次のラウンドへ
                  </WesternButton>
                )}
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
            <span>同じWi-FiならPCのIPアドレスでアクセスしてください</span>
          </div>

          <div className="saloon-panel rules-panel">
            <p>HOUSE RULES</p>
            <h2>決闘の掟</h2>
            <ol>
              <li>READYで参加を確定</li>
              <li>SETでマスターを抽選</li>
              <li>マスターが標的を設定</li>
              <li>STARTで全端末を同期</li>
            </ol>
          </div>

          <button type="button" className="leave-button" onClick={leaveRoom}>
            <LogOut size={17} />
            酒場を出る
          </button>
        </aside>
      </section>

      {hasCountdownTimeline && activeTimeline && (
        <div
          className="countdown-overlay"
          style={countdownAnimationStyle}
          aria-hidden="true"
        >
          <div className="countdown-vignette" aria-hidden="true" />
          {countdownSchedule.stages.map((stage) => {
            const label =
              stage.id === "standby"
                ? "STAND BY"
                : stage.id === "draw"
                  ? "DRAW!"
                  : stage.id;
            const detail =
              stage.id === "standby"
                ? "手をホルスターへ"
                : stage.id === "draw"
                  ? `TARGET: ${activeTarget}`
                  : "まだ撃つな";
            const stageStyle = {
              "--stage-start": `${stage.startMs}ms`,
              "--stage-duration": `${stage.durationMs}ms`,
            } as CSSProperties;

            return (
              <div
                className={`countdown-stage frame-${stage.id}`}
                style={stageStyle}
                key={stage.id}
              >
                <div className="countdown-card">
                  <small>ROUND {activeRound}</small>
                  <strong>{label}</strong>
                  <span>{detail}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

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
