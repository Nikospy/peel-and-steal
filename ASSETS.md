# Assets: origin and licence

The MIT licence in `LICENSE` covers the **code**. The media in `public/` and `docs/media/` is described honestly here, because "generated" is not the same as "free for any use".

| What | Where | Origin | Terms |
| --- | --- | --- | --- |
| 36 gift pictures, 8 player figurines | `public/art/gifts`, `public/art/avatars` | Generated with the ElevenLabs image tool (model `bytedance-seedream-5.5`) from the prompts in `docs/assets/provenance.json` | Output of a third-party generator, used under the author's account terms at generation time. Not released under MIT. |
| Boxes, mascot (raccoon), ornaments, wordmark, layers, paper texture | `public/art/scenes`, `public/art/layers`, `public/art/textures` | Generated with Seedream 5.5 through fal.ai (prompts in `docs/assets/scene-prompts.json`) | Same caveat, under fal.ai's terms. |
| App icons, link preview | `public/icons`, `public/og-image.jpg` | Composed from the generated pictures above | Same as their sources. |
| 11 sound effects | `public/sfx` | Generated with the ElevenLabs sound-effects API (prompts in `scripts/generate-assets.mjs`), then trimmed and normalised | ElevenLabs terms for the plan in use at generation time. |
| Fredoka (variable, 300-700) and Space Mono (400, 700) | `public/fonts` | Subsets of the Google Fonts builds. Licence checked in the font files themselves: both carry an OFL notice ("Copyright 2016 The Fredoka Project Authors", "Copyright 2016 The Space Mono Project Authors") | SIL Open Font License 1.1. The licence text is in `public/fonts/OFL.txt` because the OFL requires it to travel with redistributed copies. |
| Screenshots and GIF | `docs/media` | Recorded from this game | Same as the art they show. |

What this means in practice:

- You may read, run, fork and learn from the code under MIT.
- If you want to **redistribute or build a product on the generated art and sounds**, check the current terms of ElevenLabs and fal.ai for your own plan, or replace them. The author has not verified a commercial-use grant for this material, so none is promised here.
- No existing characters, brands or music were used on purpose. Generated images can still resemble things by accident; nobody has run a reverse-image check on all of them.
- Original source PNGs are not in this repository (file names carry the first 8 characters of each source's SHA-256 so every shipped file maps to an entry in `provenance.json`). The `source` paths there point to a private working folder and are kept only as identifiers.
