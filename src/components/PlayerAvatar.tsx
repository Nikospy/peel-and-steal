import type { CSSProperties } from "react";
import type { AvatarId } from "../../shared/protocol";
import { AssetArt } from "../art/AssetArt";

export interface PlayerAvatarProps {
  id: AvatarId;
  /** Announced to screen readers. Leave out for decorative copies. */
  name?: string;
  /** Size of the figurine's square in px. Defaults to 44. */
  size?: number;
  className?: string;
}

/** A player figurine, cut out whole and standing on a paper coaster. */
export function PlayerAvatar({ id, name, size = 44, className }: PlayerAvatarProps) {
  const label = name?.trim();
  return (
    <span
      className={`fig${className ? ` ${className}` : ""}`}
      data-avatar={id}
      style={{ "--fig": `${size}px` } as CSSProperties}
      role={label ? "img" : undefined}
      aria-label={label || undefined}
      aria-hidden={label ? undefined : true}
    >
      <span className="fig__disc">
        <AssetArt kind="avatar" id={id} alt={label ?? ""} />
      </span>
    </span>
  );
}
