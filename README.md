# HEARTWIRE

A couch co-op bullet hell for up to four players. You share one heart. The only weapon is the cord between you.

**Play:** https://raspberry05.github.io/heartwire/

The bright diamond in the middle of each cord is the blade. Stand so an enemy sits between you and it gets cut. Pink shots and red tells are the bullet hell — dash through them. The lower the shared heart falls, the harder the cord hits. Green motes heal a little if you walk into them; leave them if you want to stay dangerous.

One keyboard plays both ends at once: WASD moves Lux, arrow keys move Nyx, in different directions at the same time. Right Shift dashes Nyx, U braces Nyx. One controller plays both too: left stick is Lux, right stick is Nyx, RB dashes Nyx and RT braces Nyx. Press Menu on another pad to join Vex or Sol. Hold View to let go. Turn the arrow body off in Settings if you want the Echo instead.

While one person puppets both bodies, the body farther from Lux moves a little faster — normal speed close together, up to ×2 at full stretch by default — adjustable from ×1 to ×4 in Settings → Display → Far-body speed to keep the two ends from feeling sluggish. When a second person joins on a pad, everyone walks at normal speed. A pad given its own body ("Own body" in Settings) stops steering Nyx, and the first pad still steers both ends when a second pad joins Vex or Sol while Nyx is the arrow buddy.

### Controller not steering both bodies?

Open **Settings → Controllers**. The live check shows every pad the browser reports — its mapping, axis count, the exact left and right stick numbers, held buttons, and which body each stick is driving.

- **Right stick numbers move, but Nyx stays still:** that pad is on **Own body (Vex/Sol)**. Press **Play as Lux** — one pad on Lux drives both Lux and Nyx.
- **Right stick numbers stay at 0:** the browser is not exposing a right stick for that pad (non-standard mapping or fewer than four axes).
- **No pad listed:** press any button on it; browsers only reveal a pad after an input. A hard reload (Cmd/Ctrl+Shift+R) also clears an old cached build.

The Spindle no longer sits in the middle. It drifts around the arena, dives at players, shifts to new spots with a burst, and cycles rings, double-armed spirals, side curtains, fans, sweeping beams, and an even petal bloom. Volleys are built rather than random so they can be read and mirrored: rings open where each body stands, curtains cut a window at each body's height, fans aim at where you are, and spirals and bursts are symmetric either side of the Spindle. Every pattern is followed by a quiet beat with only slow aimed pairs, so there is always a window to reposition. With three or four bodies on pads the counts and pacing tighten.

The Spindle's bar is 3960 health, and grows 35% for each extra body beyond two (four bodies: 6732). Difficulty ramps continuously with the bar rather than stepping: bullet counts, speeds, spiral arms and boss drift rise smoothly from a gentle warm-up at full health to the densest volleys at the end, and the pause between patterns shortens.

Six named acts open as the bar falls, each with a banner, a short screen-clearing breath and a new pattern: **WEAVE** (fresh; ring, fan, shift, single-arm spiral), **SNARE** at 16% damage (cross beams), **TANGLE** at 34% (bloom, twin spirals), **UNRAVEL** at 50% (dives, double rings), **SEVER** at 64% (side curtains), **UNSPOOL** at 82% (diagonal 2-arm beams, double curtains, three-arm spirals, heavy patterns weighted up).

Green motes are the only pickup: walk into one and the shared heart heals 12 — there is no eat, power or interact button. Every cut knot drops one, and the Spindle sheds one at each 8% of health lost (ten-second life). Leaving them keeps the heart low, which keeps the cord's damage multiplier high. Only movement, attack/brace and dash are bound in Settings.

## Controls

| Input | Action |
| --- | --- |
| WASD / left stick | Move Lux |
| Arrow keys / right stick | Move Nyx (single-player buddy) |
| Space, Shift, or B / RB | Dash (briefly untouchable; RB dashes Nyx) |
| J, mouse, X, or RT | Brace — slower, wider cord (RT braces Nyx) |
| Esc / Menu | Settings |
| H | How to play |

Settings covers graphics, resolution, FPS cap, fullscreen, screen shake, volumes, rumble, and every keyboard or controller binding. Xbox labels; any standard pad works.

Online play needs a relay this page does not have, so this build is local co-op on one screen.

## Run locally

```bash
cd Projects/heartwire
npm install
npm run dev
```

The movement, controller join, and settings stack is adapted from [TIDELIGHT](https://github.com/Raspberry05/tidelight).
