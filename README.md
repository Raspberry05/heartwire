# HEARTWIRE

A couch co-op bullet hell for up to four players. You share one heart. The only weapon is the cord between you.

**Play:** https://raspberry05.github.io/heartwire/

The bright diamond in the middle of each cord is the blade. Stand so an enemy sits between you and it gets cut. Pink shots and red tells are the bullet hell — dash through them. The lower the shared heart falls, the harder the cord hits. Green motes heal a little if you walk into them; leave them if you want to stay dangerous.

One keyboard plays both ends at once: WASD moves Lux, arrow keys move Nyx, in different directions at the same time. Right Shift dashes Nyx, U braces Nyx. One controller plays both too: left stick is Lux, right stick is Nyx, RB dashes Nyx and RT braces Nyx. Press Menu on another pad to join Vex or Sol. Hold View to let go. Turn the arrow body off in Settings if you want the Echo instead.

While one person puppets both bodies, the body farther from Lux moves a little faster — normal speed close together, up to 1.3× at full stretch — just enough to keep the two ends from feeling sluggish. When a second controller joins, the right stick stops steering Nyx and everyone walks at normal speed.

The Spindle no longer sits in the middle. It drifts around the arena, dives at players, shifts to new spots with a burst, and layers rings, double-armed spirals, curtains, fans, sweeping beams, and bullet rain. Phase two is a proper bullet hell.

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
