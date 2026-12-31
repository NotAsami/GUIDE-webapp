# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
- **Primary:** one DM and their 3–4 players running a D&D campaign online. Players have the codex open on a laptop (about 1440px wide) during and between sessions; the DM runs the campaign from the Operator Console.
- **Secondary (after release):** other DMs who self-host the app from the public GitHub repository for their own tables, and those DMs' players.

## Product Purpose
An in-world character codex for a fantasy-cyberpunk D&D campaign. Players view and manage their own character (vitals, rolls, equipment, inventory, spells, features, journal, lore); the DM authors content, grants items and levels, and runs session tools. Success: the table spends less time on bookkeeping and more time in the fiction, and every number on screen can be traced to where it came from.

## Positioning
The codex is diegetic: the interface is G.U.I.D.E., a system inside the campaign's world, not a neutral character-sheet tool. Rules are computed by a feature engine that shows exactly what affected each roll (the roll breakdown), and the DM and players share one live source of truth.

## Operating Context
- Used alongside the session (in person or online, optionally with Foundry VTT through the bridge module).
- Players sign in with a magic link; the DM adds each player from the Operator Console after the player signs in once.
- Self-hosting: Supabase project + migrations + `supabase/seed.sql` (SRD content) + a static host.

## Capabilities and Constraints
- Vite + React SPA, Supabase backend, rules engine in Rust compiled to WebAssembly.
- Desktop-first, with a separate layout for phones (700px wide and below).
- SRD 5.2 content (CC-BY-4.0) and game-icons.net icons (CC-BY-3.0) require attribution (docs/CREDITS.md).
- Shards are a campaign-specific mechanic; other tables may not use them.

## Brand Commitments
- Name: **G.U.I.D.E. Codex**.
- Voice of G.U.I.D.E. (system text, onboarding, tour): **clinical system register** — terse, neutral, informative, no personality claims.
- No invented lore. Never name the campaign's antagonist anywhere in the app, docs or repo; effects are attributed to G.U.I.D.E.
- Ink vs mono: world content reads as ink (serif/display); anything G.U.I.D.E. says reads as system (monospace).

## Evidence on Hand
- The app itself (screens, live data) for screenshots and recordings.
- No testimonials, user counts or press exist; do not fabricate them.

## Product Principles
1. One source of truth per value; render from data, never hardcode.
2. The interface stays inside the fiction.
3. Every number is traceable to its source.
4. Players own the decisions that are theirs; the DM grants, the player chooses.

## Accessibility & Inclusion
Keyboard reachable, `prefers-reduced-motion` honoured everywhere, desktop-first with a phone layout. No further requirement established.
