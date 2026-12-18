import { useState, type CSSProperties, type ReactNode } from "react";
import manifestJson from "./asset-manifest.json";

export type ArtKind = "gift" | "avatar" | "scene" | "layer";
export type ArtSize = 256 | 512 | 1024;

/** Where the object sits inside its square image: [x, y, width, height] as fractions. */
export type ArtBounds = readonly [number, number, number, number];

export interface RasterVariant {
  avif?: string;
  webp?: string;
}

export interface AssetEntry {
  256?: RasterVariant;
  512?: RasterVariant;
  1024?: RasterVariant;
  bounds?: ArtBounds;
}

export interface AssetManifest {
  version: number;
  gifts: Record<string, AssetEntry>;
  avatars: Record<string, AssetEntry>;
  scenes: Record<string, AssetEntry>;
  layers: Record<string, AssetEntry>;
  textures: Record<string, RasterVariant>;
  sfx: Record<string, string>;
}

const manifest = manifestJson as unknown as AssetManifest;

const BUCKET: Record<ArtKind, "gifts" | "avatars" | "scenes" | "layers"> = {
  gift: "gifts",
  avatar: "avatars",
  scene: "scenes",
  layer: "layers",
};

const SIZES: readonly ArtSize[] = [1024, 512, 256];

export function getArtEntry(kind: ArtKind, id: string): AssetEntry | null {
  return manifest[BUCKET[kind]]?.[id] ?? null;
}

/** The stored raster closest to the requested size, or null when the art is not installed. */
export function artSrc(kind: ArtKind, id: string, size: ArtSize = 512): RasterVariant | null {
  const entry = getArtEntry(kind, id);
  if (!entry) return null;
  const ordered = [...SIZES].sort((a, b) => Math.abs(a - size) - Math.abs(b - size));
  for (const candidate of ordered) {
    const variant = entry[candidate];
    if (variant && (variant.avif || variant.webp)) return variant;
  }
  return null;
}

export function artBounds(kind: ArtKind, id: string): ArtBounds | null {
  return getArtEntry(kind, id)?.bounds ?? null;
}

/** The warm cream paper the whole app is printed on. */
export const paperTexture: RasterVariant | null = manifest.textures?.["paper-texture"] ?? null;

/** An installed raster. Renders `fallback` (default: nothing) when the art is missing or fails to load. */
export function ArtImage({
  kind,
  id,
  alt = "",
  size,
  className,
  style,
  loading = "lazy",
  fallback = null,
}: {
  kind: ArtKind;
  id: string;
  alt?: string;
  size?: ArtSize;
  className?: string;
  style?: CSSProperties;
  loading?: "lazy" | "eager";
  fallback?: ReactNode;
}) {
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const wanted: ArtSize = size ?? (kind === "gift" ? 512 : 256);
  const variant = artSrc(kind, id, wanted);
  const src = variant?.webp ?? variant?.avif ?? null;
  const key = `${kind}:${id}:${src ?? ""}`;

  if (!variant || !src || failedKey === key) return <>{fallback}</>;

  return (
    <picture className="contents">
      {variant.avif ? <source type="image/avif" srcSet={variant.avif} /> : null}
      {variant.webp ? <source type="image/webp" srcSet={variant.webp} /> : null}
      <img
        src={src}
        alt={alt}
        className={className}
        style={style}
        width={wanted}
        height={wanted}
        loading={loading}
        decoding="async"
        draggable={false}
        onError={() => setFailedKey(key)}
      />
    </picture>
  );
}

export interface AssetArtProps {
  kind: "gift" | "avatar";
  id: string;
  alt: string;
  className?: string;
  size?: 256 | 512;
}

/**
 * A gift or figurine as its paper-craft raster. Every gift and figurine has
 * one, so the old drawn SVG fallback is gone (it cost ~16 kB gzip and never
 * rendered); if an image fails to load, a blank paper tile keeps the layout.
 */
export function AssetArt({ kind, id, alt, className, size }: AssetArtProps) {
  const wanted = size ?? (kind === "gift" ? 512 : 256);
  const placeholder = (
    <span
      role="img"
      aria-label={alt}
      className={`art-missing ${className ?? ""}`.trim()}
    />
  );
  return (
    <ArtImage
      kind={kind}
      id={id}
      alt={alt}
      className={className}
      size={wanted}
      fallback={placeholder}
    />
  );
}
