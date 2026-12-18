import type { ReactNode } from "react";
import { ArtImage } from "../art/AssetArt";

/* A first-game hint: a gold paper strip pinned by a paper star. */
export function CoachLine({ children }: { children: ReactNode }) {
  return (
    <div className="coach-slip">
      <ArtImage kind="scene" id="orn-star" alt="" className="coach-slip__star" loading="eager" />
      <p className="coach-line">{children}</p>
    </div>
  );
}
