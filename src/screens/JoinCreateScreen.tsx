import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
} from "react";
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from "../../shared/protocol";
import { ArtImage } from "../art/AssetArt";
import { soundEngine } from "../audio/sound-engine";
import { BrandHeader } from "../components/BrandHeader";
import { Icon } from "../components/Icon";

export interface JoinCreateScreenProps {
  initialMode?: "choose" | "join";
  initialCode?: string;
  error: string | null;
  busy: boolean;
  lateRoomCode: string | null;
  onCreateRoom: () => void;
  onJoinCode: (code: string) => void;
  onWatchTv: (code: string) => void;
  onBack: () => void;
}

function sanitizeCode(raw: string): string {
  return raw
    .toUpperCase()
    .split("")
    .filter((ch) => ROOM_CODE_ALPHABET.includes(ch))
    .slice(0, ROOM_CODE_LENGTH)
    .join("");
}

/** Codes never use these, so a 0 cannot be read as an O. */
const hasLookAlike = (raw: string) => /[OIL01]/i.test(raw);

function toSlots(code: string): string[] {
  const clean = sanitizeCode(code);
  return Array.from({ length: ROOM_CODE_LENGTH }, (_, i) => clean[i] ?? "");
}

export function JoinCreateScreen({
  initialMode = "choose",
  initialCode = "",
  error,
  busy,
  lateRoomCode,
  onCreateRoom,
  onJoinCode,
  onWatchTv,
  onBack,
}: JoinCreateScreenProps) {
  const [mode, setMode] = useState<"choose" | "join">(initialMode);
  const [slots, setSlots] = useState<string[]>(() => toSlots(initialCode));
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const lastAutoSubmittedRef = useRef<string>("");
  const [skippedLookAlike, setSkippedLookAlike] = useState(false);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    if (initialCode) {
      setSlots(toSlots(initialCode));
    }
  }, [initialCode]);

  useEffect(() => {
    if (mode === "join") {
      const firstEmpty = slots.findIndex((s) => !s);
      const targetIdx = firstEmpty === -1 ? ROOM_CODE_LENGTH - 1 : firstEmpty;
      inputRefs.current[targetIdx]?.focus();
    }
  }, [mode]);

  // Decided once, at mount: a failed lookup re-renders this screen as a direct
  // join, and Back must still return to the two choices rather than leave the game.
  const cameFromChoices = useRef(initialMode !== "join");

  const joinedCode = slots.join("");
  const isComplete = joinedCode.length === ROOM_CODE_LENGTH;

  const goBack = () => {
    soundEngine.play("tap");
    if (mode === "join" && cameFromChoices.current) {
      setMode("choose");
    } else {
      onBack();
    }
  };

  const submitCode = (code: string) => {
    const clean = sanitizeCode(code);
    if (clean.length !== ROOM_CODE_LENGTH || busy) return;
    soundEngine.play("tap");
    onJoinCode(clean);
  };

  const handleSlotChange = (index: number, raw: string) => {
    setSkippedLookAlike(hasLookAlike(raw));
    const clean = sanitizeCode(raw);
    if (!clean) {
      const next = [...slots];
      next[index] = "";
      setSlots(next);
      lastAutoSubmittedRef.current = "";
      return;
    }

    const next = [...slots];
    if (clean.length > 1) {
      // Handle autofill or multi-char paste directly into an input
      for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
        next[i] = clean[i] ?? "";
      }
      setSlots(next);
      const nextCode = next.join("");
      if (nextCode.length === ROOM_CODE_LENGTH) {
        inputRefs.current[ROOM_CODE_LENGTH - 1]?.focus();
        if (lastAutoSubmittedRef.current !== nextCode) {
          lastAutoSubmittedRef.current = nextCode;
          submitCode(nextCode);
        }
      } else {
        inputRefs.current[nextCode.length]?.focus();
      }
      return;
    }

    next[index] = clean;
    setSlots(next);
    soundEngine.play("tap");

    const nextCode = next.join("");
    if (index < ROOM_CODE_LENGTH - 1) {
      inputRefs.current[index + 1]?.focus();
    }
    if (nextCode.length === ROOM_CODE_LENGTH && lastAutoSubmittedRef.current !== nextCode) {
      lastAutoSubmittedRef.current = nextCode;
      submitCode(nextCode);
    }
  };

  const handleKeyDown = (index: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace") {
      if (slots[index]) {
        const next = [...slots];
        next[index] = "";
        setSlots(next);
        lastAutoSubmittedRef.current = "";
      } else if (index > 0) {
        const next = [...slots];
        next[index - 1] = "";
        setSlots(next);
        lastAutoSubmittedRef.current = "";
        inputRefs.current[index - 1]?.focus();
      }
      e.preventDefault();
    } else if (e.key === "ArrowLeft" && index > 0) {
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === "ArrowRight" && index < ROOM_CODE_LENGTH - 1) {
      inputRefs.current[index + 1]?.focus();
    } else if (e.key === "Enter" && isComplete) {
      submitCode(joinedCode);
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    setSkippedLookAlike(hasLookAlike(e.clipboardData.getData("text")));
    const pasted = sanitizeCode(e.clipboardData.getData("text"));
    if (!pasted) return;
    const next = toSlots(pasted);
    setSlots(next);
    const nextCode = next.join("");
    if (nextCode.length === ROOM_CODE_LENGTH) {
      inputRefs.current[ROOM_CODE_LENGTH - 1]?.focus();
      if (lastAutoSubmittedRef.current !== nextCode) {
        lastAutoSubmittedRef.current = nextCode;
        submitCode(nextCode);
      }
    } else {
      inputRefs.current[nextCode.length]?.focus();
    }
  };

  return (
    <div className="app-shell join-shell">
      <BrandHeader onBack={goBack} />

      <main className="screen-body join-body">
        <div className="join-heading">
          <h1 className="join-title">
            {mode === "choose" ? "Host a table or join one" : "Join a table"}
          </h1>
          <p className="join-sub">
            {mode === "choose"
              ? "Two to eight players, each on their own phone."
              : "Ask the host for the four letters."}
          </p>
        </div>

        {mode === "choose" ? (
          <>
            <ArtImage
              kind="scene"
              id="hero-raccoon-peek"
              className="join-hero"
              alt="A raccoon in a Santa hat peeking out of a green blind box"
              loading="eager"
            />
            {error && (
              <div className="error-box" role="alert">
                {error}
              </div>
            )}
          </>
        ) : (
          <>
            <section className="paper-card join-code-card">
              <div className="code-inputs" role="group" aria-label="The four-letter table code">
                {slots.map((char, idx) => (
                  <input
                    key={idx}
                    ref={(el) => {
                      inputRefs.current[idx] = el;
                    }}
                    type="text"
                    inputMode="text"
                    autoCapitalize="characters"
                    autoCorrect="off"
                    spellCheck={false}
                    maxLength={4}
                    value={char}
                    disabled={busy}
                    aria-label={`Table code letter ${idx + 1}`}
                    className={`code-box${char ? " is-filled" : ""}`}
                    onChange={(e) => handleSlotChange(idx, e.target.value)}
                    onKeyDown={(e) => handleKeyDown(idx, e)}
                    onPaste={handlePaste}
                    onFocus={(e) => e.currentTarget.select()}
                  />
                ))}
              </div>
              <p className="join-hint" role={skippedLookAlike ? "status" : undefined}>
                {skippedLookAlike
                  ? "Codes never use O, 0, I, 1 or L. Check the code on the host's screen."
                  : "Codes skip O, 0, I, 1 and L. Pasting works in any box."}
              </p>
            </section>

            {error && (
              <div className="error-box" role="alert">
                {error}
              </div>
            )}

            {lateRoomCode && (
              <section className="paper-card late-card">
                <p className="late-card__text">
                  This table is mid-game. Watch along on the big screen and jump in next game.
                </p>
                <button
                  type="button"
                  className="paper-button tone-pine late-card__tv"
                  onClick={() => {
                    soundEngine.play("tap");
                    onWatchTv(lateRoomCode);
                  }}
                >
                  <Icon name="tv" size={18} />
                  Watch on the big screen
                </button>
              </section>
            )}

            {!lateRoomCode && (
              <ArtImage kind="scene" id="mascot-sneak" className="join-ornament" alt="" />
            )}
          </>
        )}
      </main>

      {mode === "choose" ? (
        <footer className="screen-footer">
          <button
            type="button"
            className="btn-craft btn-craft--vermilion btn-craft--block join-choice"
            onClick={() => {
              soundEngine.play("tap");
              onCreateRoom();
            }}
            disabled={busy}
          >
            <span className="join-choice__text">
              <span className="join-choice__title">Host a table</span>
              <span className="join-choice__caption">You get a code to share</span>
            </span>
            <Icon name="arrowRight" size={20} />
          </button>

          <button
            type="button"
            className="btn-craft btn-craft--pine btn-craft--block join-choice"
            onClick={() => {
              soundEngine.play("tap");
              setMode("join");
            }}
            disabled={busy}
          >
            <span className="join-choice__text">
              <span className="join-choice__title">Join with a code</span>
              <span className="join-choice__caption">Type what the host shows you</span>
            </span>
            <Icon name="arrowRight" size={20} />
          </button>
        </footer>
      ) : (
        <footer className="screen-footer">
          <button
            type="button"
            className="btn-craft btn-craft--vermilion btn-craft--block"
            disabled={!isComplete || busy}
            onClick={() => submitCode(joinedCode)}
          >
            {busy ? "Joining…" : "Join the table"}
          </button>
        </footer>
      )}
    </div>
  );
}

export default JoinCreateScreen;
