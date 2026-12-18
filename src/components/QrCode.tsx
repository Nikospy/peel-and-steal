import { useMemo } from "react";
import { encode } from "uqr";

export interface QrCodeProps {
  /** Payload to encode, e.g. `https://peel-and-steal.netlify.app/r/ABCD`. */
  value: string;
  /** Rendered CSS pixel size of the code. Defaults to 168. */
  size?: number;
  /** Optional caption rendered under the code (e.g. the room code). */
  label?: string;
}

const INK = "#1F1B18";
const PAPER = "#FBF7EF";
const QUIET_MODULES = 4; // scanner-safe quiet zone, in modules

/**
 * Crisp, high-contrast scannable QR code rendered as inline SVG in
 * Risograph ink (#1F1B18) on card paper (#FBF7EF) with a rounded quiet
 * zone. Uses `encode` from `uqr` (tiny, zero-dependency).
 */
export function QrCode({ value, size = 168, label }: QrCodeProps) {
  const { rects, total } = useMemo(() => {
    const qr = encode(value, { ecc: "M", border: 0 });
    const t = qr.size + QUIET_MODULES * 2;
    const out: { x: number; y: number; w: number }[] = [];
    for (let row = 0; row < qr.size; row++) {
      const line = qr.data[row];
      let col = 0;
      while (col < qr.size) {
        if (!line[col]) {
          col++;
          continue;
        }
        let run = 1;
        while (col + run < qr.size && line[col + run]) run++;
        out.push({
          x: QUIET_MODULES + col,
          y: QUIET_MODULES + row,
          w: run,
        });
        col += run;
      }
    }
    return { rects: out, total: t };
  }, [value]);

  return (
    <div className="qr-craft">
      <svg
        className="qr-craft__code"
        width={size}
        height={size}
        viewBox={`0 0 ${total} ${total}`}
        role="img"
        aria-label={label ? `QR code for ${label}` : "QR code"}
        shapeRendering="crispEdges"
      >
        <rect width={total} height={total} fill={PAPER} rx={2.5} />
        {rects.map((r, i) => (
          <rect
            key={i}
            x={r.x}
            y={r.y}
            width={r.w}
            height={1}
            fill={INK}
          />
        ))}
      </svg>
      {label && <span className="qr-craft__label">{label}</span>}
    </div>
  );
}

export default QrCode;
