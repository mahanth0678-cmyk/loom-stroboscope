"use strict";

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const hud = document.getElementById("hud");

const WORLD = { width: 1280, height: 720 };
const keys = new Set();
const touchKeys = new Set();

const state = {
  mode: "menu",
  levelIndex: 0,
  score: 0,
  energy: 100,
  failures: 0,
  combo: 0,
  perfects: 0,
  hazardHits: 0,
  elapsed: 0,
  flash: 0,
  freeze: 0,
  shake: 0,
  leftSupply: 0,
  rightSupply: 0,
  syncProgress: 0,
  pausedFrom: "playing",
  muted: false
};

const stations = [];
const gears = [];
const hazards = [];
const blocks = [];
const supplies = [];

const levelConfigs = [
  { name:"The First Shuttle", nodes:2, gearSpeed:0.8, gap:0.22, target:10, hazards:0, blocked:0, threadsMoving:false, chuteSurge:false },
  { name:"Shuttle Rush", nodes:3, gearSpeed:1.15, gap:0.18, target:14, hazards:2, blocked:0, threadsMoving:false, chuteSurge:false },
  { name:"Crossed Warps", nodes:3, gearSpeed:1.35, gap:0.16, target:16, hazards:3, blocked:1, threadsMoving:true, chuteSurge:false },
  { name:"Chute Crisis", nodes:4, gearSpeed:1.55, gap:0.13, target:20, hazards:3, blocked:1, threadsMoving:true, chuteSurge:true },
  { name:"Emergency Loom Control", nodes:5, gearSpeed:1.8, gap:0.11, target:24, hazards:5, blocked:2, threadsMoving:true, chuteSurge:true }
];

const player = { x:640, y:600, r:18, speed:220, facing:1 };

function resize() {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(rect.width * dpr);
  canvas.height = Math.round(rect.height * dpr);
  ctx.setTransform(canvas.width / WORLD.width, 0, 0, canvas.height / WORLD.height, 0, 0);
}

window.addEventListener("resize", resize);
window.addEventListener("keydown", event => {
  if (["ArrowUp","ArrowDown","ArrowLeft","ArrowRight","KeyW","KeyA","KeyS","KeyD","KeyE","Escape","KeyM","Enter","Space"].includes(event.code)) event.preventDefault();
  keys.add(event.code);
  if (event.code === "KeyE") interact();
  if (event.code === "Escape") togglePause();
  if (event.code === "KeyM") toggleMute();
  if (event.code === "Enter" || event.code === "Space") handlePrimaryAction();
});
window.addEventListener("keyup", event => keys.delete(event.code));

document.querySelectorAll(".dpad button").forEach(button => {
  const code = button.dataset.key;
  const press = event => { event.preventDefault(); touchKeys.add(code); };
  const release = event => { event.preventDefault(); touchKeys.delete(code); };
  button.addEventListener("pointerdown", press);
  button.addEventListener("pointerup", release);
  button.addEventListener("pointercancel", release);
});
document.getElementById("touchInteract").addEventListener("pointerdown", event => { event.preventDefault(); interact(); });
document.getElementById("muteButton").addEventListener("click", toggleMute);
canvas.addEventListener("click", handlePrimaryAction);

let lastTime = performance.now();
function loop(now) {
  const dt = Math.min((now - lastTime) / 1000, 0.033);
  lastTime = now;
  update(dt);
  render();
  requestAnimationFrame(loop);
}

function update(dt) {
  state.elapsed += dt;
  state.flash = Math.max(0, state.flash - dt);
  state.freeze = Math.max(0, state.freeze - dt);
  state.shake = Math.max(0, state.shake - dt);
  if (state.mode !== "playing") return;
  movePlayer(dt);
}

function movePlayer(dt) {
  if (state.freeze > 0) return;
  let dx = 0, dy = 0;
  const held = code => keys.has(code) || touchKeys.has(code);
  if (held("ArrowLeft") || held("KeyA")) dx--;
  if (held("ArrowRight") || held("KeyD")) dx++;
  if (held("ArrowUp") || held("KeyW")) dy--;
  if (held("ArrowDown") || held("KeyS")) dy++;
  if (dx || dy) {
    const length = Math.hypot(dx, dy);
    player.x += dx / length * player.speed * dt;
    player.y += dy / length * player.speed * dt;
    player.x = Math.max(28, Math.min(WORLD.width - 28, player.x));
    player.y = Math.max(250, Math.min(WORLD.height - 38, player.y));
  }
}

function togglePause() {
  if (state.mode === "playing") {
    state.pausedFrom = "playing";
    state.mode = "paused";
  } else if (state.mode === "paused") {
    state.mode = state.pausedFrom;
  }
}

function toggleMute() {
  state.muted = !state.muted;
  document.getElementById("muteButton").textContent = state.muted ? "SOUND" : "MUTE";
}

function interact() {}

function handlePrimaryAction() {
  if (state.mode === "menu") startLevel(0);
  else if (state.mode === "win") nextLevel();
  else if (state.mode === "lose") restartLevel();
  else if (state.mode === "gamecomplete") startLevel(0);
}

function startLevel(index) {
  state.levelIndex = index;
  state.mode = "playing";
  state.score = index === 0 ? 0 : state.score;
  state.energy = 100;
  state.failures = 0;
  state.combo = 0;
  state.perfects = 0;
  state.hazardHits = 0;
  state.syncProgress = 0;
  state.leftSupply = 0;
  state.rightSupply = 0;
  state.elapsed = 0;
  player.x = 640;
  player.y = 600;
  setupLevel(levelConfigs[state.levelIndex]);
}

function nextLevel() {
  if (state.levelIndex >= levelConfigs.length - 1) state.mode = "gamecomplete";
  else startLevel(state.levelIndex + 1);
}

function restartLevel() {
  startLevel(state.levelIndex);
}

function setupLevel(config) {
  stations.length = 0;
  gears.length = 0;
  hazards.length = 0;
  blocks.length = 0;
  supplies.length = 0;
  createStations(config);
  createGears(config);
  createHazards(config);
  createSupplies();
}

function render() {
  ctx.save();
  if (state.shake > 0) ctx.translate((Math.random()-0.5)*8, (Math.random()-0.5)*8);
  ctx.clearRect(-20,-20,WORLD.width+40,WORLD.height+40);
  drawLoft();
  if (state.mode === "menu") drawMenu();
  else if (state.mode === "paused") drawOverlay("PAUSED", "Press Escape to resume");
  else if (state.mode === "win") drawOverlay("LEVEL COMPLETE", "Press Enter or click to continue");
  else if (state.mode === "lose") drawOverlay("LOOM OFFLINE", "Press Enter or click to retry");
  else if (state.mode === "gamecomplete") drawOverlay("ALL LOOMS RESTored", "The mill is safe. Press Enter to play again");
  ctx.restore();
  updateHud();
}

function updateHud() {
  const cards = [
    ["LEVEL", `${state.levelIndex + 1}/5`],
    ["ENERGY", `${Math.max(0, Math.round(state.energy))}%`],
    ["SYNC", `${Math.round(state.syncProgress)}%`],
    ["FAILURES", state.failures],
    ["COMBO", `x${state.combo}`],
    ["LEFT", `${state.leftSupply}`],
    ["RIGHT", `${state.rightSupply}`],
    ["PERFECT", state.perfects],
    ["HAZARDS", state.hazardHits],
    ["SCORE", state.score]
  ];
  hud.innerHTML = cards.map(([label,value]) => `<div class="hud-card">${label}<br><strong>${value}</strong></div>`).join("");
}

function drawLoft() {
  ctx.fillStyle = "#7c4d2d";
  ctx.fillRect(0, 0, WORLD.width, WORLD.height);
  ctx.fillStyle = "#4e3020";
  ctx.fillRect(0, 220, WORLD.width, 500);
  ctx.fillStyle = "#b18a4d";
  ctx.fillRect(0, 650, WORLD.width, 70);
}

function drawMenu() {
  ctx.fillStyle = "rgba(20,12,8,.72)";
  ctx.fillRect(0, 0, WORLD.width, WORLD.height);
  ctx.textAlign = "center";
  ctx.fillStyle = "#e8c98a";
  ctx.font = "700 74px Georgia";
  ctx.fillText("LOOM STROBOSCOPE", WORLD.width/2, 270);
  ctx.fillStyle = "#dca62f";
  ctx.font = "28px Trebuchet MS";
  ctx.fillText("ENTER the weaving loft", WORLD.width/2, 340);
  ctx.fillStyle = "#baa66f";
  ctx.font = "18px Trebuchet MS";
  ctx.fillText("WASD / ARROWS to move  •  E or click a disc to synchronize", WORLD.width/2, 390);
}

function drawOverlay(title, subtitle) {
  ctx.fillStyle = "rgba(20,12,8,.82)";
  ctx.fillRect(0, 0, WORLD.width, WORLD.height);
  ctx.textAlign = "center";
  ctx.fillStyle = "#e8c98a";
  ctx.font = "700 64px Georgia";
  ctx.fillText(title, WORLD.width/2, 300);
  ctx.fillStyle = "#dca62f";
  ctx.font = "24px Trebuchet MS";
  ctx.fillText(subtitle, WORLD.width/2, 355);
}

resize();
requestAnimationFrame(loop);
