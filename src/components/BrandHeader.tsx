import type { ReactNode } from "react";
import { ArtImage } from "../art/AssetArt";
import { Icon } from "./Icon";
import { SoundToggle } from "./SoundToggle";

export interface BrandLockupProps {
  size?: "phone" | "tv";
  onClick?: () => void;
}

/** The raccoon and the paper wordmark. One mark, on every screen. */
export function BrandLockup({ size = "phone", onClick }: BrandLockupProps) {
  const body = (
    <>
      <span className="fig-bust">
        <ArtImage kind="scene" id="mascot-hello" alt="" size={512} loading="eager" />
      </span>
      <ArtImage
        kind="scene"
        id="logo-wordmark"
        alt="Peel & Steal"
        className={`brand-lockup__word${size === "tv" ? " brand-lockup__word--tv" : ""}`}
        size={512}
        loading="eager"
      />
    </>
  );
  const rootClass = `brand-lockup${size === "tv" ? " brand-lockup--tv" : ""}`;

  if (onClick) {
    return (
      <button type="button" className={rootClass} onClick={onClick} aria-label="Peel & Steal, back to the start">
        {body}
      </button>
    );
  }
  return (
    <span className={rootClass} role="img" aria-label="Peel & Steal">
      {body}
    </span>
  );
}

export interface BrandHeaderProps {
  /** Shows a Back pill under the mark. */
  onBack?: () => void;
  backLabel?: string;
  /** Shown in a row under the brand, beside Back: a room code, a round count, a timer. */
  right?: ReactNode;
}

/** The top of a phone screen: brand, optional Back, sound. */
export function BrandHeader({ onBack, backLabel = "Back", right }: BrandHeaderProps) {
  return (
    <header className="brand-header">
      <div className="brand-header__row">
        <BrandLockup />
        <SoundToggle />
      </div>
      {onBack || right ? (
        <div className="brand-header__tools">
          {onBack ? (
            <button
              type="button"
              className="btn-craft btn-craft--paper btn-craft--compact"
              onClick={onBack}
            >
              <Icon name="back" size={18} />
              {backLabel}
            </button>
          ) : null}
          {right}
        </div>
      ) : null}
    </header>
  );
}
