import type { CSSProperties } from "react";
import { paperTexture } from "../art/AssetArt";

/** The sheet of cream paper every screen is printed on. Rendered once, behind everything. */
export function PaperBackdrop() {
  const texture = paperTexture;
  const image = texture
    ? // AVIF first: browsers take the first type they support, and it is the smaller file.
      `image-set(url("${texture.avif}") type("image/avif"), url("${texture.webp}") type("image/webp"))`
    : "none";
  return (
    <div
      className="paper-backdrop"
      aria-hidden="true"
      style={{ backgroundImage: image } as CSSProperties}
    />
  );
}
