import { useCallback, useEffect, useRef, useState } from "react";
import {
  CLOSE_REPLACED,
  CLOSE_ROOM_NOT_FOUND,
  type AvatarId,
  type DeckId,
  type ErrorCode,
  type RoomPhase,
  type RoomSnapshot,
  type ServerPulse,
} from "../shared/protocol";
import { BrandHeader } from "./components/BrandHeader";
import { shakeLine } from "./components/ShakeDots";
import { markGameLearned } from "./lib/first-game";
import { soundEngine } from "./audio/sound-engine";
import { Garland } from "./components/Garland";
import { PaperBackdrop } from "./components/PaperBackdrop";
import { ToastBanner } from "./components/ToastBanner";
import {
  clearSession,
  createRoomApi,
  loadProfile,
  loadSession,
  peekRoomApi,
  reportClientError,
  RoomSocketClient,
  saveProfile,
  saveSession,
  type InitialHandshake,
  type SocketStatus,
} from "./lib/ws-client";
import { EndScreen } from "./screens/EndScreen";
import { HomeScreen } from "./screens/HomeScreen";
import { JoinCreateScreen } from "./screens/JoinCreateScreen";
import { LobbyScreen } from "./screens/LobbyScreen";
import { PeelScreen } from "./screens/PeelScreen";
import { ProfileScreen } from "./screens/ProfileScreen";
import { RevealScreen } from "./screens/RevealScreen";
import { RoundScreen } from "./screens/RoundScreen";
import { TvScreen } from "./screens/TvScreen";

type ViewState =
  | { kind: "home" }
  | { kind: "join"; initialMode?: "join" | "choose"; initialCode?: string }
  | { kind: "profile"; mode: "join" | "edit"; code: string; hostKey?: string; takenAvatars: AvatarId[] }
  | { kind: "room"; code: string }
  /** This seat was taken over by another tab or device. */
  | { kind: "elsewhere"; code: string }
  | { kind: "tv"; code: string };

interface ToastState {
  message: string;
  tone: "info" | "success" | "alert";
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

/** What to say when a request to the game server fails. */
function connectionTrouble(fallback: string): string {
  return typeof navigator !== "undefined" && navigator.onLine === false
    ? "You're offline. Check the connection and try again."
    : fallback;
}

function parsePathname(
  pathname: string,
): { route: "home" } | { route: "badcode" } | { route: "room"; code: string } | { route: "tv"; code: string } {
  const clean = pathname.replace(/\/+$/, "") || "/";
  const roomMatch = /^\/r\/([A-Za-z0-9]{4})$/i.exec(clean);
  if (roomMatch) return { route: "room", code: roomMatch[1].toUpperCase() };
  const tvMatch = /^\/tv\/([A-Za-z0-9]{4})$/i.exec(clean);
  if (tvMatch) return { route: "tv", code: tvMatch[1].toUpperCase() };
  if (/^\/(r|tv)(\/|$)/i.test(clean)) return { route: "badcode" };
  return { route: "home" };
}

function pushPath(path: string): void {
  if (typeof window === "undefined") return;
  if (window.location.pathname !== path) {
    window.history.pushState({}, "", path);
  }
}

export function App() {
  const [view, setView] = useState<ViewState>({ kind: "home" });
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [youId, setYouId] = useState<string>("");
  const [socketStatus, setSocketStatus] = useState<SocketStatus>("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<boolean>(false);
  const [quickSoloBusy, setQuickSoloBusy] = useState<boolean>(false);
  const [lateRoomCode, setLateRoomCode] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  const [shaking, setShaking] = useState<boolean>(false);
  const [shakingLabel, setShakingLabel] = useState<string | null>(null);
  /** Who is shaking the box right now, and which of their shakes it is. */
  const [shakeBeat, setShakeBeat] = useState<{ playerId: string; nth: number } | null>(null);
  const [snatchBanner, setSnatchBanner] = useState<string | null>(null);

  const [savedProfile, setSavedProfile] = useState(() => loadProfile());
  const [deferredInstallPrompt, setDeferredInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);

  const socketRef = useRef<RoomSocketClient | null>(null);
  const youIdRef = useRef<string>("");
  const prevPhaseRef = useRef<RoomPhase | null>(null);
  const quickSoloBotsPendingRef = useRef<boolean>(false);
  const shakeTimerRef = useRef<number | null>(null);
  const snatchTimerRef = useRef<number | null>(null);
  const activeCodeRef = useRef<string>("");

  youIdRef.current = youId;

  const showToast = useCallback(
    (message: string, tone: "info" | "success" | "alert" = "info") => {
      setToast({ message, tone });
    },
    [],
  );

  const getServerNow = useCallback(() => {
    return socketRef.current ? socketRef.current.getServerNow() : Date.now();
  }, []);

  const disconnectSocket = useCallback(() => {
    if (socketRef.current) {
      socketRef.current.disconnect();
      socketRef.current = null;
    }
    setSocketStatus("idle");
  }, []);

  const handlePhaseAudio = useCallback((nextRoom: RoomSnapshot) => {
    const prev = prevPhaseRef.current;
    prevPhaseRef.current = nextRoom.phase;
    if (prev === nextRoom.phase) return;

    if (nextRoom.phase === "reveal" && nextRoom.reveal) {
      const rarity = nextRoom.reveal.gift.rarity;
      // In step with the gift leaving the box, after its light.
      window.setTimeout(() => {
        if (rarity === "chase") {
          soundEngine.play("chase");
          soundEngine.haptic("win");
        } else if (rarity === "cursed") {
          soundEngine.play("cursed");
        } else {
          soundEngine.play("point");
        }
      }, 600);
    } else if (nextRoom.phase === "end") {
      markGameLearned();
      soundEngine.play("fanfare");
      soundEngine.haptic("win");
    }
  }, []);

  const handlePulse = useCallback(
    (pulse: ServerPulse) => {
      if (pulse.kind === "shake") {
        const nth = pulse.nth ?? 1;
        const own = pulse.playerId === youIdRef.current;
        setShaking(true);
        setShakingLabel(shakeLine(own ? null : pulse.playerName, nth));
        setShakeBeat({ playerId: pulse.playerId, nth });
        // Your own shake already rattled on your phone the moment you shook it.
        if (!own) soundEngine.shake(nth);
        if (shakeTimerRef.current !== null) window.clearTimeout(shakeTimerRef.current);
        shakeTimerRef.current = window.setTimeout(() => {
          setShaking(false);
          setShakingLabel(null);
          setShakeBeat(null);
          shakeTimerRef.current = null;
        }, 700 + nth * 200);
      } else if (pulse.kind === "snatch") {
        soundEngine.play("snatch");
        soundEngine.haptic("snatch");
        const bannerText = `${pulse.byName} SNATCHED ${pulse.giftName}!`;
        setSnatchBanner(bannerText);
        showToast(bannerText, "alert");
        if (snatchTimerRef.current !== null) window.clearTimeout(snatchTimerRef.current);
        snatchTimerRef.current = window.setTimeout(() => {
          setSnatchBanner(null);
          snatchTimerRef.current = null;
        }, 3200);
      } else if (pulse.kind === "curse_passed") {
        soundEngine.play("snatch");
        soundEngine.haptic("snatch");
        const bannerText =
          pulse.toId === youIdRef.current
            ? `${pulse.byName} stamped the curse onto you!`
            : `${pulse.byName} stamped the curse onto ${pulse.toName}!`;
        setSnatchBanner(bannerText);
        showToast(bannerText, "alert");
        if (snatchTimerRef.current !== null) window.clearTimeout(snatchTimerRef.current);
        snatchTimerRef.current = window.setTimeout(() => {
          setSnatchBanner(null);
          snatchTimerRef.current = null;
        }, 3200);
      } else if (pulse.kind === "host_changed") {
        if (pulse.newHostId === youIdRef.current) {
          showToast("The host seat is yours now.", "info");
        }
      }
    },
    [showToast],
  );

  const openRoomSocket = useCallback(
    (
      code: string,
      handshake: InitialHandshake,
      mode: "player" | "tv",
      hostKey?: string,
    ) => {
      disconnectSocket();
      activeCodeRef.current = code;
      prevPhaseRef.current = null;
      setErrorMsg(null);
      setRoom(null);

      const client = new RoomSocketClient(code, {
        onWelcome: (msg) => {
          setYouId(msg.you);
          youIdRef.current = msg.you;
          setBusy(false);
          setQuickSoloBusy(false);
          setErrorMsg(null);
          saveSession(code, {
            token: msg.token,
            hostKey,
            playerId: msg.you,
            mode: "player",
          });
          // A reconnect must not throw a player out of the profile editor.
          setView((prev) =>
            prev.kind === "profile" && prev.mode === "edit" && prev.code === code
              ? prev
              : { kind: "room", code },
          );
          pushPath(`/r/${code}`);

          if (quickSoloBotsPendingRef.current) {
            quickSoloBotsPendingRef.current = false;
            [80, 160, 240].forEach((delay) => {
              window.setTimeout(() => {
                client.send({ t: "add_bot" });
              }, delay);
            });
          }
        },
        onState: (nextRoom) => {
          setRoom(nextRoom);
          handlePhaseAudio(nextRoom);
        },
        onPulse: (pulse) => {
          handlePulse(pulse);
        },
        onError: (errCode: ErrorCode, message: string) => {
          setBusy(false);
          setQuickSoloBusy(false);
          quickSoloBotsPendingRef.current = false;
          if (errCode === "room_not_found") {
            clearSession(code);
            disconnectSocket();
            setRoom(null);
            const text = "This table has closed. Tables close after 24 hours; ask the host for a new code.";
            setErrorMsg(text);
            if (mode === "player") {
              setView({ kind: "join", initialMode: "join", initialCode: code });
              pushPath("/");
            }
            return;
          }
          if (errCode === "started" && mode === "player") {
            // A saved seat this room no longer knows: offer to watch instead.
            clearSession(code);
            disconnectSocket();
            setRoom(null);
            setLateRoomCode(code);
            setErrorMsg(null);
            setView({ kind: "join", initialMode: "join", initialCode: code });
            pushPath("/");
            return;
          }
          if (errCode === "removed") {
            clearSession(code);
            disconnectSocket();
            setRoom(null);
            setView({ kind: "home" });
            pushPath("/");
            showToast(message || "The host took you off the table.", "alert");
            return;
          }
          if (errCode === "started") {
            setLateRoomCode(code);
          }
          setErrorMsg(message);
          showToast(message, "alert");
        },
        onStatusChange: (status, closeCode) => {
          setSocketStatus(status);
          if (status === "closed" && closeCode === CLOSE_ROOM_NOT_FOUND) {
            clearSession(code);
            setErrorMsg("This table has closed.");
          }
          if (status === "closed" && closeCode === CLOSE_REPLACED && mode === "player") {
            // Another tab or device took this seat. Stop here instead of taking
            // it back, which used to make two tabs kick each other forever.
            setRoom(null);
            setView({ kind: "elsewhere", code });
          }
        },
      });

      socketRef.current = client;
      if (mode === "tv") {
        setView({ kind: "tv", code });
        pushPath(`/tv/${code}`);
      }
      client.connect(handshake);
    },
    [disconnectSocket, handlePhaseAudio, handlePulse, showToast],
  );

  // Peek a room code and decide whether to auto-reconnect, open ProfileScreen, or offer TV watch
  const enterRoomByCode = useCallback(
    async (rawCode: string) => {
      const code = rawCode.trim().toUpperCase();
      setErrorMsg(null);
      setLateRoomCode(null);
      setBusy(true);

      try {
        const peek = await peekRoomApi(code);
        if (!peek.exists) {
          setBusy(false);
          setErrorMsg(`No table has the code ${code}. Check it with your host.`);
          setView({ kind: "join", initialMode: "join", initialCode: code });
          return;
        }

        const existing = loadSession(code);
        if (existing?.token) {
          // Show the room's "Connecting…" shell right away, not the home screen.
          setView({ kind: "room", code });
          pushPath(`/r/${code}`);
          openRoomSocket(
            code,
            { t: "hello", token: existing.token, hostKey: existing.hostKey },
            "player",
            existing.hostKey,
          );
          return;
        }

        if (peek.phase && peek.phase !== "lobby") {
          setBusy(false);
          setLateRoomCode(code);
          setErrorMsg(null);
          setView({ kind: "join", initialMode: "join", initialCode: code });
          return;
        }

        setBusy(false);
        setView({
          kind: "profile",
          mode: "join",
          code,
          takenAvatars: peek.takenAvatars,
        });
        pushPath(`/r/${code}`);
      } catch {
        setBusy(false);
        setErrorMsg(connectionTrouble("Can't reach the game. Check your internet and try again."));
      }
    },
    [openRoomSocket],
  );

  // Handle initial URL + browser Back/Forward
  useEffect(() => {
    const syncFromUrl = () => {
      const parsed = parsePathname(window.location.pathname);
      if (parsed.route === "tv") {
        openRoomSocket(parsed.code, { t: "watch" }, "tv");
      } else if (parsed.route === "room") {
        void enterRoomByCode(parsed.code);
      } else if (parsed.route === "badcode") {
        // A mistyped link: say so on the code screen instead of a silent bounce home.
        disconnectSocket();
        setRoom(null);
        window.history.replaceState({}, "", "/");
        setErrorMsg("That link has no table code. Type the four characters from the host's screen.");
        setView({ kind: "join", initialMode: "join" });
      } else {
        disconnectSocket();
        setRoom(null);
        setView({ kind: "home" });
      }
    };

    syncFromUrl();
    window.addEventListener("popstate", syncFromUrl);
    return () => window.removeEventListener("popstate", syncFromUrl);
  }, [disconnectSocket, enterRoomByCode, openRoomSocket]);

  // Every screen opens at its top: a host who scrolled down to press "Open the next box"
  // must not land halfway down the next screen.
  const phaseForScroll = room?.phase ?? null;
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [view.kind, phaseForScroll]);

  // Screen Wake Lock during active gameplay phases, and on the TV the whole time
  // (a living-room screen must not sleep in the lobby or on the results).
  const isTvView = view.kind === "tv";
  useEffect(() => {
    const isActivePlay =
      room !== null &&
      (isTvView || room.phase === "round" || room.phase === "peel" || room.phase === "reveal");

    if (!isActivePlay || typeof navigator === "undefined" || !("wakeLock" in navigator)) {
      return;
    }

    let sentinel: WakeLockSentinel | null = null;
    let cancelled = false;

    const requestLock = async () => {
      try {
        const wl = await navigator.wakeLock.request("screen");
        if (cancelled) {
          await wl.release().catch(() => {});
        } else {
          sentinel = wl;
        }
      } catch {
        // Ignore unsupported/denied wake lock
      }
    };

    void requestLock();

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void requestLock();
      } else if (sentinel) {
        void sentinel.release().catch(() => {});
        sentinel = null;
      }
    };

    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibility);
      if (sentinel) {
        void sentinel.release().catch(() => {});
        sentinel = null;
      }
    };
  }, [room?.phase, isTvView]);

  // PWA install prompt listener
  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  // Global error reporting
  useEffect(() => {
    const onError = (event: ErrorEvent) => {
      reportClientError({
        kind: "window_error",
        message: event.message || "Unknown error",
        stack: event.error instanceof Error ? event.error.stack : undefined,
        roomCode: activeCodeRef.current || undefined,
        route: window.location.pathname,
      });
    };
    const onRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason;
      reportClientError({
        kind: "unhandled_rejection",
        message: reason instanceof Error ? reason.message : String(reason),
        stack: reason instanceof Error ? reason.stack : undefined,
        roomCode: activeCodeRef.current || undefined,
        route: window.location.pathname,
      });
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      disconnectSocket();
      if (shakeTimerRef.current !== null) window.clearTimeout(shakeTimerRef.current);
      if (snatchTimerRef.current !== null) window.clearTimeout(snatchTimerRef.current);
    };
  }, [disconnectSocket]);

  const handleInstallPwa = useCallback(async () => {
    if (!deferredInstallPrompt) return;
    await deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice.catch(() => {});
    setDeferredInstallPrompt(null);
  }, [deferredInstallPrompt]);

  const handleQuickSolo = useCallback(async () => {
    if (quickSoloBusy) return;
    setQuickSoloBusy(true);
    setErrorMsg(null);
    try {
      const created = await createRoomApi();
      const prof = loadProfile();
      const name = prof?.name?.trim() || "You";
      const avatar: AvatarId = prof?.avatar ?? "mochi-cat";
      saveProfile({ name, avatar });
      setSavedProfile({ name, avatar });

      quickSoloBotsPendingRef.current = true;
      openRoomSocket(
        created.code,
        { t: "hello", name, avatar, hostKey: created.hostKey },
        "player",
        created.hostKey,
      );
    } catch {
      setQuickSoloBusy(false);
      showToast(connectionTrouble("Couldn't set up the solo table. Try again."), "alert");
    }
  }, [openRoomSocket, quickSoloBusy, showToast]);

  const handleCreateRoom = useCallback(async () => {
    setBusy(true);
    setErrorMsg(null);
    setLateRoomCode(null);
    try {
      const created = await createRoomApi();
      setBusy(false);
      setView({
        kind: "profile",
        mode: "join",
        code: created.code,
        hostKey: created.hostKey,
        takenAvatars: [],
      });
      pushPath(`/r/${created.code}`);
    } catch {
      setBusy(false);
      setErrorMsg(connectionTrouble("Couldn't set up the table. Try again."));
    }
  }, []);

  const handleProfileSubmit = useCallback(
    (name: string, avatar: AvatarId) => {
      saveProfile({ name, avatar });
      setSavedProfile({ name, avatar });
      setErrorMsg(null);

      if (view.kind !== "profile") return;

      if (view.mode === "edit") {
        socketRef.current?.send({ t: "profile", name, avatar });
        setView({ kind: "room", code: view.code });
        return;
      }

      setBusy(true);
      openRoomSocket(
        view.code,
        { t: "hello", name, avatar, hostKey: view.hostKey },
        "player",
        view.hostKey,
      );
    },
    [openRoomSocket, view],
  );

  const handleLeaveRoom = useCallback(() => {
    if (activeCodeRef.current) {
      socketRef.current?.send({ t: "leave" });
      clearSession(activeCodeRef.current);
      activeCodeRef.current = "";
    }
    disconnectSocket();
    setRoom(null);
    setYouId("");
    setErrorMsg(null);
    setLateRoomCode(null);
    setView({ kind: "home" });
    pushPath("/");
  }, [disconnectSocket]);

  const handleCopyInviteLink = useCallback(async () => {
    if (!room) return;
    const url = `${window.location.origin}/r/${room.code}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast("Invite link copied!", "success");
    } catch {
      showToast(`Share code: ${room.code}`, "info");
    }
  }, [room, showToast]);

  const handleOpenTv = useCallback(() => {
    if (!room) return;
    window.open(`/tv/${room.code}`, "_blank", "noopener,noreferrer");
  }, [room]);

  const renderContent = () => {
    if (view.kind === "home") {
      return (
        <HomeScreen
          onPlay={() => {
            setErrorMsg(null);
            setLateRoomCode(null);
            setView({ kind: "join" });
          }}
          onQuickSolo={() => void handleQuickSolo()}
          quickSoloBusy={quickSoloBusy}
          savedProfileName={savedProfile?.name ?? null}
          savedProfileAvatar={savedProfile?.avatar ?? null}
          canInstallPwa={deferredInstallPrompt !== null}
          onInstallPwa={() => void handleInstallPwa()}
        />
      );
    }

    if (view.kind === "join") {
      return (
        <JoinCreateScreen
          initialMode={view.initialMode}
          initialCode={view.initialCode}
          error={errorMsg}
          busy={busy}
          lateRoomCode={lateRoomCode}
          onCreateRoom={() => void handleCreateRoom()}
          onJoinCode={(code) => void enterRoomByCode(code)}
          onWatchTv={(code) => openRoomSocket(code.toUpperCase(), { t: "watch" }, "tv")}
          onBack={() => {
            setErrorMsg(null);
            setLateRoomCode(null);
            setView({ kind: "home" });
            pushPath("/");
          }}
        />
      );
    }

    if (view.kind === "profile") {
      const taken =
        view.mode === "edit" && room
          ? room.players.filter((p) => p.id !== youId).map((p) => p.avatar)
          : view.takenAvatars;

      return (
        <ProfileScreen
          mode={view.mode}
          roomCode={view.code}
          takenAvatars={taken}
          initialName={savedProfile?.name}
          initialAvatar={savedProfile?.avatar}
          error={errorMsg}
          busy={busy}
          onSubmit={handleProfileSubmit}
          onBack={() => {
            setErrorMsg(null);
            if (view.mode === "edit" && room) {
              setView({ kind: "room", code: view.code });
            } else {
              setView({ kind: "join", initialCode: view.code });
            }
          }}
        />
      );
    }

    if (view.kind === "tv") {
      return (
        <TvScreen
          room={room}
          code={view.code}
          status={socketStatus}
          error={errorMsg}
          getServerNow={getServerNow}
          shakingLabel={shakingLabel}
          shakeBeat={shakeBeat}
          snatchBanner={snatchBanner}
          onGoHome={() => {
            disconnectSocket();
            setRoom(null);
            setView({ kind: "home" });
            pushPath("/");
          }}
        />
      );
    }

    if (view.kind === "elsewhere") {
      return (
        <div className="app-shell join-shell">
          <BrandHeader />
          <main className="screen-body join-body">
            <div className="join-heading">
              <h1 className="join-title">Your seat moved</h1>
              <p className="join-sub">
                Table {view.code} is open in another tab or on another device. A seat plays in one
                place at a time.
              </p>
            </div>
            <button
              type="button"
              className="btn-craft btn-craft--vermilion btn-craft--block"
              onClick={() => void enterRoomByCode(view.code)}
            >
              Play here instead
            </button>
            <button type="button" className="btn-craft btn-craft--paper btn-craft--block" onClick={handleLeaveRoom}>
              Back to the start
            </button>
          </main>
        </div>
      );
    }

    // Active room view
    if (!room) {
      return (
        <div className="app-shell">
          <main className="screen-body" style={{ justifyContent: "center", alignItems: "center", gap: 16 }}>
            <p className="mono-label" role="status">Connecting to room #{view.code}…</p>
            <button type="button" className="btn-craft btn-craft--paper" onClick={handleLeaveRoom}>
              Back to the start
            </button>
          </main>
        </div>
      );
    }

    switch (room.phase) {
      case "lobby":
        return (
          <LobbyScreen
            room={room}
            youId={youId}
            onSelectDeck={(deck: DeckId) => socketRef.current?.send({ t: "deck", deck })}
            onAddBot={() => socketRef.current?.send({ t: "add_bot" })}
            onRemoveBot={(playerId?: string) =>
              socketRef.current?.send({ t: "remove_bot", player: playerId })
            }
            onRemovePlayer={(playerId: string) =>
              socketRef.current?.send({ t: "remove", player: playerId })
            }
            onEditProfile={() =>
              setView({
                kind: "profile",
                mode: "edit",
                code: room.code,
                takenAvatars: room.players.filter((p) => p.id !== youId).map((p) => p.avatar),
              })
            }
            onStart={() => socketRef.current?.send({ t: "start" })}
            onLeave={handleLeaveRoom}
            onCopyLink={() => void handleCopyInviteLink()}
            onOpenTv={handleOpenTv}
          />
        );

      case "round":
        return (
          <RoundScreen
            room={room}
            youId={youId}
            getServerNow={getServerNow}
            shaking={shaking}
            shakeLabel={shakingLabel}
            shakeBeat={shakeBeat}
            onShake={() => socketRef.current?.send({ t: "shake" })}
            onBid={(amount: number) => socketRef.current?.send({ t: "bid", amount })}
          />
        );

      case "peel":
        return (
          <PeelScreen
            room={room}
            youId={youId}
            getServerNow={getServerNow}
            onPeeled={() => socketRef.current?.send({ t: "peeled" })}
          />
        );

      case "reveal":
        return (
          <RevealScreen
            room={room}
            youId={youId}
            getServerNow={getServerNow}
            onSnatch={() => socketRef.current?.send({ t: "snatch" })}
            onPassCurse={(target: string) =>
              socketRef.current?.send({ t: "pass_curse", target })
            }
            onNext={() => socketRef.current?.send({ t: "next" })}
          />
        );

      case "end":
        return (
          <EndScreen
            room={room}
            youId={youId}
            onPlayAgain={() => socketRef.current?.send({ t: "again" })}
            onLeave={handleLeaveRoom}
            onToast={showToast}
          />
        );
    }
  };

  return (
    <>
      <PaperBackdrop />
      <Garland />
      {socketStatus === "reconnecting" && (
        <div className="reconnect-banner" role="status" aria-live="polite">
          Reconnecting to the table…
        </div>
      )}
      {renderContent()}
      <ToastBanner
        message={toast?.message ?? null}
        tone={toast?.tone ?? "info"}
        onDismissed={() => setToast(null)}
      />
    </>
  );
}

export default App;
