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

const audio = {
  context:null,
  tone(frequency,duration=0.08,type="sine",volume=0.03) {
    if(state.muted) return;
    const AudioContext=window.AudioContext||window.webkitAudioContext;
    if(!AudioContext) return;
    this.context ||= new AudioContext();
    const oscillator=this.context.createOscillator();
    const gain=this.context.createGain();
    oscillator.type=type;
    oscillator.frequency.value=frequency;
    gain.gain.setValueAtTime(volume,this.context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001,this.context.currentTime+duration);
    oscillator.connect(gain);
    gain.connect(this.context.destination);
    oscillator.start();
    oscillator.stop(this.context.currentTime+duration);
  },
  flash(){this.tone(880,.07,"square",.025)},
  sync(){this.tone(660,.12,"triangle",.05);setTimeout(()=>this.tone(990,.16,"triangle",.04),80)},
  fail(){this.tone(120,.28,"sawtooth",.055)},
  warning(){this.tone(220,.18,"square",.04)},
  complete(){[440,554,660].forEach((f,i)=>setTimeout(()=>this.tone(f,.22,"triangle",.05),i*130))}
};

const stations = [];
const gears = [];
const hazards = [];
const blocks = [];
const supplies = [];
const particles = [];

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
canvas.addEventListener("click", event => {
  if (state.mode === "menu" || state.mode === "win" || state.mode === "lose" || state.mode === "gamecomplete") {
    const rect=canvas.getBoundingClientRect();
    const y=(event.clientY-rect.top)*WORLD.height/rect.height;
    const x=(event.clientX-rect.left)*WORLD.width/rect.width;
    if((state.mode==="win"||state.mode==="lose") && x<640 && y>430 && y<490) {
      state.mode="menu";
      return;
    }
    if((state.mode==="win"||state.mode==="lose") && x>=640 && y>430 && y<490) {
      state.mode==="win"?nextLevel():restartLevel();
      return;
    }
    handlePrimaryAction();
    return;
  }
  if (state.mode !== "playing") return;
  const rect = canvas.getBoundingClientRect();
  const x = (event.clientX - rect.left) * WORLD.width / rect.width;
  const y = (event.clientY - rect.top) * WORLD.height / rect.height;
  for (const station of stations) {
    if (Math.hypot(x-station.x, y-station.y) < 55) {
      station.active = !station.active;
      state.flash = 0.12;
    }
  }
});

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
  updateParticles(dt);
  if (state.mode !== "playing") return;
  movePlayer(dt);
  for (const gear of gears) gear.angle += gear.speed * dt;
  for (const station of stations) {
    if (station.shutter) station.shutter = Math.max(0, station.shutter-dt);
  }
  updateHazards(dt);
  updateBlockedPaths(dt);
  for (const supply of supplies) {
    supply.x += supply.speed*dt;
    if (supply.x > WORLD.width+40) {
      supply.x=-40;
      if (supply.side==="left") state.leftSupply++;
      else state.rightSupply++;
    }
  }
  checkChuteBalance();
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

function interact() {
  if (state.mode !== "playing") return;
  const station = nearestStation();
  if (station) {
    station.active = !station.active;
    triggerStrobe(station);
  }
  state.flash = 0.12;
}

function triggerStrobe(station) {
  station.shutter = 1;
  audio.flash();
  const gear = gears[stations.indexOf(station)];
  if (!gear || station.synced) return;
  const normalized = Math.abs(Math.sin(gear.angle));
  const gap = levelConfigs[state.levelIndex].gap;
  if (normalized <= gap) {
    station.synced=true;
    state.perfects++;
    state.combo++;
    state.score += 500 + state.combo*125;
    state.syncProgress = stations.filter(s=>s.synced).length / stations.length * 100;
    state.freeze=0.45;
    state.flash=0.28;
    audio.sync();
    burst(station.x,station.y-58);
  } else {
    state.failures++;
    state.combo=0;
    state.energy-=12;
    state.score=Math.max(0,state.score-150);
    state.shake=0.35;
    audio.fail();
  }
  if (state.syncProgress >= 100) completeLevel();
  if (state.energy <= 0 || state.failures >= 3) state.mode="lose";
}

function nearestStation() {
  let nearest = null;
  let distance = 78;
  for (const station of stations) {
    const d = Math.hypot(player.x - station.x, player.y - station.y);
    if (d < distance) { nearest = station; distance = d; }
  }
  return nearest;
}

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

function updateParticles(dt) {
  for(const particle of particles) {
    particle.life-=dt;
    particle.x+=particle.vx*dt;
    particle.y+=particle.vy*dt;
  }
  while(particles.length && particles[0].life<=0) particles.shift();
}

function drawParticles() {
  for(const particle of particles) {
    ctx.globalAlpha=Math.max(0,particle.life/0.7);
    ctx.fillStyle=particle.color;
    ctx.fillRect(particle.x,particle.y,5,5);
  }
  ctx.globalAlpha=1;
}

function completeLevel() {
  const perfectBonus=state.perfects*250;
  const comboBonus=state.combo*125;
  const hazardBonus=state.hazardHits===0?1000:0;
  const balance=Math.max(0,100-Math.abs(state.leftSupply-state.rightSupply)*6);
  const balanceBonus=Math.round(balance*10);
  state.score += Math.round(state.energy*10)+perfectBonus+comboBonus+hazardBonus+balanceBonus;
  state.mode = "win";
  audio.complete();
}

function burst(x,y) {
  for(let i=0;i<18;i++) {
    const angle=i*Math.PI*2/18;
    particles.push({x,y,vx:Math.cos(angle)*(80+Math.random()*100),vy:Math.sin(angle)*(80+Math.random()*100),life:.7,color:i%2?"#ffd76a":"#fff1ad"});
  }
}

function updateBlockedPaths(dt) {
  for(const block of blocks) {
    block.timer -= dt;
    if(block.timer<-6) block.timer=12;
  }
  for(const block of blocks) {
    if(block.timer>0 && player.x>block.x && player.x<block.x+block.w && player.y>block.y-20 && player.y<block.y+25) {
      player.y += player.y<block.y ? -70*dt : 70*dt;
    }
  }
}

function updateHazards(dt) {
  for(const hazard of hazards) {
    hazard.phase += dt;
    if(hazard.moving) {
      hazard.x += Math.sin(hazard.phase*1.7)*dt*45;
      hazard.x=Math.max(180,Math.min(1100,hazard.x));
    }
    if(Math.abs(player.x-hazard.x)<28 && Math.abs(player.y-hazard.y)<42) {
      state.energy=Math.max(0,state.energy-dt*8);
      state.hazardHits++;
      state.shake=.12;
    }
  }
  if(state.energy<=0) state.mode="lose";
}

function checkChuteBalance() {
  const target=levelConfigs[state.levelIndex].target;
  const imbalance=Math.abs(state.leftSupply-state.rightSupply);
  if (imbalance >= target*.45) {
    state.energy=Math.max(0,state.energy-0.015);
  }
  if (state.leftSupply>target*1.25 || state.rightSupply>target*1.25) {
    state.energy=Math.max(0,state.energy-0.08);
  }
  if (state.energy<=0) state.mode="lose";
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
  createBlockedPaths(config);
  createSupplies();
  supplies.forEach((supply, index) => {
    supply.speed *= config.chuteSurge ? 1.35 : 1;
  });
}

function createStations(config) {
  for (let i=0; i<config.nodes; i++) {
    stations.push({
      x: 300 + i * (680 / Math.max(1, config.nodes-1)),
      y: i % 2 ? 560 : 480,
      active:false,
      synced:false
    });
  }
}

function createGears(config) {
  gears.length = 0;
  for (let i=0; i<config.nodes; i++) {
    gears.push({
      x: stations[i].x,
      y: stations[i].y - 92,
      r: 42,
      angle: i * 0.7,
      speed: config.gearSpeed * (i%2 ? -1 : 1)
    });
  }
}

function createHazards(config) {
  for (let i=0; i<config.hazards; i++) {
    hazards.push({
      x: 220 + i*210,
      y: 560,
      phase:i*1.3,
      moving:config.threadsMoving,
      length:90
    });
  }
}

function createBlockedPaths(config) {
  for(let i=0;i<config.blocked;i++) {
    blocks.push({x:500+i*180,y:430,w:110,h:16,timer:8+i*2});
  }
}

function createSupplies() {
  for (let i=0; i<12; i++) {
    supplies.push({
      x: 170 + i*90,
      y:i%2 ? 610 : 590,
      speed:35 + i%3*12,
      side:i%2 ? "right" : "left"
    });
  }
}

function render() {
  ctx.save();
  if (state.shake > 0) ctx.translate((Math.random()-0.5)*8, (Math.random()-0.5)*8);
  ctx.clearRect(-20,-20,WORLD.width+40,WORLD.height+40);
  drawLoft();
  drawConveyors();
  drawSupplies();
  drawHazards();
  drawBlockedPaths();
  drawChuteMeters();
  drawLevelTutorial();
  drawGears();
  drawStations();
  drawParticles();
  drawSafetyMeters();
  if (state.mode !== "menu") drawPlayer();
  if (state.mode === "menu") drawMenu();
  else if (state.mode === "paused") drawOverlay("PAUSED", "Press Escape to resume");
  else if (state.mode === "win") drawResults(true);
  else if (state.mode === "lose") drawResults(false);
  else if (state.mode === "gamecomplete") drawOverlay("ALL LOOMS RESTORED", "The mill is safe. Press Enter to play again");
  if (state.flash > 0) {
    ctx.fillStyle=`rgba(255,244,190,${state.flash*3})`;
    ctx.fillRect(0,0,WORLD.width,WORLD.height);
  }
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
  const gradient = ctx.createLinearGradient(0, 0, 0, WORLD.height);
  gradient.addColorStop(0, "#6f452c");
  gradient.addColorStop(0.35, "#9a7045");
  gradient.addColorStop(1, "#3b281e");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, WORLD.width, WORLD.height);

  ctx.fillStyle = "#4b3325";
  for (let x=0; x<WORLD.width; x+=160) {
    ctx.fillRect(x, 0, 18, 220);
  }
  ctx.fillRect(0, 200, WORLD.width, 22);
  ctx.fillRect(0, 226, WORLD.width, 10);

  ctx.fillStyle = "#24160f";
  ctx.fillRect(0, 236, WORLD.width, 8);
  ctx.fillRect(0, 416, WORLD.width, 12);

  ctx.fillStyle = "#2e594d";
  ctx.fillRect(70, 248, 120, 148);
  ctx.fillStyle = "#a84731";
  ctx.fillRect(90, 248, 28, 148);
  ctx.fillStyle = "#d0a63f";
  ctx.fillRect(118, 248, 22, 148);
  ctx.fillStyle = "#3f6f72";
  ctx.fillRect(140, 248, 30, 148);

  ctx.fillStyle = "#442c1d";
  ctx.fillRect(70, 248, 120, 12);
  ctx.fillRect(70, 384, 120, 12);

  ctx.fillStyle = "#c3a46a";
  ctx.fillRect(0, 428, WORLD.width, 222);
  ctx.fillStyle = "#3a281d";
  for (let x=-80; x<WORLD.width+80; x+=110) {
    ctx.beginPath();
    ctx.moveTo(x,428);
    ctx.lineTo(x+55,650);
    ctx.lineTo(x+65,650);
    ctx.lineTo(x+10,428);
    ctx.fill();
  }

  ctx.fillStyle = "#24160f";
  ctx.fillRect(0, 650, WORLD.width, 70);
  ctx.fillStyle = "#9b7445";
  for (let x=0; x<WORLD.width; x+=64) ctx.fillRect(x,650+(x%128===0?8:28),64,8);

  drawChute(38, 520, "LEFT");
  drawChute(WORLD.width-188, 520, "RIGHT");
}

function drawChute(x, y, label) {
  ctx.fillStyle = "#1f1712";
  ctx.fillRect(x, y, 150, 130);
  ctx.fillStyle = "#7c4b28";
  ctx.fillRect(x+10, y+10, 130, 110);
  ctx.fillStyle = "#bc8a4d";
  ctx.beginPath();
  ctx.moveTo(x+18,y+20);
  ctx.lineTo(x+132,y+20);
  ctx.lineTo(x+110,y+100);
  ctx.lineTo(x+40,y+100);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#24150f";
  ctx.textAlign = "center";
  ctx.font = "700 16px Trebuchet MS";
  ctx.fillText(label, x+75, y+62);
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

function drawResults(success) {
  ctx.fillStyle="rgba(20,12,8,.88)";
  ctx.fillRect(0,0,WORLD.width,WORLD.height);
  ctx.textAlign="center";
  ctx.fillStyle=success?"#55ad73":"#c34d35";
  ctx.font="700 58px Georgia";
  ctx.fillText(success?"LEVEL COMPLETE":"LOOM OFFLINE",640,250);
  ctx.fillStyle="#e8c98a";
  ctx.font="22px Trebuchet MS";
  ctx.fillText(`Score ${state.score}`,640,300);
  ctx.fillText(`Synced nodes: ${stations.filter(s=>s.synced).length}/${stations.length}`,640,335);
  ctx.fillText(`Perfect timings: ${state.perfects}  •  Failures: ${state.failures}`,640,370);
  ctx.fillText(`Completed: ${success?"Safety sync":"Objective incomplete"}  •  Failed: ${success?(state.failures?`${state.failures} failures`:"None"):"Safety requirements"}`,640,405);
  drawResultButton(390,430,220,60,"MAIN MENU");
  drawResultButton(670,430,220,60,success?"NEXT LEVEL":"RESTART");
}

function drawResultButton(x,y,w,h,label) {
  ctx.fillStyle="#573923";
  ctx.fillRect(x,y,w,h);
  ctx.strokeStyle="#dca62f";
  ctx.lineWidth=2;
  ctx.strokeRect(x,y,w,h);
  ctx.fillStyle="#f1ddb0";
  ctx.font="700 18px Trebuchet MS";
  ctx.textAlign="center";
  ctx.fillText(label,x+w/2,y+38);
}

function drawBlockedPaths() {
  for(const block of blocks) {
    if(block.timer<=0) continue;
    ctx.fillStyle="#7b2c20";
    ctx.fillRect(block.x,block.y,block.w,block.h);
    ctx.fillStyle="#d9c17b";
    ctx.font="700 11px Trebuchet MS";
    ctx.textAlign="center";
    ctx.fillText("REROUTE",block.x+block.w/2,block.y+12);
  }
}

function drawHazards() {
  for(const hazard of hazards) {
    ctx.save();
    ctx.translate(hazard.x,hazard.y);
    ctx.strokeStyle="#6f1f1d";
    ctx.lineWidth=7;
    for(let i=-2;i<=2;i++) {
      ctx.beginPath();
      ctx.moveTo(i*18,-40);
      ctx.bezierCurveTo(i*35+20*Math.sin(hazard.phase+i),-15,i*35-20*Math.sin(hazard.phase),20,i*10,42);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawChuteMeters() {
  const target=levelConfigs[state.levelIndex].target;
  const left=Math.min(state.leftSupply,target);
  const right=Math.min(state.rightSupply,target);
  ctx.textAlign="left";
  ctx.fillStyle="rgba(36,21,15,.86)";
  ctx.fillRect(20,530,170,92);
  ctx.fillRect(1090,530,170,92);
  ctx.fillStyle="#e8c98a";
  ctx.font="700 12px Trebuchet MS";
  ctx.fillText("LEFT CHUTE",32,552);
  ctx.fillText("RIGHT CHUTE",1102,552);
  ctx.fillStyle="#4b3022";
  ctx.fillRect(32,565,146,12);
  ctx.fillRect(1102,565,146,12);
  ctx.fillStyle=left>target*.85?"#c34d35":"#57a86b";
  ctx.fillRect(32,565,146*left/target,12);
  ctx.fillStyle=right>target*.85?"#c34d35":"#57a86b";
  ctx.fillRect(1102,565,146*right/target,12);
  ctx.fillStyle="#f1ddb0";
  ctx.fillText(`${left}/${target}`,32,594);
  ctx.textAlign="right";
  ctx.fillText(`${right}/${target}`,1250,594);
  const efficiency=target ? Math.max(0,100-Math.abs(left-right)*6) : 100;
  ctx.textAlign="center";
  ctx.fillStyle="#dca62f";
  ctx.fillText(`EFFICIENCY ${Math.round(efficiency)}%`,640,610);
  if(levelConfigs[state.levelIndex].chuteSurge) {
    ctx.fillStyle="#c34d35";
    ctx.fillText("SUPPLY SURGE",640,480);
  }
  if (Math.abs(state.leftSupply-state.rightSupply)>=target*.45) {
    ctx.fillStyle="#c34d35";
    ctx.font="700 16px Trebuchet MS";
    ctx.fillText("!! CRITICAL IMBALANCE !!",640,500);
  }
}

function drawConveyors() {
  ctx.fillStyle="#33271f";
  ctx.fillRect(180,610,920,28);
  ctx.fillStyle="#5d4a38";
  for(let x=190;x<1090;x+=36) {
    ctx.beginPath();
    ctx.arc(x+(state.elapsed*35)%36,624,10,0,Math.PI*2);
    ctx.fill();
  }
}

function drawSupplies() {
  for(const supply of supplies) {
    ctx.fillStyle=supply.side==="left"? "#6f9b73":"#bca267";
    ctx.fillRect(supply.x,supply.y,34,18);
    ctx.strokeStyle="#2c1b13";
    ctx.lineWidth=2;
    ctx.strokeRect(supply.x,supply.y,34,18);
  }
}

function drawLevelTutorial() {
  if(state.elapsed>8 || state.mode!=="playing") return;
  ctx.fillStyle="rgba(36,21,15,.9)";
  ctx.fillRect(420,260,440,126);
  ctx.textAlign="center";
  ctx.fillStyle="#dca62f";
  ctx.font="700 18px Trebuchet MS";
  ctx.fillText(`LEVEL ${state.levelIndex+1} — ${levelConfigs[state.levelIndex].name.toUpperCase()}`,640,292);
  ctx.fillStyle="#e8c98a";
  ctx.font="14px Trebuchet MS";
  const lesson=state.levelIndex===0?"Move close to a node and press E or click it.":
    state.levelIndex===1?"More gears run faster. Watch every marker.":
    state.levelIndex===2?"Moving threads cross the floor. Reroute around blocks.":
    state.levelIndex===3?"Supply surges demand tighter chute balance.":
    "Combine timing, balance, rerouting, and hazard control.";
  ctx.fillText(lesson,640,322);
  ctx.fillText("Press E or click when the gear marker meets the top gap.",640,346);
  ctx.fillText("Synchronize all nodes before safety reaches zero.",640,370);
}

function drawSafetyMeters() {
  ctx.fillStyle="rgba(36,21,15,.86)";
  ctx.fillRect(430,180,420,54);
  ctx.textAlign="center";
  ctx.fillStyle="#e8c98a";
  ctx.font="700 14px Trebuchet MS";
  ctx.fillText(`OBJECTIVE: synchronize ${stations.filter(s=>s.synced).length}/${stations.length} nodes`,640,198);
  ctx.fillStyle=state.energy<30?"#c34d35":"#57a86b";
  ctx.font="700 12px Trebuchet MS";
  ctx.fillText(state.energy<30?"EMERGENCY: SAFETY CRITICAL":"EMERGENCY ROUTING NORMAL",640,220);
  ctx.fillStyle="rgba(36,21,15,.82)";
  ctx.fillRect(20,180,220,54);
  ctx.fillStyle="#baa66f";
  ctx.font="700 12px Trebuchet MS";
  ctx.textAlign="left";
  ctx.fillText("SAFETY ENERGY",32,198);
  ctx.fillStyle="#4b3022";
  ctx.fillRect(32,207,196,14);
  ctx.fillStyle=state.energy>35?"#57a86b":"#c34d35";
  ctx.fillRect(32,207,196*state.energy/100,14);
  ctx.fillStyle="#e8c98a";
  ctx.fillText(`${Math.round(state.energy)}%`,188,198);

  ctx.fillStyle="rgba(36,21,15,.82)";
  ctx.fillRect(1040,180,220,54);
  ctx.fillStyle="#baa66f";
  ctx.fillText("GEAR SYNC",1052,198);
  ctx.fillStyle="#4b3022";
  ctx.fillRect(1052,207,196,14);
  ctx.fillStyle="#dca62f";
  ctx.fillRect(1052,207,196*state.syncProgress/100,14);
  ctx.fillStyle="#e8c98a";
  ctx.textAlign="right";
  ctx.fillText(`${Math.round(state.syncProgress)}%`,1236,198);
}

function drawGears() {
  for (const gear of gears) {
    ctx.save();
    ctx.translate(gear.x, gear.y);
    ctx.rotate(gear.angle);
    ctx.fillStyle="#75604a";
    ctx.strokeStyle="#d9c17b";
    ctx.lineWidth=5;
    ctx.beginPath();
    for (let i=0;i<16;i++) {
      const a=i*Math.PI/8;
      const r=i%2 ? gear.r*0.78 : gear.r;
      const px=Math.cos(a)*r, py=Math.sin(a)*r;
      i ? ctx.lineTo(px,py) : ctx.moveTo(px,py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.rotate(-gear.angle);
    ctx.fillStyle="#24150f";
    ctx.beginPath();
    ctx.arc(0,0,14,0,Math.PI*2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(gear.x,gear.y);
    ctx.fillStyle="#e8c98a";
    ctx.beginPath();
    ctx.moveTo(0,-gear.r-12);
    ctx.lineTo(-7,-gear.r-28);
    ctx.lineTo(7,-gear.r-28);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

function drawStations() {
  for (const station of stations) {
    ctx.save();
    ctx.translate(station.x, station.y);
    ctx.fillStyle = "#201712";
    ctx.fillRect(-28,-52,56,52);
    ctx.fillStyle = station.synced ? "#49a868" : station.active ? "#d9b83d" : "#6f3a27";
    ctx.beginPath();
    ctx.arc(0,-58,24,0,Math.PI*2);
    ctx.fill();
    if (station.shutter) {
      ctx.strokeStyle=`rgba(255,244,190,${station.shutter})`;
      ctx.lineWidth=10;
      ctx.beginPath();
      ctx.arc(0,-58,30+station.shutter*10,0,Math.PI*1.7);
      ctx.stroke();
    }
    ctx.strokeStyle="#d9c17b";
    ctx.lineWidth=4;
    ctx.stroke();
    ctx.fillStyle="#24150f";
    ctx.font="700 14px Trebuchet MS";
    ctx.textAlign="center";
    ctx.fillText("E",0,-52);
    ctx.restore();

    if (Math.hypot(player.x-station.x, player.y-station.y) < 78 && state.mode==="playing") {
      ctx.fillStyle="rgba(20,12,8,.88)";
      ctx.fillRect(station.x-48,station.y-112,96,28);
      ctx.fillStyle="#f1ddb0";
      ctx.textAlign="center";
      ctx.font="700 14px Trebuchet MS";
      ctx.fillText("PRESS E",station.x,station.y-93);
    }
  }
}

function drawPlayer() {
  ctx.save();
  ctx.translate(player.x, player.y);
  ctx.fillStyle = "#17100d";
  ctx.beginPath();
  ctx.ellipse(0, 18, 20, 8, 0, 0, Math.PI*2);
  ctx.fill();
  ctx.fillStyle = "#c99a62";
  ctx.fillRect(-10, -8, 20, 28);
  ctx.fillStyle = "#6e1f18";
  ctx.fillRect(-14, -12, 28, 10);
  ctx.fillStyle = "#d7b887";
  ctx.beginPath();
  ctx.arc(0, -20, 10, 0, Math.PI*2);
  ctx.fill();
  ctx.fillStyle = "#2b1a12";
  ctx.fillRect(-11, -26, 22, 5);
  ctx.fillStyle = "#e5c32d";
  ctx.fillRect(-3, 0, 6, 18);
  ctx.restore();
}

resize();
requestAnimationFrame(loop);
