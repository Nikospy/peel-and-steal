---
name: PEEL & STEAL
description: One paper world. Boxes, gifts, tags and buttons are cut from the same sheet as the artwork, on a woven linen table.
colors:
  paper-ground: "#ebdcba"
  paper: "#ebe0cd"
  paper-bright: "#fdf8ee"
  paper-warm: "#f6ecda"
  paper-deep: "#dcc9a3"
  ink: "#3a2a1c"
  ink-soft: "#66513d"
  ink-muted: "#705c47"
  cream: "#fffbf2"
  vermilion: "#c9442c"
  vermilion-paper: "#d65037"
  vermilion-deep: "#98301f"
  pine: "#2b6449"
  pine-paper: "#557851"
  pine-deep: "#1b4633"
  cobalt: "#3a5a94"
  cobalt-paper: "#496088"
  cobalt-deep: "#28406e"
  gold: "#eeb65a"
  gold-deep: "#b57c21"
  plum: "#764152"
  plum-deep: "#522c39"
  moss: "#5c7a4a"
  moss-deep: "#40582f"
  fox: "#a64f16"
  fox-deep: "#7c3a0e"
  teal: "#3b6b6b"
  teal-deep: "#274b4b"
typography:
  scale:
    xs: "0.8125rem"
    sm: "0.875rem"
    row: "0.9375rem"
    base: "1rem"
    md: "1.125rem"
    action: "1.1875rem"
    lg: "1.375rem"
    xl: "1.625rem"
    2xl: "2rem"
  display:
    fontFamily: "Fredoka, 'Trebuchet MS', 'Segoe UI', system-ui, sans-serif"
    fontSize: "clamp(2.5rem, 11.5vw, 2.875rem)"
    fontWeight: 700
    lineHeight: 1
  headline:
    fontFamily: "Fredoka, 'Trebuchet MS', 'Segoe UI', system-ui, sans-serif"
    fontSize: "clamp(1.625rem, 7.5vw, 1.875rem)"
    fontWeight: 600
    lineHeight: 1.1
  subhead:
    fontFamily: "Fredoka, 'Trebuchet MS', 'Segoe UI', system-ui, sans-serif"
    fontSize: "clamp(1.1875rem, 5.5vw, 1.375rem)"
    fontWeight: 600
    lineHeight: 1.2
  title:
    fontFamily: "Fredoka, 'Trebuchet MS', 'Segoe UI', system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.25
  body:
    fontFamily: "Fredoka, 'Trebuchet MS', 'Segoe UI', system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Fredoka, 'Trebuchet MS', 'Segoe UI', system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 500
    lineHeight: 1.35
  stamp:
    fontFamily: "'Space Mono', ui-monospace, 'SF Mono', Menlo, Consolas, monospace"
    fontSize: "0.8125rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "0.02em"
rounded:
  sm: "10px"
  control: "14px"
  md: "16px"
  button: "18px"
  lg: "22px"
  pill: "999px"
spacing:
  step-1: "4px"
  step-2: "8px"
  step-3: "12px"
  step-4: "16px"
  step-5: "20px"
  step-6: "24px"
  step-7: "32px"
  step-8: "44px"
components:
  button-primary:
    backgroundColor: "{colors.vermilion}"
    textColor: "{colors.cream}"
    rounded: "{rounded.button}"
    padding: "12px 22px 13px"
    height: "56px"
  button-primary-pine:
    backgroundColor: "{colors.pine}"
    textColor: "{colors.cream}"
    rounded: "{rounded.button}"
    padding: "12px 22px 13px"
    height: "56px"
  button-primary-gold:
    backgroundColor: "{colors.gold}"
    textColor: "{colors.ink}"
    rounded: "{rounded.button}"
    padding: "12px 22px 13px"
    height: "56px"
  button-primary-paper:
    backgroundColor: "{colors.paper-bright}"
    textColor: "{colors.ink}"
    rounded: "{rounded.button}"
    padding: "12px 22px 13px"
    height: "56px"
  button-small:
    backgroundColor: "{colors.vermilion}"
    textColor: "{colors.cream}"
    rounded: "{rounded.control}"
    padding: "10px 16px 12px"
    height: "44px"
  input:
    backgroundColor: "{colors.paper-warm}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "12px 16px"
    height: "52px"
  chip:
    backgroundColor: "{colors.paper-bright}"
    textColor: "{colors.ink-soft}"
    rounded: "{rounded.pill}"
    padding: "5px 13px"
  card:
    backgroundColor: "{colors.paper-bright}"
    rounded: "{rounded.lg}"
    padding: "16px"
---


# Design System: PEEL & STEAL

## Overview

**Creative North Star: "The Wrapping Table"**

Everything on screen is a thing lying on a linen table where presents are being wrapped: sheets of cream and inked riso paper, a woven ground, tags, stamps and boxes of cut paper. A button is a piece of paper with the thread still in it; a card is a bright sheet laid down; an input is a shape pressed into the paper. Nothing is a web control wearing a texture. The interface and the artwork are one material, so the boxed gifts, the figurines and the mascot never sit inside a UI that looks different from them.

The palette is warm and low-key on the ground and saturated only on things you can pick up: cream, cocoa and linen everywhere, vermilion, pine, cobalt and gold for the pieces that matter. Depth is small and physical: paper has a thickness and a shadow, and it lifts only by that thickness. Motion belongs to the box: it drops, shakes, tears and bursts. The holidays are carried by the objects themselves (the garland of paper ornaments along the top edge, the ornaments falling as confetti), not by a festive recolour of the UI.

**Key Characteristics:**

- One sheet for everything: the same fill, edge and shadow build a button, a tag, a card and a pill.
- Buttons peel like stickers: the top-right corner is cut away and its flap folds back, showing the pale back of the paper (26px, 18px on player choices, 16px on small buttons).
- Chips are gift tags: one end cut to a point and punched with a hole, no stitch.
- A woven linen ground with visible fibre; bright paper reads as sheets laid on it.
- Inked riso papers with cream type and cream dashed stitching sewn inside.
- One typeface (Fredoka) for display and body; monospace only where a machine printed the thing.
- Holiday cues on the objects: the Santa hat, a garland of paper ornaments.

## Colors

Warm neutrals do all the quiet work; four saturated papers mark everything a player can act on.

### Primary

- **Riso Vermilion** (#C9442C): the main action on every screen (Play, Start unboxing, Snatch it!, Rip it open) and the urgent timer. Its printed-box shade (#D65037) and its shadow (#98301F) exist only as the button's thickness and the wrapped box.
- **Riso Pine** (#2B6449): the calm alternative and the facts: Play solo, Next box, the round pill, the series name on a tag, points gained.

### Secondary

- **Riso Cobalt** (#3A5A94): the postal mark and cobalt rarity; with its printed shade (#496088) a player's colour and a bot badge.
- **Ribbon Gold** (#EEB65A): what is saved or won: the chosen bid, the host badge, the selected outline. Always with cocoa type, never cream. Old Gold (#B57C21) is its shadow and the keyboard focus ring.
- **Riso Mulberry** (#764152), **Riso Moss** (#5C7A4A), **Riso Fox** (#A64F16), **Riso Teal** (#3B6B6B): the remaining printed boxes and the players' colours around a table of eight. Each has one shadow shade.

### Neutral

- **Linen Table** (#EBDCBA): the ground on every screen, a woven texture under a light yellow tint.
- **Texture Cream** (#EBE0CD): the canvas under the texture, shown for the moment before the fibre arrives.
- **Fresh Sheet** (#FDF8EE): cards, tags, chips and cream buttons.
- **Pressed Cream** (#F6ECDA): inset fields (the name input) and quiet badges.
- **Pressed Edge** (#DCC9A3): the thickness of a cream button or chip.
- **Cocoa Ink** (#3A2A1C): headings, names, anything that must be read first.
- **Cocoa, Thinned** (#66513D): supporting text on cream or on the ground (hints, captions, points). Still 4.5:1 or better on both.
- **Pencil Cocoa** (#705C47): placeholders only.
- **Thread Cream** (#FFFBF2): all type on inked paper and the thread sewn into it.

### Named Rules

**The Cream, Never White Rule.** Type on an inked paper is Thread Cream. Pure white appears nowhere in the interface; even the thread is paper.

**The One Accent Per Action Rule.** A screen has at most one vermilion action. Pine carries the quieter second action and the facts; gold appears only after the player has saved or won something.

## Typography

**Display Font:** Fredoka (self-hosted, weights 300–700; fallback Trebuchet MS, Segoe UI, system-ui)
**Body Font:** Fredoka (the same family)
**Label/Mono Font:** Space Mono (self-hosted, 400 and 700; fallback ui-monospace, SF Mono, Menlo)

**Character:** A rounded geometric sans with soft terminals, friendly without being childish. It reads as hand-labelled packaging rather than as an app. Weight, not a second family, carries the hierarchy.

### Hierarchy

- **Display** (700, clamp(2.5rem, 11.5vw, 2.875rem), 40–46px): the room code, the largest type on a phone. The shared screen has its own steps, up to 6rem for the same code.
- **Headline** (600, clamp(1.625rem, 7.5vw, 1.875rem), line-height 1.05–1.1): one per screen — "What's it worth to you?", "Tear it open", "Host a table or join one". Always balanced.
- **Subhead** (600, clamp(1.1875rem, 5.5vw, 1.375rem), 19–22px, line-height 1.2): the gift's name and the one sentence that says what happened to the box.
- **Title** (600, 1.125rem, line-height 1.25): a section's own heading ("Final standings", "Bids on this box") and the gift's name. A heading is never preceded by a smaller label.
- **Body** (400, 1rem, line-height 1.5): running text and descriptions, set to about 32ch when it explains one thing.
- **Label** (500–600, 0.875rem, line-height 1.2–1.35): chips, hints at 0.8125rem, facts on a tag.
- **Action** (600, 1.1875rem, line-height 1.1): the words on every sewn button. List rows set their names at 0.9375rem.
- **Stamp** (Space Mono 700, 0.8125rem, tracking 0.02em): the postal mark and the thermal receipt. Numbers that change (timers, scores) use tabular figures.

### Named Rules

**The One Face Rule.** Fredoka sets everything a person writes or reads, from the headline to the hint. Hierarchy comes from size and weight only.

**The Machine's Type Rule.** Space Mono is used only for what a machine printed: the postmark stamp and the haul receipt. It is never a costume for "technical".

## Layout

One column, centred, never wider than 460px, with the living-room display as the one exception (a 1280×720 sheet, zoomed to the real screen). Every screen is header, body, footer stacked in a flex column of at least the full viewport height. The footer sits in normal flow at the end and never covers what follows it; the single exception is the host's action on a reveal, which holds the bottom edge of the window once the snatch window has closed.

The page is padded by the safe-area insets (at least 14px at the top and 16px at the sides and bottom; 10, 16 and 12 on short handsets) plus 14px at the top and 34px at the bottom. The garland cord runs along the top edge; on phones only its two outer ornaments hang, on short threads, clear of the header row.

Spacing runs on a 4px base: 4, 8, 12, 16, 20, 24, 32, 44. Groups are tight (6–10px inside a list or between stacked actions) and separations generous (14px between blocks on a phone, 20px between the sections of the results screen). A section heading sits closer to its own list than to the block before it.

Breakpoints follow the device, not a grid: short handsets up to 700px tall get a 48px primary button, a 4px paper thickness and a tighter box; phones up to 374px and 359px wide set the tag and the header tighter; from 900px wide the garland grows and all four ornaments hang; a window narrower than 900px shows the living-room page as one scrollable column; from 1800px the garland grows once more.

## Elevation & Depth

Hybrid, and all of it physical. Every piece of paper is a flat fill with a paper-thickness edge: a blur-free layer in the same sheet's shadow colour directly beneath it, plus one soft shadow with an offset and a blur. Paper resting on the table has only a contact shadow; a card has a wider one; the swing tag and the snatch stamp float. Fields are pressed into the paper with an inset shadow. A control lifts or presses by exactly its own thickness.

### Shadow Vocabulary

- **Contact** (`0 2px 3px rgba(84, 56, 24, 0.16)`): chips, list rows, small paper pieces at rest.
- **Card** (`0 2px 3px rgba(84, 56, 24, 0.08), 0 14px 24px -16px rgba(84, 56, 24, 0.45)`): cards and panels.
- **Float** (`0 18px 28px -14px rgba(84, 56, 24, 0.52)`): the swing tag, the snatch stamp.
- **Pressed** (`inset 0 2px 5px rgba(84, 56, 24, 0.16)`): inputs and inset fields.
- **Thickness** (`0 5px 0 <shadow shade of the sheet>, 0 11px 14px -6px rgba(84, 56, 24, 0.5)`): every sewn button. Pressing moves it down 4px and leaves `0 1px 0`. 4px thick on short handsets.

### Named Rules

**The Thickness Rule.** The only blur-free shadow is a sheet's own thickness, directly beneath it, in that sheet's shadow shade. It is never offset sideways and never used as a block outline.

**The Flat at Rest Rule.** Nothing floats while it waits. A lift means state: pressed, chosen, focused.

## Shapes

Everything is cut with rounded corners: 10px for small pieces, 14px for inputs and small buttons, 16px for code boxes, 18px for primary buttons, 22px for cards, and full pills for chips. No rectangle carries a border. Instead a card is sewn: a 2px dashed thread runs inset 7px, cocoa at 30% on cream paper and cream at 68% on inked paper. A card's stitch follows its corner radius minus the inset.

Paper edges are straight; the only torn edge is the strip a player peels, which ends in a zigzag clip. Pictures are cut-outs with soft drop shadows, never framed or masked into circles by CSS: the figurine discs are part of the artwork's own paper plate, with the Santa hat ornament resting on the top-right of each.

## Components

### Buttons

- **Shape:** rounded rectangle (18px), a sheet of inked paper 56px tall (48px on short handsets), its top-right corner peeling.
- **Primary:** Riso Vermilion with Thread Cream type (1.1875rem, 600), padding 12px 22px 13px. Full width on phones.
- **Variants:** Pine for the calm action and the host's "Next box"; Ribbon Gold with cocoa type for the chosen bid; Fresh Sheet with cocoa type for a secondary full-width action; a muted cream for one that is spent.
- **Hover:** only where a pointer can hover: the sheet lifts 2px and its shadow grows with it.
- **Press:** the sheet goes down by its thickness in 120ms; the shadow shrinks to 1px.
- **Focus:** a 3px Old Gold outline, 3px outside.
- **Disabled:** 55% opacity, desaturated, default cursor.
- **Small sewn button** (14px radius, 44px): Edit, Copy, Watch on TV. **Chip button**: a small cream piece with a pressed edge (Edit, Remove). Every control keeps a band at least 44px tall to hit, text links included.
- **Text link:** a sentence that happens to be a button, underlined 2px with a 4px offset (How to play, Leave the room).

### Chips and pills

- **Chip:** a small cream gift tag, pointed and punched on the left, Cocoa Thinned type at 0.875rem (Room code, Deck name, "Hold on to it").
- **Round pill:** solid Pine with cream type (Box 1 of 8).
- **Timer pill:** cream with a pressed edge, 700 weight 1.375rem, tabular figures; turns Vermilion when time is short.
- **Postmark stamp:** Space Mono 700 in Cobalt, a 2px dashed cobalt border, a faint cobalt wash, tilted −2°. The room's city and the receipt's number.
- **Badges:** small pills on Pressed Cream with Cocoa Thinned type; gold, cobalt and pine variants with the matching type colour. Host, Bot and rarity.
- **Toast:** a cream chip with its thread that rises under the header to say who shook the box.

### Cards

- **Corner Style:** 22px, with the thread sewn 7px inside.
- **Background:** Fresh Sheet.
- **Shadow Strategy:** Card shadow; tags and stamps may Float.
- **Border:** none; the stitch is the edge.
- **Internal Padding:** 16px; nested cards are never used. Inset fields and lists inside a card are separated by a dashed 2px cocoa divider at 30%.

### Inputs

- **Style:** a shape pressed into a bright card: Pressed Cream fill, 14px radius, Pressed shadow and a faint inset ring.
- **Type:** Fredoka 500 at 1.125rem; placeholder Pencil Cocoa.
- **Focus:** no outline; a 3px Old Gold ring pressed into the field.
- **Room code:** four separate cream boxes, 700 weight 1.75–2.25rem, one character each.

### The player pill

A choice in inked paper: a figurine on its plate, a name in cream 600 and a one-word hint beneath. The chosen piece is lifted 3px with a 3px dashed Old Gold outline 4px outside it. The others lie flat with a contact shadow and slightly duller paper; they stay fully legible because they can still be tapped to change the pick.

### The gift box

Four states of the same printed box, one per series colour: the home box whose lid lifts to show the player's figurine; the sealed box with its swing tag; the box with a kraft band to pull off; the open box with the gift standing behind its front wall and a red snatch stamp across it. Nobody draws these in CSS: they are the artwork's own renders, layered.

### The swing tag

A bright card tilted −2°, tied by a thread to the ribbon, with a punched hole top-left through which the table shows. It carries the series name in Pine, the postmark, the weight and rattle as facts, and the clue in italics. On short handsets the facts drop off and the stamp moves under the series name.

### Brand and corners

The raccoon in its Santa hat on a cream plate beside the paper wordmark, top-left, clear of the holly. A cord sags between five hooks along the top edge, with a snowflake, a bell, a gold star and a bell hung from it on threads. No ornament sits in a corner. Icons are one drawn set: a single stroke, round caps, no fill.

### The living-room display

A 1280×720 sheet zoomed to the screen: the brand and the room's facts in a row, the box in one column, the people and what happened in the other. Nothing scrolls and nothing is touched. Everything inside is sized for the sheet, never for the viewport, and its type follows the sheet's own steps (18px to 96px) in one stylesheet, not the phone ramp.

### Motion

Curves: a spring (cubic-bezier(0.34, 1.26, 0.64, 1)) for things that arrive, an ease-out-back for the box's zoom, a plain ease-out for state, an ease-in for the strip leaving. Durations 120ms (state), 260ms (settle), 520ms (arrive). The authored moments belong to the box and the paper: the box drops in, shakes, zooms when it must be torn, the strip flies off, the gift bursts up, the snatch stamp slams down, list rows rise in a stagger. When the winner is announced, the ornaments themselves fall as confetti (the gold star, the snowflake, the bell, the holly) among scraps of the riso papers, tumbling as cut paper does; nothing in that moment is drawn as a flat shape. With reduced motion requested, all of it is switched off.

## Do's and Don'ts

### Do:

- **Do** cut every new surface from the same sheet: a flat fill, a 2px dashed stitch inset, a thickness edge in the sheet's shadow shade, one soft shadow.
- **Do** set type in Thread Cream on inked paper and in the cocoa inks on cream or on the ground; check 4.5:1 for anything below 1.125rem.
- **Do** show every figurine whole, standing on its paper coaster, without an added hat (author's decision, 2026-12-06), and keep the corners empty: the garland owns the top edge.
- **Do** name the action on the control ("Rip it open", "Snatch it!") and say what happened in one warm sentence.
- **Do** keep the footer in normal flow; the host's reveal action is the one sticky piece.
- **Do** ship a new picture through `scripts/install-art.sh`, hashed and recorded in the provenance file, and show it with `ArtImage`.
- **Do** use tabular figures for anything that counts.

### Don't:

- **Don't** put a small label above a heading (a kicker or an eyebrow); the heading carries its own weight.
- **Don't** use pure white, gradients, glass or glow on a surface, and don't outline a rectangle with a border: sew it or leave it flat.
- **Don't** set Space Mono outside the postmark and the receipt.
- **Don't** use emoji or Unicode glyphs in place of a drawn icon.
- **Don't** fade a control that can still be tapped below legible contrast; lay it flat instead.
- **Don't** use a sideways hard block shadow; the only blur-free layer is the paper's own thickness, straight beneath it.
- **Don't** draw a box, a figurine or the mascot in CSS when a render exists.
