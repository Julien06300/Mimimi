// Mimi Runner — build v51.3
// New: cats spawn per hole, OFF-SCREEN at right edge of the platform, but stay FROZEN
// until Mimi actually reaches that platform. This prevents them from falling into the previous hole.
// Still max 1 cat, queued; big gap > screen so the spawn isn't visible.
//
// Other features unchanged: 30s, tomb 1.5s, gold bones +5 (10%), tight hitboxes, reduced jump.

const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
const hud = document.getElementById('hud') || {textContent:''};
const timerEl = document.getElementById('timer') || {textContent:''};
const startOverlay = document.getElementById('startOverlay') || null;
const startBtn = document.getElementById('startBtn') || null;
const bigScoreEl = document.getElementById('bigScore') || {style:{display:''}, textContent:''};

function resize(){
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  baseGroundY = canvas.height - 96;
}
let baseGroundY = 0;
resize(); window.addEventListener('resize', resize);

// --- ASSETS (.PNG exact) ---
const bg        = new Image(); bg.src        = 'paris.PNG';
const mimi      = new Image(); mimi.src      = 'Mimi.PNG';
const boneI     = new Image(); boneI.src     = 'bone.PNG';
const goldBoneI = new Image(); goldBoneI.src = 'goldbone.PNG';
const catI      = new Image(); catI.src      = 'cat.PNG';
const tombI     = new Image(); tombI.src     = 'tomb.PNG';

// --- Player ---
const GRAV = 0.55;
const player = { x: 140, y: 0, w: 56, h: 56, vy: 0, onGround:false, speed: 4 };
player.y = baseGroundY - player.h;

// --- World state ---
let camX = 0, moveL=false, moveR=false;
let score = 0;
let bones = [];                 // {x,y,w,h,isGold,pts}
let holes = [];                 // {x,w}
let nextHoleX = null;           // world x of next hole
let lastHoleEnd = -1e9;         // end of previous hole
let holeCount = 0;

let cat = null;                 // {x,y,w,h,vy,vx,active,platformStart}
let pendingCat = false;         // queue if a cat already exists
let lastDeath = null;
let overlayTimeout = null;

let gameActive = false;
let timeLeft = 30;
let lastTs = 0;
let starting = false;

// Platform / spawn tuning
const HOLE_MIN_W = 60, HOLE_MAX_W = 120;
const HOLE_GAP_MARGIN = 160;      // > screen to hide spawn
const CAT_WIDTH = 64, CAT_HEIGHT = 48;
const CAT_SPEED = -0.9;
const PLATFORM_ENTRY_MARGIN = 10; // Mimi considered "on platform" when worldX > platformStart + margin

// ---------- Bones ----------
function spawnBone(){
  if(!gameActive) return;
  const gap = 180 + Math.random()*120;
  const x = camX + canvas.width + gap;
  const y = baseGroundY - (40 + Math.floor(Math.random()*70));
  const isGold = Math.random() < 0.10; // 10%
  const w = 28, h = 22;
  const pts = isGold ? 5 : 1;
  bones.push({x,y,w,h,isGold,pts});
}
const MAX_BONES = 300;
setInterval(()=>{
  spawnBone();
  if (bones.length > MAX_BONES) bones.splice(0, bones.length - MAX_BONES);
}, 500);

// ---------- Holes & Platforms ----------
function countVisibleHoles(){
  const L = camX, R = camX + canvas.width;
  let c = 0;
  for(const h of holes){
    const right = h.x + h.w, left = h.x;
    if (right >= L && left <= R) c++;
  }
  return c;
}

function scheduleHoleIfNeeded(){
  if (!gameActive) return;
  if (countVisibleHoles() === 0 && nextHoleX === null){
    const distance = canvas.width + HOLE_GAP_MARGIN;
    nextHoleX = Math.max(camX + canvas.width + distance, lastHoleEnd + distance);
  }
  if (nextHoleX !== null && (nextHoleX - camX) < canvas.width + 8){
    // We are about to reveal the next hole. Platform span = [lastHoleEnd, nextHoleX)
    const platformStart = lastHoleEnd;
    const platformEnd = nextHoleX;

    const w = Math.floor(HOLE_MIN_W + Math.random()*(HOLE_MAX_W - HOLE_MIN_W));
    holes.push({x: nextHoleX, w});
    lastHoleEnd = nextHoleX + w;
    holeCount++;
    // Cat spawn is linked to THIS platform (before the hole we just placed)
    tryPrepareCatForPlatform(platformStart, platformEnd);
    nextHoleX = null;
  }
}

// Prepare cat at platform's right edge, but keep it inactive until Mimi is on that platform
function tryPrepareCatForPlatform(platformStart, platformEnd){
  // If a cat already exists, queue the next one
  if (cat){ pendingCat = true; return; }
  // Spawn x = just before the hole
  let x = platformEnd - CAT_WIDTH - 6;
  // Must be off-screen so we don't see the pop
  if ((x - camX) <= canvas.width + 2){
    // push just beyond the right edge (still off-screen if possible)
    const rightEdge = camX + canvas.width + 120;
    if (rightEdge < platformEnd - 6){
      x = rightEdge - CAT_WIDTH;
    } else {
      // not safe yet -> wait; we'll retry next frames
      pendingCat = true;
      return;
    }
  }
  // Create frozen cat
  cat = {x, y: baseGroundY - CAT_HEIGHT, w: CAT_WIDTH, h: CAT_HEIGHT, vy:0, vx: 0, active:false, hidden:true, platformStart, platformEnd};
}

// ---------- Controls ----------
document.addEventListener('keydown', e=>{
  if(e.code==='ArrowLeft')  moveL=true;
  if(e.code==='ArrowRight') moveR=true;
  if(e.code==='Space' || e.code==='ArrowUp') jump();
});
document.addEventListener('keyup', e=>{
  if(e.code==='ArrowLeft')  moveL=false;
  if(e.code==='ArrowRight') moveR=false;
});
const L=document.getElementById('left'),R=document.getElementById('right'),J=document.getElementById('jump');
['touchstart','mousedown'].forEach(ev=>{
  if (L) L.addEventListener(ev,e=>{e.preventDefault();moveL=true});
  if (R) R.addEventListener(ev,e=>{e.preventDefault();moveR=true});
  if (J) J.addEventListener(ev,e=>{e.preventDefault();jump()});
});
['touchend','touchcancel','mouseup','mouseleave'].forEach(ev=>{
  if (L) L.addEventListener(ev,()=>moveL=false);
  if (R) R && R.addEventListener(ev,()=>moveR=false);
});
function jump(){ if(gameActive && player.onGround){ player.vy=-9.2; player.onGround=false; } }

// ---------- Lifecycle ----------
function startGame(){
  if (starting) return;
  starting = true;
  try{
    if (overlayTimeout){ clearTimeout(overlayTimeout); overlayTimeout = null; }
    gameActive = false;
    moveL = moveR = false;
    score = 0; hud.textContent = 'Os: 0';
    timeLeft = 30; timerEl.textContent = '30s'; lastTs = 0;
    lastDeath = null;
    camX = 0;
    bones.length = 0;
    holes.length = 0;
    nextHoleX = null;
    holeCount = 0;
    lastHoleEnd = -1e9;
    cat = null; pendingCat = false;
    // reset landing flags
    prevOverHole = false; requestCatSpawn = false;

    player.x = 140; player.y = baseGroundY - player.h; player.vy = 0; player.onGround = true;

    for(let i=0;i<12;i++) spawnBone();
    // schedule twice to ensure we immediately know the next hole position
    scheduleHoleIfNeeded(); 
    scheduleHoleIfNeeded();

    bigScoreEl.style.display = 'none';
    gameActive = true;
    if (startOverlay) startOverlay.style.display = 'none';
  } finally {
    // small delay to absorb double-taps
    setTimeout(()=>{ starting = false; }, 200);
  }
}
window.startGame = startGame;
if (startBtn){
  const fire = (e)=>{ e.preventDefault(); e.stopPropagation(); startGame(); };
  ['click','touchstart','pointerup'].forEach(ev=> startBtn.addEventListener(ev, fire, {passive:false}));
}
if (startOverlay){
  ['click','touchstart','pointerup'].forEach(ev=> startOverlay.addEventListener(ev, (e)=>{
    if (e.target && e.target.id === 'startBtn') return;
    e.preventDefault(); e.stopPropagation(); startGame();
  }, {passive:false}));
}

// ---------- End of game ----------
function showEndWithScore(){
  bigScoreEl.textContent = `Score : ${score} os`;
  bigScoreEl.style.display = 'block';
  timerEl.textContent = '30s';
  if (startOverlay) startOverlay.style.display = 'flex';
}
function die(){
  lastDeath = { x: camX + player.x, y: player.y };
  gameActive = false;
  if (overlayTimeout){ clearTimeout(overlayTimeout); }
  overlayTimeout = setTimeout(showEndWithScore, 1500);
}
function endByTimer(){
  lastDeath = null;
  gameActive = false;
  showEndWithScore();
}

// ---------- Loop ----------
function loop(ts){
  if (gameActive){
    if (!lastTs) lastTs = ts;
    const dt = (ts - lastTs)/1000;
    timeLeft -= dt;
    lastTs = ts;
    if (timeLeft <= 0){
      timeLeft = 0; endByTimer();
    }
    timerEl.textContent = `${Math.ceil(timeLeft)}s`;
  } else {
    lastTs = ts;
  }

  if (gameActive){
    const worldX = camX + player.x;
    // physics vs hole under player
    const overHole = holes.some(h => worldX + player.w*0.5 > h.x && worldX + player.w*0.5 < h.x + h.w);
    const groundY = overHole ? canvas.height + 1000 : baseGroundY;

    player.y += player.vy;
    if(player.y + player.h < groundY){ player.vy += GRAV; player.onGround=false; }
    else { player.vy = 0; player.y = groundY - player.h; player.onGround=true; }

    if(player.y > canvas.height) die();

    if(moveR) camX += player.speed;
    if(moveL) camX = Math.max(0, camX - player.speed);

    // Activate frozen cat once Mimi is on the platform
    if (cat && !cat.active){
      const platformStart = cat.platformStart ?? (lastHoleEnd - 99999); // fallback
      if (worldX > platformStart + PLATFORM_ENTRY_MARGIN){
        cat.active = true;
        cat.vx = CAT_SPEED;
      }
    }
  }

  // Render
  ctx.clearRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle = '#87c7ff'; ctx.fillRect(0,0,canvas.width,canvas.height);

  scheduleHoleIfNeeded();

  // If a cat was queued because spawn point was visible, retry once it moves off-screen
  if (pendingCat && !cat){
    // Find current platformEnd (need a nextHoleX)
    if (typeof nextHoleX === 'number'){
      tryPrepareCatForPlatform(lastHoleEnd, nextHoleX);
      pendingCat = false; // will requeue if not safe
    }
  }

  bones = bones.filter(b => (b.x - camX) > -300);
  holes = holes.filter(h => (h.x + h.w) > camX - 300);

  drawBackground();
  drawGround();
  drawMimi();
  drawBones();
  updateAndDrawCat();

  if (!gameActive && lastDeath && tombI.complete){
    const tombW = Math.min(canvas.width*0.35, 200);
    const tombH = tombW;
    const cx = canvas.width/2, cy = canvas.height/2;
    ctx.drawImage(tombI, cx - tombW/2, cy - tombH/2, tombW, tombH);
  }

  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// ---------- Draw helpers ----------
function drawBackground(){
  if(!bg.complete) return;
  const w=bg.width,h=bg.height;
  const scale = Math.max(canvas.height/h, 1);
  const dw = w*scale, dh = h*scale;
  const shift = (camX*0.5) % dw;
  for(let x=-shift; x<=canvas.width; x+=dw) ctx.drawImage(bg, x, 0, dw, dh);
}

function drawGround(){
  const vis = holes
    .map(h => ({ sx: h.x - camX, ex: h.x - camX + h.w }))
    .filter(h => h.ex > 0 && h.sx < canvas.width)
    .sort((a,b) => a.sx - b.sx);

  const segments = [];
  let from = 0;
  for (const h of vis) {
    const a = Math.max(0, h.sx);
    const b = Math.min(canvas.width, h.ex);
    if (a > from) segments.push([from, a]);
    from = Math.max(from, b);
  }
  if (from < canvas.width) segments.push([from, canvas.width]);

  ctx.fillStyle = '#3b2a1d';
  for (const [a,b] of segments) {
    ctx.fillRect(a, baseGroundY, b - a, canvas.height - baseGroundY);
  }

  const tw=48, th=20;
  for (const [a,b] of segments) {
    let x = a - ((camX * 0.8) % tw);
    for (; x < b; x += tw) {
      const xx = Math.max(x, a);
      const w = Math.min(tw - 2, b - xx);
      if (w <= 0) continue;
      ctx.fillStyle = '#b8743b';
      ctx.fillRect(xx, baseGroundY - 20, w, th);
      ctx.strokeStyle = '#8b5a2b';
      ctx.strokeRect(xx + 0.5, baseGroundY - 20.5, w - 1, th - 1);
    }
  }
}

function drawMimi(){
  ctx.drawImage(mimi, player.x, player.y, player.w, player.h);
  ctx.font='16px system-ui,-apple-system'; ctx.fillStyle='#fff'; ctx.textAlign='center';
  ctx.fillText('Mimi', player.x+player.w/2, player.y-10);
}

function drawBones(){
  for(let i=bones.length-1;i>=0;i--){
    const b = bones[i];
    b.x -= (gameActive && moveR?player.speed:0);
    b.x += (gameActive && moveL?player.speed:0);
    const sx = b.x - camX;

    const img = b.isGold ? goldBoneI : boneI;
    ctx.drawImage(img, sx, b.y, b.w, b.h);

    const bPadX = b.w * 0.45;
    const bPadY = b.h * 0.50;
    const bx = sx + bPadX, by = b.y + bPadY;
    const bw = b.w - bPadX*2, bh = b.h - bPadY*2;

    if (gameActive && overlap(player.x,player.y,player.w,player.h, bx,by,bw,bh)){
      bones.splice(i,1);
      score += (b.pts || 1);
      hud.textContent = 'Os: ' + score;
    }
  }
}


function updateAndDrawCat(){
  if (!cat) return;
  if (gameActive){
    if (cat.active){
      // Gravity and ground
      const cx = cat.x + cat.w*0.5;
      const overHole = holes.some(h => cx > h.x && cx < h.x + h.w);
      const gY = overHole ? canvas.height + 1000 : baseGroundY;
      if (cat.y + cat.h < gY){ cat.vy += GRAV; cat.y += cat.vy; } else { cat.vy = 0; cat.y = gY - cat.h; }
      // Move only when active
      cat.x += cat.vx;
    } else {
      // Hidden/frozen: keep it off-screen and pinned to ground; no gravity
      cat.y = baseGroundY - cat.h;
      // Ensure stays off-screen to the right
      const minX = camX + canvas.width + 4;
      if (cat.x - camX <= canvas.width) cat.x = minX;
    }
    // Camera-relative movement
    cat.x -= (moveR?player.speed:0);
    cat.x += (moveL?player.speed:0);

    if ((cat.x - camX) < -400 || cat.y > canvas.height){
      cat = null;
      if (pendingCat && typeof nextHoleX === 'number'){
        tryPrepareCatForPlatform(lastHoleEnd, nextHoleX);
        pendingCat = false;
      }
      return;
    }
  }
  if (!cat) return;
  // Draw only if not hidden
  if (!cat.hidden && catI.complete){
    const sx = cat.x - camX;
    ctx.drawImage(catI, sx, cat.y, cat.w, cat.h);

    const hitPadX = cat.w * 0.45;
    const hitPadY = cat.h * 0.50;
    const hx = sx + hitPadX;
    const hy = cat.y + hitPadY;
    const hw = cat.w - hitPadX * 2;
    const hh = cat.h - hitPadY * 2;
    if (gameActive && overlap(player.x,player.y,player.w,player.h, hx,hy,hw,hh)) die();
  }
}

function overlap(ax,ay,aw,ah,bx,by,bw,bh){
(ax,ay,aw,ah,bx,by,bw,bh){
  return ax < bx+bw && ax+aw > bx && ay < by+bh && ay+ah > by;
}


// Return current platform [start,end) around a given worldX using holes[]
// start = end of last hole behind the point; end = start of next hole ahead; if missing, use large number
function getPlatformEdges(worldX){
  let start = 0;
  let end = Number.POSITIVE_INFINITY;
  for (const h of holes){
    if (h.x + h.w <= worldX){ // hole entirely behind point
      if (h.x + h.w > start) start = h.x + h.w;
    } else if (h.x > worldX){ // first hole ahead
      if (h.x < end) end = h.x;
    }
  }
  if (end === Number.POSITIVE_INFINITY && typeof nextHoleX === 'number' && nextHoleX !== null){
    end = nextHoleX;
  }
  return {start, end};
}
