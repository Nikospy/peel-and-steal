import {
  DECK_LIST,
  type PlayerPublic,
  type RoomSnapshot,
} from "../../shared/protocol.ts";
import { artBounds, artSrc } from "../art/AssetArt";
import { haulOf, pointsText, signed } from "./haul";

const A4_WIDTH_PX = 1240; // 150 DPI A4 width
const A4_HEIGHT_PX = 1754; // 150 DPI A4 height
const A4_WIDTH_PT = 595.28;
const A4_HEIGHT_PT = 841.89;

/* The same paper world as the screen: cream stock, cocoa ink, the riso inks. */
const COLORS = {
  paper: "#f3e9d6",
  paperBright: "#fdf8ee",
  ink: "#3a2a1c",
  inkSoft: "#66513d",
  stitch: "rgba(124, 92, 56, 0.42)",
  vermilion: "#c9442c",
  pine: "#2b6449",
  cobalt: "#3a5a94",
  gold: "#eeb65a",
  goldDeep: "#b57c21",
};

const DISPLAY = "Fredoka, 'Trebuchet MS', sans-serif";
const MONO = "'Space Mono', ui-monospace, monospace";


const imageCache = new Map<string, Promise<HTMLImageElement | null>>();

function getDeckName(deckId: string): string {
  return DECK_LIST.find((d) => d.id === deckId)?.name ?? "Holiday Mix";
}

function formatReceiptDate(date = new Date()): string {
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

/* -- Assets: fonts and artwork must be in memory before the canvas draws ------- */

async function loadFonts(): Promise<void> {
  if (typeof document === "undefined" || !("fonts" in document)) return;
  try {
    await Promise.all([
      document.fonts.load(`600 64px ${DISPLAY}`),
      document.fonts.load(`500 24px ${DISPLAY}`),
      document.fonts.load(`400 20px ${MONO}`),
      document.fonts.load(`700 20px ${MONO}`),
    ]);
  } catch {
    // A missing face falls back to the next one in the stack.
  }
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  const cached = imageCache.get(src);
  if (cached) return cached;
  const pending = new Promise<HTMLImageElement | null>((resolve) => {
    const image = new Image();
    image.decoding = "async";
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
  imageCache.set(src, pending);
  return pending;
}

function loadArt(kind: "gift" | "avatar" | "scene", id: string): Promise<HTMLImageElement | null> {
  const variant = artSrc(kind, id, 256);
  const src = variant?.webp ?? variant?.avif;
  return src ? loadImage(src) : Promise.resolve(null);
}

/* -- Shapes and text ----------------------------------------------------------- */

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawSerratedDivider(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  toothWidth = 14,
  toothHeight = 6,
): void {
  ctx.save();
  ctx.strokeStyle = COLORS.ink;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x, y);
  let curX = x;
  let up = true;
  while (curX < x + width) {
    const nextX = Math.min(curX + toothWidth / 2, x + width);
    ctx.lineTo(nextX, up ? y - toothHeight : y + toothHeight);
    curX = nextX;
    up = !up;
  }
  ctx.stroke();
  ctx.restore();
}

function dashedRule(ctx: CanvasRenderingContext2D, x: number, y: number, width: number): void {
  ctx.save();
  ctx.setLineDash([10, 8]);
  ctx.strokeStyle = COLORS.stitch;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + width, y);
  ctx.stroke();
  ctx.restore();
}


function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 4 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1).trimEnd();
  }
  return `${out}…`;
}

/** A sheet of bright paper with the thread still in it. */
function drawPaperCard(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  ctx.save();
  ctx.shadowColor = "rgba(84, 56, 24, 0.3)";
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 12;
  roundedRectPath(ctx, x, y, w, h, 22);
  ctx.fillStyle = COLORS.paperBright;
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.setLineDash([9, 7]);
  ctx.strokeStyle = COLORS.stitch;
  ctx.lineWidth = 2.2;
  roundedRectPath(ctx, x + 9, y + 9, w - 18, h - 18, 14);
  ctx.stroke();
  ctx.restore();
}

/** Draws the object of a cut-out (without its transparent margin) into a box. */
function drawCutout(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement | null,
  kind: "gift" | "avatar" | "scene",
  id: string,
  x: number,
  y: number,
  size: number,
  shadow = true,
): void {
  if (!image) return;
  const bounds = artBounds(kind, id) ?? [0, 0, 1, 1];
  const [bx, by, bw, bh] = bounds;
  const sx = bx * image.naturalWidth;
  const sy = by * image.naturalHeight;
  const sw = bw * image.naturalWidth;
  const sh = bh * image.naturalHeight;
  const scale = size / Math.max(sw, sh);
  const dw = sw * scale;
  const dh = sh * scale;
  ctx.save();
  if (shadow) {
    ctx.shadowColor = "rgba(84, 56, 24, 0.34)";
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 6;
  }
  ctx.drawImage(image, sx, sy, sw, sh, x + (size - dw) / 2, y + (size - dh) / 2, dw, dh);
  ctx.restore();
}

/** A figurine in a paper disc, wearing its Santa hat. */
async function drawFigurine(
  ctx: CanvasRenderingContext2D,
  player: PlayerPublic,
  cx: number,
  cy: number,
  radius: number,
): Promise<void> {
  const avatar = await loadArt("avatar", player.avatar);

  ctx.save();
  ctx.shadowColor = "rgba(84, 56, 24, 0.26)";
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 3;
  ctx.fillStyle = COLORS.paperBright;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  if (avatar) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius - 2, 0, Math.PI * 2);
    ctx.clip();
    const inner = radius * 2 - 10;
    ctx.drawImage(avatar, cx - inner / 2, cy - inner / 2, inner, inner);
    ctx.restore();
  }
}


function drawThermalBarcode(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  seed: string,
): void {
  ctx.save();
  ctx.fillStyle = COLORS.ink;
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  let curX = x;
  while (curX < x + width - 4) {
    hash = Math.imul(hash ^ (hash >>> 13), 1274126177);
    const barW = 2 + (Math.abs(hash) % 5);
    const gapW = 2 + (Math.abs(hash >>> 4) % 4);
    ctx.fillRect(curX, y, Math.min(barW, x + width - curX), height);
    curX += barW + gapW;
  }
  ctx.restore();
}

/* -- One player's card ---------------------------------------------------------- */

async function drawPlayerCard(
  ctx: CanvasRenderingContext2D,
  room: RoomSnapshot,
  player: PlayerPublic,
  x: number,
  y: number,
  width: number,
  height: number,
): Promise<void> {
  const narrow = width < 330;
  const compact = height < 360;
  const pad = compact ? 24 : 32;
  const innerX = x + pad;
  const innerW = width - pad * 2;
  const bottom = y + height - pad;
  const avatarRadius = compact || narrow ? 28 : 36;
  const thumb = narrow ? 56 : compact ? 56 : 66;

  drawPaperCard(ctx, x, y, width, height);

  // Who.
  const headY = y + pad + avatarRadius;
  await drawFigurine(ctx, player, innerX + avatarRadius, headY, avatarRadius);
  const textX = innerX + avatarRadius * 2 + 14;
  const textW = innerX + innerW - textX;
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = COLORS.ink;
  ctx.font = `600 ${narrow || compact ? 25 : 30}px ${DISPLAY}`;
  ctx.fillText(fitText(ctx, player.name, textW), textX, headY + (compact ? 4 : -2));
  if (!compact) {
    ctx.fillStyle = COLORS.inkSoft;
    ctx.font = `400 17px ${MONO}`;
    const boxes = player.shelf.length === 1 ? "box" : "boxes";
    ctx.fillText(`${pointsText(player.score)} · ${player.shelf.length} ${boxes} taken home`, textX, headY + 24);
  }

  let curY = headY + avatarRadius + (compact ? 12 : 20);
  dashedRule(ctx, innerX, curY, innerW);
  curY += compact ? 28 : 34;
  const fits = (needed: number) => curY + needed <= bottom;

  const sectionTitle = (title: string, color: string) => {
    ctx.fillStyle = color;
    ctx.font = `700 18px ${MONO}`;
    ctx.fillText(title, innerX, curY);
    curY += 22;
  };

  // The haul: every gift with what it is worth, like lines on a till receipt.
  sectionTitle("Haul", COLORS.vermilion);
  const haul = haulOf(room, player);
  const rowH = thumb + 10;
  const priceColW = 86;
  if (haul.lines.length === 0) {
    ctx.fillStyle = COLORS.inkSoft;
    ctx.font = `italic 500 20px ${DISPLAY}`;
    ctx.fillText("Went home with ribbons only.", innerX, curY + 18);
    curY += 38;
  } else {
    const nameSize = narrow ? 18 : compact ? 20 : 22;
    const nameW = innerW - thumb - 16 - priceColW;
    const arts = await Promise.all(haul.lines.map((line) => loadArt("gift", line.gift.id)));
    const reserve = 2 * 30 + 16;
    for (const [index, line] of haul.lines.entries()) {
      if (!fits(rowH + reserve)) {
        ctx.fillStyle = COLORS.inkSoft;
        ctx.font = `400 16px ${MONO}`;
        ctx.fillText(`+ ${haul.lines.length - index} more`, innerX, curY + 16);
        curY += 24;
        break;
      }
      drawCutout(ctx, arts[index] ?? null, "gift", line.gift.id, innerX, curY, thumb);
      const textX = innerX + thumb + 16;
      ctx.fillStyle = COLORS.ink;
      ctx.font = `500 ${nameSize}px ${DISPLAY}`;
      ctx.fillText(fitText(ctx, line.gift.name, nameW), textX, curY + nameSize + 2);
      ctx.fillStyle = COLORS.inkSoft;
      ctx.font = `400 15px ${MONO}`;
      const paid = line.paid > 0 ? `paid ${line.paid}` : "paid 0";
      ctx.fillText(fitText(ctx, `${line.how} · ${paid}`, nameW), textX, curY + nameSize + 24);
      ctx.textAlign = "right";
      ctx.fillStyle = line.value < 0 ? COLORS.vermilion : COLORS.ink;
      ctx.font = `700 22px ${MONO}`;
      ctx.fillText(signed(line.value), innerX + innerW, curY + nameSize + 2);
      ctx.textAlign = "left";
      curY += rowH;
    }
  }

  // Ribbons kept and the total, ruled off like a till.
  curY += 6;
  dashedRule(ctx, innerX, curY, innerW);
  curY += 28;
  const tillRow = (label: string, value: string, bold: boolean) => {
    ctx.fillStyle = COLORS.ink;
    ctx.font = `${bold ? 700 : 400} ${bold ? 22 : 18}px ${MONO}`;
    ctx.fillText(label, innerX, curY);
    ctx.textAlign = "right";
    ctx.fillText(value, innerX + innerW, curY);
    ctx.textAlign = "left";
    curY += bold ? 32 : 28;
  };
  tillRow("Ribbons kept", signed(haul.ribbons), false);
  tillRow("Total", `${haul.total}`, true);
}

/* -- The sheet ------------------------------------------------------------------ */

async function renderReceiptCanvas(room: RoomSnapshot): Promise<HTMLCanvasElement> {
  const canvas = document.createElement("canvas");
  canvas.width = A4_WIDTH_PX;
  canvas.height = A4_HEIGHT_PX;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not acquire 2D canvas context for PDF receipt");
  }

  await loadFonts();
  const mascot = await loadArt("scene", "mascot-hello");

  ctx.fillStyle = COLORS.paper;
  ctx.fillRect(0, 0, A4_WIDTH_PX, A4_HEIGHT_PX);

  const margin = 56;
  ctx.save();
  ctx.setLineDash([12, 9]);
  ctx.strokeStyle = COLORS.stitch;
  ctx.lineWidth = 2.6;
  roundedRectPath(ctx, margin, margin, A4_WIDTH_PX - margin * 2, A4_HEIGHT_PX - margin * 2, 26);
  ctx.stroke();
  ctx.restore();

  const left = margin + 44;
  const right = A4_WIDTH_PX - margin - 44;
  const contentW = right - left;

  // Header: the word, the date, the stamp, the raccoon.
  let curY = margin + 96;
  ctx.textBaseline = "alphabetic";
  ctx.font = `500 22px ${MONO}`;
  ctx.fillStyle = COLORS.vermilion;
  ctx.fillText("Haul receipt", left, curY);

  curY += 78;
  const words: Array<[string, string]> = [
    ["Peel", COLORS.vermilion],
    [" & ", COLORS.goldDeep],
    ["Steal", COLORS.pine],
  ];
  ctx.font = `600 72px ${DISPLAY}`;
  let wordX = left;
  for (const [word, color] of words) {
    ctx.fillStyle = color;
    ctx.fillText(word, wordX, curY);
    wordX += ctx.measureText(word).width;
  }

  curY += 44;
  const metaText = `${formatReceiptDate()}  ·  Room ${room.code}  ·  ${getDeckName(room.deck)}`;
  ctx.fillStyle = COLORS.inkSoft;
  ctx.font = `400 19px ${MONO}`;
  ctx.fillText(metaText, left, curY);

  ctx.save();
  ctx.font = `700 18px ${MONO}`;
  const stampW = ctx.measureText(room.postmark).width + 36;
  curY += 52;
  ctx.translate(left + stampW, curY - 6);
  ctx.rotate(-0.03);
  ctx.setLineDash([8, 6]);
  ctx.strokeStyle = COLORS.cobalt;
  ctx.lineWidth = 2.4;
  roundedRectPath(ctx, -stampW, -26, stampW, 40, 8);
  ctx.stroke();
  ctx.fillStyle = COLORS.cobalt;
  ctx.textAlign = "center";
  ctx.fillText(room.postmark, -stampW / 2, 2);
  ctx.restore();

  drawCutout(ctx, mascot, "scene", "mascot-hello", right - 200, margin + 34, 190, false);

  curY += 46;
  drawSerratedDivider(ctx, left, curY, contentW);
  curY += 44;

  // Table awards, as one sewn strip.
  if (room.awards.length > 0) {
    const stripH = 84;
    drawPaperCard(ctx, left, curY, contentW, stripH);
    const slice = room.awards.slice(0, 4);
    const colW = contentW / slice.length;
    ctx.textBaseline = "alphabetic";
    slice.forEach((award, index) => {
      const ax = left + index * colW + 26;
      const winners = award.playerIds
        .map((pid) => room.players.find((p) => p.id === pid)?.name ?? "")
        .filter(Boolean)
        .join(" & ");
      ctx.fillStyle = COLORS.inkSoft;
      ctx.font = `700 16px ${MONO}`;
      ctx.fillText(award.title, ax, curY + 32);
      ctx.fillStyle = COLORS.ink;
      ctx.font = `600 24px ${DISPLAY}`;
      ctx.fillText(fitText(ctx, winners || "—", colW - 44), ax, curY + 62);
    });
    curY += stripH + 30;
  }

  // One card per person. Bots do not get a card: nobody shops for a bot.
  const people = room.players.filter((player) => !player.isBot);
  const footerHeight = 190;
  const available = A4_HEIGHT_PX - margin - footerHeight - curY;
  const count = people.length;
  const cols = count <= 2 ? 1 : count <= 4 ? 2 : count <= 6 ? 3 : 4;
  const rows = Math.max(1, Math.ceil(count / cols));
  const gapX = count <= 4 ? 28 : 20;
  const gapY = 24;
  const cardW = (contentW - gapX * (cols - 1)) / cols;
  const cardH = Math.min(520, Math.floor((available - gapY * (rows - 1)) / rows));

  for (const [index, player] of people.entries()) {
    const col = index % cols;
    const row = Math.floor(index / cols);
    await drawPlayerCard(
      ctx,
      room,
      player,
      left + col * (cardW + gapX),
      curY + row * (cardH + gapY),
      cardW,
      cardH,
    );
  }

  // Footer: the tear line, the barcode, the promise.
  const footerTop = A4_HEIGHT_PX - margin - footerHeight + 20;
  drawSerratedDivider(ctx, left, footerTop, contentW);
  drawThermalBarcode(ctx, left, footerTop + 40, 320, 62, `${room.code}-${room.postmark}-${people.length}`);

  ctx.fillStyle = COLORS.ink;
  ctx.font = `700 18px ${MONO}`;
  ctx.fillText(`Receipt no. ${room.code}-${room.totalRounds}`, left, footerTop + 136);

  ctx.textAlign = "right";
  ctx.fillStyle = COLORS.vermilion;
  ctx.font = `600 30px ${DISPLAY}`;
  ctx.fillText("Every ribbon counted.", right, footerTop + 74);
  ctx.fillStyle = COLORS.inkSoft;
  ctx.font = `400 17px ${MONO}`;
  ctx.fillText("Packed on Netlify Server · Peel & Steal", right, footerTop + 112);
  ctx.textAlign = "left";

  return canvas;
}

/* -- PDF encoding --------------------------------------------------------------- */

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function buildSingleImagePdf(
  jpegBytes: Uint8Array,
  imgWidthPx: number,
  imgHeightPx: number,
): Uint8Array {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let byteLength = 0;

  const pushBytes = (bytes: Uint8Array) => {
    chunks.push(bytes);
    byteLength += bytes.byteLength;
  };
  const pushStr = (str: string) => pushBytes(encoder.encode(str));

  pushStr("%PDF-1.4\n");
  pushBytes(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  offsets.push(byteLength);
  pushStr("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  offsets.push(byteLength);
  pushStr("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");

  offsets.push(byteLength);
  pushStr(
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4_WIDTH_PT} ${A4_HEIGHT_PT}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`,
  );

  offsets.push(byteLength);
  pushStr(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imgWidthPx} /Height ${imgHeightPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.byteLength} >>\nstream\n`,
  );
  pushBytes(jpegBytes);
  pushStr("\nendstream\nendobj\n");

  const contentStream = `q\n${A4_WIDTH_PT} 0 0 ${A4_HEIGHT_PT} 0 0 cm\n/Im0 Do\nQ\n`;
  const contentBytes = encoder.encode(contentStream);
  offsets.push(byteLength);
  pushStr(`5 0 obj\n<< /Length ${contentBytes.byteLength} >>\nstream\n`);
  pushBytes(contentBytes);
  pushStr("endstream\nendobj\n");

  const xrefStart = byteLength;
  pushStr(`xref\n0 ${offsets.length + 1}\n`);
  pushStr("0000000000 65535 f \n");
  for (const offset of offsets) {
    pushStr(`${String(offset).padStart(10, "0")} 00000 n \n`);
  }
  pushStr(
    `trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`,
  );

  const out = new Uint8Array(byteLength);
  let cursor = 0;
  for (const chunk of chunks) {
    out.set(chunk, cursor);
    cursor += chunk.byteLength;
  }
  return out;
}

/** Renders the receipt and packs it into a one-page PDF. Waits for fonts and artwork. */
export async function buildHaulPdfBlob(room: RoomSnapshot): Promise<Blob> {
  const canvas = await renderReceiptCanvas(room);
  const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx === -1) {
    throw new Error("Failed to encode the haul receipt canvas to JPEG");
  }
  const jpegBytes = base64ToUint8Array(dataUrl.slice(commaIdx + 1));
  const pdfBytes = buildSingleImagePdf(jpegBytes, canvas.width, canvas.height);
  const pdfBuffer = pdfBytes.buffer.slice(
    pdfBytes.byteOffset,
    pdfBytes.byteOffset + pdfBytes.byteLength,
  ) as ArrayBuffer;
  return new Blob([pdfBuffer], { type: "application/pdf" });
}

/** Downloads the receipt. Resolves once the browser has the file. */
export async function downloadHaulPdf(
  room: RoomSnapshot,
  filename = "peel-and-steal-receipt.pdf",
): Promise<void> {
  const blob = await buildHaulPdfBlob(room);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function formatHaulShareText(
  room: RoomSnapshot,
  shareUrl: string,
): string {
  const lines: string[] = [
    `Peel & Steal · who took what home (table ${room.code})`,
    `${room.postmark} · ${getDeckName(room.deck)}`,
    "",
  ];

  const ranked = [...room.players].sort((a, b) => b.score - a.score);
  for (const player of ranked) {
    const haul = haulOf(room, player);
    lines.push(`${player.name}: ${pointsText(player.score)}`);
    for (const line of haul.lines) {
      lines.push(`  ${line.gift.name} ${signed(line.value)} (paid ${line.paid})`);
    }
    lines.push(`  Ribbons kept ${signed(haul.ribbons)}`);
    lines.push("");
  }

  lines.push(`Play at ${shareUrl}`);
  return lines.join("\n");
}

export async function shareHaul(
  room: RoomSnapshot,
  shareUrl: string,
): Promise<"shared" | "copied" | "cancelled" | "failed"> {
  const text = formatHaulShareText(room, shareUrl);
  const title = `Peel & Steal haul (table ${room.code})`;

  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      await navigator.share({ title, text, url: shareUrl });
      return "shared";
    } catch (err) {
      // A dismissed share sheet is a choice, not a request to copy instead.
      if (err instanceof DOMException && err.name === "AbortError") {
        return "cancelled";
      }
    }
  }

  if (
    typeof navigator !== "undefined" &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === "function"
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return "copied";
    } catch {
      // Fall through to the textarea fallback.
    }
  }

  if (typeof document !== "undefined") {
    try {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.setAttribute("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand("copy");
      textarea.remove();
      if (ok) return "copied";
    } catch {
      return "failed";
    }
  }

  return "failed";
}
