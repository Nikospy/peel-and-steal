#!/usr/bin/env node
/**
 * PEEL & STEAL — Asset Production CLI (fal.ai + ElevenLabs)
 *
 * Generates bespoke Risograph blind-box collectibles, figurines, and Foley SFX,
 * optimizes them into AVIF/WebP + MP3, and registers everything in
 * `src/art/asset-manifest.json` for zero-code upgrades over the built-in SVGs &
 * procedural Web Audio Foley.
 *
 * Usage:
 *   node scripts/generate-assets.mjs --styleframe   # Generate 3 style references in tmp/styleframe/
 *   node scripts/generate-assets.mjs --all          # Generate all 36 gifts + 8 avatars using styleframe
 *   node scripts/generate-assets.mjs --all --only=frog-matcha-bowl
 *   node scripts/generate-assets.mjs --sfx          # Generate Foley SFX via ElevenLabs
 *   node scripts/generate-assets.mjs --help
 */

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const MANIFEST_PATH = path.join(ROOT, "src/art/asset-manifest.json");
const STYLEFRAME_DIR = path.join(ROOT, "tmp/styleframe");
const PUBLIC_GIFTS_DIR = path.join(ROOT, "public/art/gifts");
const PUBLIC_AVATARS_DIR = path.join(ROOT, "public/art/avatars");
const PUBLIC_SFX_DIR = path.join(ROOT, "public/sfx");

const FAL_BASE_MODEL = process.env.FAL_MODEL || "fal-ai/nano-banana";
const FAL_EDIT_MODEL = process.env.FAL_EDIT_MODEL || "fal-ai/nano-banana/edit";
const FAL_BG_REMOVE_MODEL = "fal-ai/bria/background/remove";

const RISO_STYLE_PROMPT = [
  "Japanese Scandinavian collectible blind-box object illustration",
  "risograph editorial print aesthetic with crisp charcoal ink outlines (#1F1B18)",
  "subtle offset ink misregistration texture, warm cream highlights (#FBF7EF)",
  "limited studio riso palette of vermilion, pine green, cobalt blue, butter gold, mulberry",
  "centered isolated single object on pure solid cream paper background, no text, no watermark, crisp studio silhouette",
].join(", ");

const AVATAR_PROMPTS = {
  "mochi-cat":
    "adorable chubby white ceramic mochi cat blind-box vinyl figurine wearing a vermilion collar and tiny golden lucky bell, rosy cheeks, raised paw",
  "ceramic-frog":
    "glossy pine-green chubby ceramic frog blind-box figurine sitting on a speckled stoneware tea saucer with big pop-up eyes and a tiny golden leaf sprout on its head",
  "matcha-bear":
    "round matcha-green collectible bear blind-box figurine wearing a cozy vermilion knit scarf and holding a tiny steaming ceramic teacup",
  "tin-robot":
    "cute retro cobalt-blue wind-up tin toy robot blind-box figurine with golden antenna, vermilion side wind-up key, cream visor eyes, and chest dial gauge",
  "puffer-fox":
    "cheeky terracotta vinyl fox blind-box figurine wearing a puffy cobalt winter puffer vest with cream collar, fluffy curled tail, mischievous smirk",
  "cloud-bunny":
    "dreamy scalloped cloud-fluffy ceramic bunny blind-box figurine with tall floppy lilac-tinted ears, butter-gold star hairpin, mulberry bow tie",
  "yuzu-duck":
    "plump butter-gold yuzu citrus ceramic duck blind-box figurine with tiny dark sunglasses, fresh pine leaf and blossom on head, vermilion bill",
  "bonsai-ghost":
    "adorable cream ceramic ghost blind-box figurine with a tiny potted pine bonsai tree growing out of its head, rosy cheeks, curious eyes",
};

const SFX_PROMPTS = {
  tap: {
    prompt: "Crisp short tactile cardboard and wooden button tap click, clean foley, dry studio",
    duration: 0.5,
  },
  shake: {
    prompt: "Shaking a small cardboard blind-box package with a ceramic figurine rattling gently inside, cozy tactile foley",
    duration: 0.9,
  },
  peel: {
    prompt: "Satisfying crisp perforated cardboard tear strip peeling open on a collectible blind box, tactile paper rip foley",
    duration: 0.8,
  },
  pop: {
    prompt: "Crisp cheerful hollow box lid and cork pop sound effect, playful tactile studio foley",
    duration: 0.6,
  },
  snatch: {
    prompt: "Heavy rubber stamp thump followed by a punchy playful brass game-show steal sting",
    duration: 1.0,
  },
  cursed: {
    prompt: "Comedic short descending muted wah-wah trombone sad game-show fail sound",
    duration: 1.4,
  },
  chase: {
    prompt: "Sparkling ascending metallic foil chime arpeggio for discovering a rare holographic collectible",
    duration: 1.3,
  },
  star: {
    prompt: "Warm golden tiny brass bell chime ping for starring a wishlist item",
    duration: 0.9,
  },
  tick: {
    prompt: "Subtle crisp wooden metronome countdown tick, single click, studio foley",
    duration: 0.5,
  },
  point: {
    prompt: "Pleasant cozy two-note marimba chime for earning a party game point",
    duration: 0.8,
  },
  fanfare: {
    prompt: "Joyful cozy four-note holiday marimba and brass party victory chord flourish",
    duration: 1.8,
  },
};

/**
 * Load key=value entries from `.env.local` and `.env` without mutating existing process.env vars.
 */
async function loadDotEnv() {
  for (const filename of [".env.local", ".env"]) {
    const filePath = path.join(ROOT, filename);
    if (!existsSync(filePath)) continue;
    const raw = await readFile(filePath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (!(key in process.env)) {
        process.env[key] = val;
      }
    }
  }
}

/**
 * Parse gift catalog metadata directly from shared/catalog-data.ts so prompts stay 100% synced.
 */
async function loadGiftCatalogMeta() {
  const catalogPath = path.join(ROOT, "shared/catalog-data.ts");
  const src = await readFile(catalogPath, "utf8");
  const gifts = [];
  const blockRegex =
    /\{\s*id:\s*"([^"]+)",\s*name:\s*"([^"]+)",[\s\S]*?tagLine:\s*"([^"]+)"/g;
  let match;
  while ((match = blockRegex.exec(src)) !== null) {
    gifts.push({
      id: match[1],
      name: match[2],
      tagLine: match[3],
    });
  }
  return gifts;
}

async function readManifest() {
  try {
    const raw = await readFile(MANIFEST_PATH, "utf8");
    const parsed = JSON.parse(raw);
    return {
      version: parsed.version ?? 1,
      gifts: parsed.gifts ?? {},
      avatars: parsed.avatars ?? {},
      sfx: parsed.sfx ?? {},
    };
  } catch {
    return { version: 1, gifts: {}, avatars: {}, sfx: {} };
  }
}

async function writeManifest(manifest) {
  await mkdir(path.dirname(MANIFEST_PATH), { recursive: true });
  await writeFile(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
}

function printMissingKeyHelp(service, envVar, url) {
  console.error(`\n[generate-assets] Missing ${envVar} for ${service}.`);
  console.error(`\nSetup instructions:`);
  console.error(`  1. Get your API key from ${url}`);
  console.error(`  2. Add this line to ${path.join(ROOT, ".env.local")}:`);
  console.error(`       ${envVar}=your_key_here`);
  console.error(`  3. Re-run the command.\n`);
}

async function callFalSync(modelPath, payload, falKey) {
  const endpoint = `https://fal.run/${modelPath}`;
  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Key ${falKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`fal.ai ${modelPath} failed (HTTP ${res.status}): ${text}`);
  }
  return res.json();
}

function extractFalImageUrl(response) {
  if (response?.image?.url) return response.image.url;
  if (Array.isArray(response?.images) && response.images[0]?.url) {
    return response.images[0].url;
  }
  throw new Error(`Unexpected fal.ai response shape: ${JSON.stringify(response).slice(0, 300)}`);
}

async function downloadBuffer(url) {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed downloading asset ${url} (HTTP ${res.status})`);
  }
  return Buffer.from(await res.arrayBuffer());
}

async function tryLoadSharp() {
  try {
    const mod = await import("sharp");
    return mod.default ?? mod;
  } catch {
    return null;
  }
}

async function hasCli(cmd) {
  try {
    await execFileAsync("which", [cmd]);
    return true;
  } catch {
    return false;
  }
}

/**
 * Trim transparent margins and encode 256px & 512px AVIF + WebP variants.
 * Prefers `sharp` if installed; falls back cleanly to `magick` / `cwebp`.
 */
async function encodeRasterVariants(pngBuffer, outDir, id, publicPrefix) {
  await mkdir(outDir, { recursive: true });
  const hash = createHash("sha256").update(pngBuffer).digest("hex").slice(0, 8);
  const sharp = await tryLoadSharp();
  const entry = {};

  if (sharp) {
    const trimmed = await sharp(pngBuffer).trim().toBuffer();
    for (const size of [256, 512]) {
      const resized = sharp(trimmed).resize(size, size, {
        fit: "contain",
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      });

      const avifName = `${id}.${hash}.${size}.avif`;
      const webpName = `${id}.${hash}.${size}.webp`;

      await resized.clone().avif({ quality: 72, effort: 5 }).toFile(path.join(outDir, avifName));
      await resized.clone().webp({ quality: 84, effort: 5 }).toFile(path.join(outDir, webpName));

      entry[size] = {
        avif: `${publicPrefix}/${avifName}`,
        webp: `${publicPrefix}/${webpName}`,
      };
    }
    return entry;
  }

  // Fallback to ImageMagick (`magick`) and/or `cwebp`
  const canMagick = await hasCli("magick");
  const canCwebp = await hasCli("cwebp");
  if (!canMagick && !canCwebp) {
    throw new Error(
      "No image encoder found. Install `sharp` (`npm i -D sharp`) or ImageMagick (`brew install imagemagick webp`).",
    );
  }

  const tmpSrc = path.join(outDir, `.tmp-${id}-${hash}.png`);
  await writeFile(tmpSrc, pngBuffer);
  try {
    for (const size of [256, 512]) {
      const variant = {};
      const sizedPng = path.join(outDir, `.tmp-${id}-${hash}-${size}.png`);
      if (canMagick) {
        await execFileAsync("magick", [
          tmpSrc,
          "-trim",
          "+repage",
          "-resize",
          `${size}x${size}`,
          "-background",
          "none",
          "-gravity",
          "center",
          "-extent",
          `${size}x${size}`,
          sizedPng,
        ]);

        const avifName = `${id}.${hash}.${size}.avif`;
        try {
          await execFileAsync("magick", [sizedPng, "-quality", "72", path.join(outDir, avifName)]);
          variant.avif = `${publicPrefix}/${avifName}`;
        } catch {
          // Some ImageMagick builds omit libheif/AVIF; WebP still succeeds.
        }

        const webpName = `${id}.${hash}.${size}.webp`;
        await execFileAsync("magick", [sizedPng, "-quality", "84", path.join(outDir, webpName)]);
        variant.webp = `${publicPrefix}/${webpName}`;
      } else if (canCwebp) {
        const webpName = `${id}.${hash}.${size}.webp`;
        await execFileAsync("cwebp", [
          "-q",
          "84",
          "-resize",
          String(size),
          String(size),
          tmpSrc,
          "-o",
          path.join(outDir, webpName),
        ]);
        variant.webp = `${publicPrefix}/${webpName}`;
      }

      if (existsSync(sizedPng)) {
        await unlink(sizedPng).catch(() => {});
      }
      entry[size] = variant;
    }
  } finally {
    await unlink(tmpSrc).catch(() => {});
  }

  return entry;
}

async function runStyleframe(dryRun) {
  const falKey = process.env.FAL_KEY;
  if (!falKey) {
    printMissingKeyHelp("fal.ai", "FAL_KEY", "https://fal.ai/dashboard/keys");
    process.exit(1);
  }

  const targets = [
    {
      name: "blind-box",
      prompt: `Charming closed holiday collectible blind-box kraft cardboard package with vermilion tear-strip perforation and postmark stamp, ${RISO_STYLE_PROMPT}`,
    },
    {
      name: "frog-matcha-bowl",
      prompt: `Hand-thrown speckled ceramic matcha bowl with frothy green tea and a tiny smiling green ceramic frog peeking out of the foam, bamboo whisk beside it, ${RISO_STYLE_PROMPT}`,
    },
    {
      name: "mochi-cat",
      prompt: `${AVATAR_PROMPTS["mochi-cat"]}, ${RISO_STYLE_PROMPT}`,
    },
  ];

  await mkdir(STYLEFRAME_DIR, { recursive: true });
  console.log(`\n[styleframe] Generating 3 reference images via ${FAL_BASE_MODEL}...`);

  for (const target of targets) {
    const outPath = path.join(STYLEFRAME_DIR, `${target.name}.png`);
    if (dryRun) {
      console.log(`  [dry-run] Would generate ${outPath}`);
      continue;
    }
    console.log(`  -> Generating ${target.name}...`);
    const result = await callFalSync(
      FAL_BASE_MODEL,
      {
        prompt: target.prompt,
        image_size: "square_hd",
        num_images: 1,
      },
      falKey,
    );
    const imgUrl = extractFalImageUrl(result);
    const buf = await downloadBuffer(imgUrl);
    await writeFile(outPath, buf);
    console.log(`     Saved ${path.relative(ROOT, outPath)}`);
  }

  console.log(`\nDone! Inspect the 3 reference images in tmp/styleframe/.`);
  console.log(`Once you approve the look, run: npm run assets:generate\n`);
}

async function fileToDataUri(filePath) {
  const buf = await readFile(filePath);
  return `data:image/png;base64,${buf.toString("base64")}`;
}

async function runAllAssets(onlyId, dryRun) {
  const falKey = process.env.FAL_KEY;
  if (!falKey) {
    printMissingKeyHelp("fal.ai", "FAL_KEY", "https://fal.ai/dashboard/keys");
    process.exit(1);
  }

  const giftStylePath = path.join(STYLEFRAME_DIR, "frog-matcha-bowl.png");
  const avatarStylePath = path.join(STYLEFRAME_DIR, "mochi-cat.png");
  if (!existsSync(giftStylePath) || !existsSync(avatarStylePath)) {
    console.error(`\n[generate-assets] Approved styleframe not found in tmp/styleframe/.`);
    console.error(`Run \`npm run assets:styleframe\` first and inspect the references before running \`--all\`.\n`);
    process.exit(1);
  }

  const giftStyleRef = await fileToDataUri(giftStylePath);
  const avatarStyleRef = await fileToDataUri(avatarStylePath);
  const gifts = await loadGiftCatalogMeta();
  const manifest = await readManifest();

  const tasks = [
    ...gifts.map((g) => ({
      kind: "gift",
      id: g.id,
      prompt: `${g.name}: ${g.tagLine}. Match the exact risograph line weight, palette, and charm of the reference image. ${RISO_STYLE_PROMPT}`,
      styleRef: giftStyleRef,
      outDir: PUBLIC_GIFTS_DIR,
      publicPrefix: "/art/gifts",
    })),
    ...Object.entries(AVATAR_PROMPTS).map(([id, desc]) => ({
      kind: "avatar",
      id,
      prompt: `${desc}. Match the exact blind-box ceramic figurine style and risograph print texture of the reference image. ${RISO_STYLE_PROMPT}`,
      styleRef: avatarStyleRef,
      outDir: PUBLIC_AVATARS_DIR,
      publicPrefix: "/art/avatars",
    })),
  ].filter((task) => !onlyId || task.id === onlyId);

  if (tasks.length === 0) {
    console.error(`[generate-assets] No asset matched --only=${onlyId}`);
    process.exit(1);
  }

  console.log(`\n[assets] Processing ${tasks.length} asset(s) using approved styleframe...`);

  for (const task of tasks) {
    if (dryRun) {
      console.log(`  [dry-run] ${task.kind}:${task.id}`);
      continue;
    }

    console.log(`  -> [${task.kind}] ${task.id}: generating image...`);
    const genRes = await callFalSync(
      FAL_EDIT_MODEL,
      {
        prompt: task.prompt,
        image_urls: [task.styleRef],
        num_images: 1,
      },
      falKey,
    );
    const rawUrl = extractFalImageUrl(genRes);

    console.log(`     removing background via ${FAL_BG_REMOVE_MODEL}...`);
    const cutRes = await callFalSync(
      FAL_BG_REMOVE_MODEL,
      { image_url: rawUrl },
      falKey,
    );
    const cutoutUrl = extractFalImageUrl(cutRes);
    const cutoutPng = await downloadBuffer(cutoutUrl);

    console.log(`     trimming & encoding 256px + 512px AVIF/WebP...`);
    const entry = await encodeRasterVariants(
      cutoutPng,
      task.outDir,
      task.id,
      task.publicPrefix,
    );

    if (task.kind === "gift") {
      manifest.gifts[task.id] = entry;
    } else {
      manifest.avatars[task.id] = entry;
    }
    await writeManifest(manifest);
    console.log(`     registered ${task.kind}:${task.id} in src/art/asset-manifest.json`);
  }

  console.log(`\nAll requested visual assets updated cleanly!\n`);
}

async function runSfx(onlyId, dryRun) {
  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!apiKey) {
    printMissingKeyHelp(
      "ElevenLabs",
      "ELEVENLABS_API_KEY",
      "https://elevenlabs.io/app/settings/api-keys",
    );
    process.exit(1);
  }

  await mkdir(PUBLIC_SFX_DIR, { recursive: true });
  const manifest = await readManifest();
  const entries = Object.entries(SFX_PROMPTS).filter(
    ([id]) => !onlyId || id === onlyId,
  );

  if (entries.length === 0) {
    console.error(`[generate-assets] No SFX matched --only=${onlyId}`);
    process.exit(1);
  }

  console.log(`\n[sfx] Generating ${entries.length} Foley effect(s) via ElevenLabs...`);

  for (const [id, spec] of entries) {
    const outPath = path.join(PUBLIC_SFX_DIR, `${id}.mp3`);
    if (dryRun) {
      console.log(`  [dry-run] Would generate ${path.relative(ROOT, outPath)}`);
      continue;
    }

    console.log(`  -> Synthesizing sfx:${id} (${spec.duration}s)...`);
    const res = await fetch("https://api.elevenlabs.io/v1/sound-generation", {
      method: "POST",
      headers: {
        "xi-api-key": apiKey,
        "Content-Type": "application/json",
        Accept: "audio/mpeg",
      },
      body: JSON.stringify({
        text: spec.prompt,
        duration_seconds: spec.duration,
        prompt_influence: 0.45,
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`ElevenLabs SFX "${id}" failed (HTTP ${res.status}): ${errText}`);
    }

    const mp3Buffer = Buffer.from(await res.arrayBuffer());
    await writeFile(outPath, mp3Buffer);
    manifest.sfx[id] = `/sfx/${id}.mp3`;
    await writeManifest(manifest);
    console.log(`     Saved ${path.relative(ROOT, outPath)}`);
  }

  console.log(`\nAll requested Foley SFX registered in src/art/asset-manifest.json!\n`);
}

function printHelp() {
  console.log(`
PEEL & STEAL Asset Production Script

Flags:
  --styleframe       Generate 3 reference images in tmp/styleframe/ via fal.ai
  --all              Generate all 36 gifts + 8 avatars using approved styleframe
  --sfx              Generate Foley MP3s via ElevenLabs Sound Generation API
  --only=<id>        Restrict --all or --sfx to a single gift/avatar/sfx ID
  --dry-run          Print planned actions without calling external APIs
  --help             Show this message

Environment (.env.local or shell):
  FAL_KEY            Required for --styleframe and --all
  ELEVENLABS_API_KEY Required for --sfx
  FAL_MODEL          Optional override for base model (default: ${FAL_BASE_MODEL})
  FAL_EDIT_MODEL     Optional override for reference-edit model (default: ${FAL_EDIT_MODEL})
`);
}

async function main() {
  await loadDotEnv();
  const args = process.argv.slice(2);
  const flags = new Set(args.filter((a) => a.startsWith("--") && !a.includes("=")));
  const onlyArg = args.find((a) => a.startsWith("--only="));
  const onlyId = onlyArg ? onlyArg.slice("--only=".length).trim() : null;
  const dryRun = flags.has("--dry-run");

  if (flags.has("--help") || args.length === 0) {
    printHelp();
    return;
  }

  if (flags.has("--styleframe")) {
    await runStyleframe(dryRun);
  }
  if (flags.has("--all")) {
    await runAllAssets(onlyId, dryRun);
  }
  if (flags.has("--sfx")) {
    await runSfx(onlyId, dryRun);
  }
}

main().catch((err) => {
  console.error(`\n[generate-assets] Error: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
