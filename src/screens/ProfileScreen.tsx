import { useState, type FormEvent } from "react";
import {
  AVATAR_LIST,
  MAX_NAME_LENGTH,
  type AvatarId,
} from "../../shared/protocol";
import { AssetArt } from "../art/AssetArt";
import { soundEngine } from "../audio/sound-engine";
import { BrandHeader } from "../components/BrandHeader";
import { PlayerAvatar } from "../components/PlayerAvatar";

export interface ProfileScreenProps {
  mode: "join" | "edit";
  roomCode: string;
  takenAvatars: AvatarId[];
  initialName?: string;
  initialAvatar?: AvatarId | null;
  error: string | null;
  busy: boolean;
  onSubmit: (name: string, avatar: AvatarId) => void;
  onBack: () => void;
}

export function ProfileScreen({
  mode,
  roomCode,
  takenAvatars,
  initialName = "",
  initialAvatar = null,
  error,
  busy,
  onSubmit,
  onBack,
}: ProfileScreenProps) {
  const [name, setName] = useState(initialName);
  const [avatar, setAvatar] = useState<AvatarId | null>(() => {
    if (initialAvatar) return initialAvatar;
    const firstOpen = AVATAR_LIST.find((a) => !takenAvatars.includes(a.id));
    return firstOpen ? firstOpen.id : null;
  });
  const [localError, setLocalError] = useState<string | null>(null);

  const isTaken = (id: AvatarId) =>
    takenAvatars.includes(id) && id !== initialAvatar;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setLocalError("Type a name first.");
      return;
    }
    if (!avatar || isTaken(avatar)) {
      setLocalError("Pick a figurine.");
      return;
    }
    setLocalError(null);
    soundEngine.play("tap");
    onSubmit(trimmed, avatar);
  };

  const displayError = localError ?? error;

  return (
    <form className="app-shell profile-shell" onSubmit={handleSubmit} noValidate>
      <BrandHeader
        onBack={() => {
          soundEngine.play("tap");
          onBack();
        }}
        right={<span className="chip-pill chip-pill--code">Table {roomCode}</span>}
      />

      <main className="screen-body profile-body">
        <h1 className="profile-title">
          {mode === "join" ? "Who are you?" : "Edit your figurine"}
        </h1>

        <section className="paper-card profile-name-card">
          <div className="profile-name-row">
            {avatar ? <PlayerAvatar id={avatar} size={52} /> : null}
            <label className="sr-only" htmlFor="player-name-input">
              Your name
            </label>
            <input
              id="player-name-input"
              type="text"
              className="paper-input profile-name-input"
              maxLength={MAX_NAME_LENGTH}
              placeholder="Your name"
              value={name}
              disabled={busy}
              autoComplete="nickname"
              onChange={(e) => {
                setName(e.target.value);
                if (localError) setLocalError(null);
              }}
            />
          </div>
        </section>

        <section className="profile-picker">
          <h2 className="section-title">Pick your figurine</h2>
          <div className="avatar-grid">
            {AVATAR_LIST.map((item) => {
              const locked = isTaken(item.id);
              const selected = avatar === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={locked || busy}
                  className={`avatar-option${selected ? " is-selected" : ""}${
                    locked ? " is-taken" : ""
                  }`}
                  aria-pressed={selected}
                  onClick={() => {
                    soundEngine.play("tap");
                    setAvatar(item.id);
                    if (localError) setLocalError(null);
                  }}
                >
                  <span className="avatar-option__art">
                    <AssetArt kind="avatar" id={item.id} alt="" />
                  </span>
                  <span className="avatar-option__label">{item.label}</span>
                  {locked && <span className="badge-tag">Taken</span>}
                </button>
              );
            })}
          </div>
        </section>

        {displayError && (
          <div className="error-box" role="alert">
            {displayError}
          </div>
        )}
      </main>

      <footer className="screen-footer">
        <button
          type="submit"
          className="btn-craft btn-craft--vermilion btn-craft--block"
          disabled={busy}
        >
          {busy ? "Saving…" : mode === "join" ? "Take a seat" : "Save changes"}
        </button>
        <p className="profile-note">
          Your name and figurine stay at this table. Tables clear after 24 hours.
        </p>
      </footer>
    </form>
  );
}

export default ProfileScreen;
