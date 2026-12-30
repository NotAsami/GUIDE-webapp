---
name: G.U.I.D.E. Codex
description: An in-world character codex, seen through a field terminal.
colors:
  ground: "#1d1d1d"
  ground-deep: "#161616"
  void: "#0e0e0e"
  signal-cyan: "#00a6d6"
  signal-cyan-dim: "#0d6e8c"
  signal-cyan-hot: "#4dd6ff"
  brass-beige: "#d4bf7d"
  brass-beige-mid: "#a08f5a"
  brass-beige-dim: "#8a7a4a"
  text: "#dedede"
  muted: "#aaaaaa"
  operator-amber: "#e2b021"
  operator-amber-hot: "#ffce4d"
  operator-amber-deep: "#2a2110"
  danger: "#b93a3a"
  danger-hot: "#ff5454"
  good: "#4fae6b"
  gold: "#f0cf6a"
  gold-rare: "#f2994a"
  violet: "#a07ad6"
  teal: "#3fc7b4"
typography:
  display:
    fontFamily: "Cinzel, serif"
    fontSize: "22px"
    fontWeight: 600
    letterSpacing: "0.4em"
  prose:
    fontFamily: "EB Garamond, serif"
    fontSize: "17px"
    lineHeight: 1.55
  label:
    fontFamily: "JetBrains Mono, ui-monospace, monospace"
    fontSize: "10.5px"
    letterSpacing: "0.12em"
  kicker:
    fontFamily: "JetBrains Mono, ui-monospace, monospace"
    fontSize: "11px"
    letterSpacing: "0.2em"
  micro:
    fontFamily: "JetBrains Mono, ui-monospace, monospace"
    fontSize: "8px"
rounded:
  none: "0px"
spacing:
  bar-top: "62px"
  bar-bottom: "50px"
  nav: "72px"
components:
  button-cyan:
    backgroundColor: "{colors.ground-deep}"
    textColor: "{colors.signal-cyan-hot}"
    rounded: "{rounded.none}"
    height: "36px"
  button-ghost:
    backgroundColor: "{colors.ground-deep}"
    textColor: "{colors.brass-beige}"
    rounded: "{rounded.none}"
    height: "36px"
  button-operator:
    backgroundColor: "{colors.operator-amber-deep}"
    textColor: "{colors.operator-amber-hot}"
    rounded: "{rounded.none}"
    height: "36px"
---

# Design System: G.U.I.D.E. Codex

## Overview

**Creative North Star: "The Field Terminal"**

The codex is a rugged in-world terminal a traveller carries: dark leather behind the glass, scanlines over everything, chamfered metal panels, cyan readouts. The mood is atmospheric and cinematic. Texture, vignette, scanlines and light set the scene first, and the data sits inside that atmosphere rather than on a neutral page.

Two voices share every screen. **Ink** (Cinzel titles, EB Garamond prose, warm brass beige) is the world: names, places, descriptions. **Mono** (JetBrains Mono, cyan, upright) is the system: anything G.U.I.D.E. says about the world. Player screens are cyan-led; the DM's Operator Console is amber-led.

**Key Characteristics:**
- Dark, textured ground under a radial gradient, with scanlines and a vignette on every screen.
- Chamfered 45° corners, never rounded corners.
- Hairline frames in brass beige; glow only where the system speaks.
- Amber is reserved: the operator's accent, and on player screens only the reveal's colour.

## Colors

A near-black textured ground with two accents: cyan for the system and brass beige for the world.

### Primary
- **Signal Cyan** (#00a6d6): the system's voice on player screens: labels, system tags, active states, primary buttons. **Signal Cyan Hot** (#4dd6ff) is its emphasis and button text.

### Secondary
- **Brass Beige** (#d4bf7d): the world's ink: names, numbers, titles, frames. Use **Brass Beige Mid** (#a08f5a) for small text that must be read; **Brass Beige Dim** (#8a7a4a) fails contrast as text and is for frames only.

### Tertiary
- **Operator Amber** (#e2b021): the DM layer's accent. On player screens it appears only where the story calls for it (the shard, the creep effect).

### Neutral
- **Ground** (#1d1d1d), **Ground Deep** (#161616), **Void** (#0e0e0e): backgrounds, from panel to edge of vignette.
- **Text** (#dedede) for body copy, **Muted** (#aaaaaa) for secondary copy.

### Named Rules
**The Amber Reserve Rule.** No player-side stylesheet or component names amber unless it is on the guarded allow-list (`src/lib/amberReserve.test.ts`).

## Typography

**Display Font:** Cinzel (serif)
**Body Font:** EB Garamond (serif)
**Label/Mono Font:** JetBrains Mono (ui-monospace)

**Character:** carved-stone capitals and book prose for the world, a precise terminal mono for the system.

### Hierarchy
- **Display** (Cinzel 600, 18–22px, tracked 0.4em): character names, stat numbers, section titles.
- **Prose** (EB Garamond, ~17px, 1.55): descriptions, lore, journal text.
- **Kicker** (JetBrains Mono, 11px, 0.2em, uppercase): section titles in the system voice.
- **Label** (JetBrains Mono, 10.5px, 0.12em, uppercase): every label, chip, button and caption. The legibility floor.
- **Micro** (JetBrains Mono, 8px): aria-hidden telemetry only.

### Named Rules
**The Ink vs Mono Rule.** World content reads as ink; anything G.U.I.D.E. says reads as mono, cyan, upright. Italic belongs to `.prose-voice` alone.

## Layout

Desktop-first at about 1440px. Every player screen shares a 62px top bar, a 72px docked nav and a 50px bottom bar. Screen heights have a 480px floor: below it the page scrolls rather than squeezing content. Each screen names which region absorbs spare space.

## Elevation & Depth

Depth comes from light and layering, not drop shadows: a radial ground gradient, a leather texture, scanlines (z 90) and a vignette (z 91) over everything. Panels are darker translucent fills with hairline frames. Glow (a cyan or beige `box-shadow` halo) marks something the system is speaking through: the bar's bottom rule, an active state, a focused input.

## Shapes

Corners are chamfered at 45° with `clip-path`, never rounded. Because `clip-path` cuts a border off at the diagonal, a framed chamfer paints its edge either with the gradient recipe (`--cut`, `--bc`, two 0.7071 gradients) or as two layers: a fill that is the edge, and an interior 1.5px inside it. Hexagons always use the two layers. See `docs/Chamfered_clip-path_corners_fix.md`; `src/lib/chamferBorders.test.ts` enforces it.

## Components

### Buttons
- **Shape:** chamfered, 7px outer cut, 6px inner, two layers (`.bf` edge, `.bi` interior inset 1.5px).
- **Variants:** cyan (system action), ghost (beige edge, quiet), good, danger, amber (operator only).
- **States:** hover adds an inset glow and turns the text white; disabled drops to a dim edge and muted text.

### Cards / Panels
- Chamfered, translucent dark fill, beige hairline frame at 1.5px (1px rounds away at fractional zoom).

### Inputs
- Dark translucent fill, beige 32% edge, chamfered 5px; focus moves the edge to the accent.

## Do's and Don'ts

### Do:
- **Do** chamfer every framed shape at 45° and paint its diagonal edge.
- **Do** keep hairline frames at 1.5px.
- **Do** honour `prefers-reduced-motion` in every animation.

### Don't:
- **Don't** use rounded corners.
- **Don't** put amber on a player screen outside the allow-list.
- **Don't** set the system voice in serif, or world names in mono.
- **Don't** draw a chamfered edge with `border` or an inset `box-shadow` alone.
