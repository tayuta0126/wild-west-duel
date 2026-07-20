"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  BadgeDollarSign,
  DoorOpen,
  Radio,
  ShieldCheck,
  Sparkles,
  Users,
  Volume2,
  X,
} from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { WesternButton } from "@/components/ui/western-button";
import { WesternPanel } from "@/components/ui/western-panel";
import { getSocket } from "@/lib/socket";
import {
  MAX_PLAYER_NAME_LENGTH,
  ROOM_CODE_LENGTH,
  type RoomAck,
} from "@/types/game";

const features = [
  { icon: Users, title: "最大24人", text: "URLを共有してすぐ参加" },
  { icon: Radio, title: "リアルタイム", text: "Socket.IOで全員同期" },
  { icon: ShieldCheck, title: "サーバー判定", text: "参加状態をサーバーで管理" },
];

type DialogMode = "create" | "join" | null;

export default function Home() {
  return (
    <Suspense fallback={<main className="western-page" />}>
      <HomeContent />
    </Suspense>
  );
}

function HomeContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const inviteCandidate = (searchParams.get("room") ?? "")
    .trim()
    .toUpperCase();
  const invitedRoomCode = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/.test(
    inviteCandidate,
  )
    ? inviteCandidate
    : "";

  const [dialog, setDialog] = useState<DialogMode>(
    invitedRoomCode ? "join" : null,
  );
  const [name, setName] = useState("");
  const [roomCode, setRoomCode] = useState(invitedRoomCode);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const generatedRoomCode = "ABC123";

  const openDialog = (mode: Exclude<DialogMode, null>) => {
    setDialog(mode);
    setError("");
  };

  const handleContinue = () => {
    const safeName = name.trim();
    if (!safeName || !dialog || loading) return;

    const socket = getSocket();
    setLoading(true);
    setError("");

    let settled = false;
    const timeoutId = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      socket.disconnect();
      setLoading(false);
      setError("サーバーに接続できません。起動状態を確認してください。");
    }, 10_000);

    const handleResult = (result: RoomAck) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      setLoading(false);

      if (!result.ok) {
        setError(result.error);
        return;
      }

      sessionStorage.setItem(
        `wwd:${result.room.code}`,
        JSON.stringify({
          playerId: result.playerId,
          reconnectToken: result.reconnectToken,
          name: safeName,
        }),
      );
      router.push(`/room/${result.room.code}`);
    };

    if (!socket.connected) socket.connect();

    if (dialog === "create") {
      socket.emit("room:create", { name: safeName }, handleResult);
      return;
    }

    socket.emit(
      "room:join",
      { name: safeName, code: roomCode.trim().toUpperCase() },
      handleResult,
    );
  };

  return (
    <main className="western-page">
      <div className="sunset" aria-hidden="true" />
      <div className="mountains mountains-back" aria-hidden="true" />
      <div className="mountains mountains-front" aria-hidden="true" />
      <div className="dust dust-one" aria-hidden="true" />
      <div className="dust dust-two" aria-hidden="true" />

      <header className="topbar">
        <div className="brand-mark" aria-label="Wild West Duel">
          <span className="brand-star">★</span>
          <span>WILD WEST DUEL</span>
        </div>
        <button
          type="button"
          className="sound-toggle"
          onClick={() => setSoundEnabled((value) => !value)}
          aria-pressed={soundEnabled}
        >
          <Volume2 size={18} />
          {soundEnabled ? "SOUND ON" : "SOUND OFF"}
        </button>
      </header>

      <section className="hero-shell">
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7 }}
          className="hero-copy"
        >
          <div className="eyebrow">
            <Sparkles size={16} />
            REALTIME GUNFIGHT PARTY GAME
          </div>
          <h1>
            荒野で決めろ、<span>最速の一発。</span>
          </h1>
          <p className="hero-description">
            仲間と同じURLに集まり、合図を待って撃ち抜け。フェイントに惑わされず、標的が現れた瞬間にクリックした者が勝者です。
          </p>
          <div className="hero-actions">
            <WesternButton onClick={() => openDialog("create")} icon={DoorOpen}>
              決闘部屋を作る
            </WesternButton>
            <WesternButton
              variant="secondary"
              onClick={() => openDialog("join")}
              icon={ArrowRight}
            >
              部屋に参加する
            </WesternButton>
          </div>
          <div className="quick-stats" aria-label="ゲーム概要">
            {features.map(({ icon: Icon, title, text }) => (
              <div key={title} className="quick-stat">
                <Icon size={21} />
                <div>
                  <strong>{title}</strong>
                  <span>{text}</span>
                </div>
              </div>
            ))}
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, scale: 0.92, rotate: 2 }}
          animate={{ opacity: 1, scale: 1, rotate: 0 }}
          transition={{ delay: 0.16, duration: 0.7 }}
          className="wanted-wrap"
        >
          <WesternPanel className="wanted-poster">
            <div className="wanted-kicker">WANTED</div>
            <div className="wanted-subtitle">FASTEST GUN ALIVE</div>
            <div className="duel-illustration" aria-hidden="true">
              <div className="cowboy-hat" />
              <div className="cowboy-head" />
              <div className="bandana" />
              <div className="shoulders" />
              <div className="target-ring ring-one" />
              <div className="target-ring ring-two" />
              <div className="target-dot" />
            </div>
            <div className="bounty-line">
              <BadgeDollarSign size={24} />
              <span>BOUNTY $5,000</span>
            </div>
            <p>標的を撃つまで、引き金に触れるな。</p>
          </WesternPanel>
        </motion.div>
      </section>

      <footer className="page-footer">
        <span>MILESTONE 1.2 — LOBBY HARDENING</span>
        <span>PC / MOBILE</span>
      </footer>

      <AnimatePresence>
        {dialog && (
          <motion.div
            className="dialog-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onMouseDown={(event) => {
              if (event.currentTarget === event.target && !loading) {
                setDialog(null);
              }
            }}
          >
            <motion.section
              role="dialog"
              aria-modal="true"
              aria-labelledby="dialog-title"
              className="dialog-card"
              initial={{ opacity: 0, y: 20, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.98 }}
            >
              <button
                type="button"
                className="dialog-close"
                onClick={() => setDialog(null)}
                aria-label="閉じる"
                disabled={loading}
              >
                <X size={20} />
              </button>
              <p className="dialog-kicker">SALOON REGISTRATION</p>
              <h2 id="dialog-title">
                {dialog === "create" ? "決闘部屋を作る" : "決闘部屋に参加"}
              </h2>
              <p className="dialog-description">
                {dialog === "create"
                  ? "名前を入力すると、一時ルームを発行します。"
                  : "招待されたルームコードと名前を入力してください。"}
              </p>

              <label className="field-label" htmlFor="player-name">
                ガンマン名
              </label>
              <input
                id="player-name"
                className="western-input"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="例：SHERIFF KEN"
                maxLength={MAX_PLAYER_NAME_LENGTH}
                autoFocus
                disabled={loading}
              />

              {dialog === "join" && (
                <>
                  <label className="field-label" htmlFor="room-code">
                    ルームコード
                  </label>
                  <input
                    id="room-code"
                    className="western-input room-code-input"
                    value={roomCode}
                    onChange={(event) =>
                      setRoomCode(event.target.value.toUpperCase())
                    }
                    placeholder="ABC123"
                    maxLength={ROOM_CODE_LENGTH}
                    disabled={loading}
                  />
                </>
              )}

              {dialog === "create" && (
                <div className="generated-room-preview">
                  <span>サーバーが発行します</span>
                  <strong>{generatedRoomCode}</strong>
                  <small>表示例。実際のコードは作成時に確定します</small>
                </div>
              )}

              {error && (
                <p className="form-error" role="alert">
                  {error}
                </p>
              )}

              <WesternButton
                className="dialog-submit"
                onClick={handleContinue}
                disabled={
                  loading ||
                  !name.trim() ||
                  (dialog === "join" && roomCode.trim().length !== ROOM_CODE_LENGTH)
                }
              >
                {loading
                  ? "通信接続中…"
                  : dialog === "create"
                    ? "部屋を作成"
                    : "決闘に参加"}
              </WesternButton>
            </motion.section>
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
}
