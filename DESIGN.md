# DoneDay Design System — 16-bit Cozy Night RPG

## Visual World & Mode

- **Surface Mode:** Operate (task management, scannable hierarchy, instant task completion).
- **World:** 16-bit Cozy Night RPG (SNES / Stardew Valley night-sky aesthetic). The visual language uses crisp stepped twilight sky bands, pixel-art sky assets, RPG dialogue-frame borders, and a segmented XP progress HUD while keeping standard Ionic navigation and task controls familiar and fast.

## Palette (`src/theme/variables.scss`)

| Role | Token | Value | Usage |
|---|---|---|---|
| Canvas | `--doneday-bg-canvas` | `#0f1329` | App backdrop |
| Sky bands | `--doneday-bg-sky` | `#0b0e21` -> `#131938` -> `#1e2450` -> `#2e2959` | Stepped nocturnal sky behind pages and side menu |
| Surface | `--doneday-bg-surface` | `#1b2242` | HUD cards, section toggles, settings cards, modals |
| Surface elevated | `--doneday-bg-surface-elevated` | `#232c54` | Task cards, filters, form inputs |
| Surface hover | `--doneday-bg-surface-hover` | `#2d3869` | Interactive hover state |
| Ink | `--doneday-ink` | `#fdf7e3` | Warm parchment primary text |
| Muted ink | `--doneday-muted` | `#b6c2e8` | Secondary metadata and descriptions |
| Gold | `--doneday-gold` | `#ffd24c` | Section headings, active borders, RPG cursor, `+XP` pop |
| Emerald | `--doneday-emerald` | `#5ce085` | XP bar fill, checked checkboxes, success status |
| Amber | `--doneday-amber` | `#ffaa4c` | Overdue chips and validation alerts |
| Blue | `--doneday-blue` | `#7ce0ff` | Keyboard focus ring and AI action accents |
| Primary action | `--ion-color-primary` | `#5b4bb8` | Primary pixel-framed action buttons |

## Typography

- **Pixel Display (`--doneday-font-pixel`):** `'Silkscreen', 'Courier New', monospace` — used strictly for HUD chrome: toolbar titles, section titles, counters, `+XP` badge, overdue chip, active menu cursor, and button labels (`tabular-nums` on percentages and counts).
- **Body & Task Copy (`--doneday-font-body`):** `system-ui, -apple-system, 'Segoe UI', sans-serif` — preserves effortless scannability for task titles, dates, reminders, and form fields.

## Elevation & Pixel Frames

- Crisp `4px` corner radius (`--doneday-radius`) with `2px` borders and stepped pixel bevels (`--doneday-pixel-frame` and `--doneday-pixel-frame-gold`) instead of soft drop shadows or glass blur.
- Inline `crispEdges` pixel-art SVG data URIs (`image-rendering: pixelated`) power the starfield, crescent moon, drifting clouds, and bottom mountain/pine horizon silhouette with zero external assets.

## Motion Grammar (`src/global.scss`)

- **Stepped ambient rhythm:** `steps(...)` timing functions (`doneday-pixel-twinkle`, `doneday-pixel-bob`, `doneday-pixel-cloud-right`, `doneday-pixel-cloud-left`) keep sky elements true to 16-bit hardware motion.
- **Signature interaction:** Completing an open task triggers `triggerProgressCelebration()` on `TaskListPage`, flashing the XP HUD frame (`doneday-xp-flash`) and floating a `+XP` pixel badge (`doneday-xp-pop`).
- **Tactile feedback:** Buttons and toggles translate down `2px` on `:active`; active side-menu items display an animated `▶` cursor; collapsible section chevrons rotate `90deg` in `steps(3, end)`.
- **Reduced motion:** `@media (prefers-reduced-motion: reduce)` halts all stepped animations and press shifts while keeping color, border, and completion feedback intact.
