# Loom Stroboscope

A canvas-based loom-safety game where the player synchronizes rotating gears, balances two output chutes, and avoids warp-thread hazards across five increasingly difficult levels.

## Play

Open `index.html` in a modern browser, or serve the folder with any static HTTP server.

```powershell
python -m http.server 8080
```

Then visit `http://localhost:8080`.

## Controls

- **Move:** WASD or arrow keys
- **Interact:** E, or click/tap a shutter disc
- **Pause:** Escape
- **Mute:** M button or MUTE/SOUND button
- **Touch:** On-screen directional pad and E button

## Objective

Visit each control station and press/interact when the gear marker aligns with the visible safe gap. Avoid warp threads, reroute around blocked paths, and keep the left and right chute loads balanced.

## Levels

1. The First Shuttle
2. Shuttle Rush
3. Crossed Warps
4. Chute Crisis
5. Emergency Loom Control

## Technical notes

The project is dependency-free: `index.html`, `style.css`, and `game.js`. It uses HTML Canvas, the Web Audio API, keyboard/mouse input, and pointer-based touch controls.
