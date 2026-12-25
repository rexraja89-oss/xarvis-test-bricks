// --- Web Audio Synth ---
const AudioEngine = {
  ctx: null,
  enabled: true,

  init() {
    if (!this.ctx) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (AudioContext) this.ctx = new AudioContext();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  },

  playTone(freq, type = 'sine', duration = 0.08, endFreq = null) {
    if (!this.enabled) return;
    this.init();
    if (!this.ctx) return;

    try {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(freq, this.ctx.currentTime);
      if (endFreq) {
        osc.frequency.exponentialRampToValueAtTime(endFreq, this.ctx.currentTime + duration);
      }

      gain.gain.setValueAtTime(0.18, this.ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + duration);

      osc.connect(gain);
      gain.connect(this.ctx.destination);

      osc.start();
      osc.stop(this.ctx.currentTime + duration);
    } catch(e) {}
  },

  paddle() { this.playTone(320, 'triangle', 0.05, 440); },
  powerup() { this.playTone(600, 'sine', 0.15, 900); },
  brick(rowIdx) {
    const freqs = [587.33, 523.25, 440.00, 392.00, 329.63];
    this.playTone(freqs[rowIdx % freqs.length] || 440, 'sine', 0.09);
  },
  wall() { this.playTone(220, 'square', 0.03, 180); },
  bounce() { this.playTone(300, 'sine', 0.04); },
  fail() { this.playTone(240, 'sawtooth', 0.25, 60); },
  break() { this.playTone(500, 'triangle', 0.08, 300); },
  win() {
    let note = 0;
    const notes = [440, 554, 659, 880];
    const timer = setInterval(() => {
      this.playTone(notes[note], 'triangle', 0.12);
      note++;
      if (note >= notes.length) clearInterval(timer);
    }, 110);
  }
};

// --- State & Setup ---
const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d');

const scoreTxt = document.getElementById('score-txt');
const levelTxt = document.getElementById('level-txt');
const bestTxt = document.getElementById('best-txt');
const livesTxt = document.getElementById('lives-txt');
const overlay = document.getElementById('overlay');
const overlayTitle = document.getElementById('overlay-title');
const overlaySub = document.getElementById('overlay-sub');
const startBtn = document.getElementById('start-btn');
const soundBtn = document.getElementById('sound-btn');
const soundIcon = document.getElementById('sound-icon');
const soundTxt = document.getElementById('sound-txt');
const resetBtn = document.getElementById('reset-btn');
const hint = document.getElementById('touch-hint');

// Virtual Internal Resolution (Fixed aspect ratio to prevent oval ball/stretching)
const V_WIDTH = 480;
const V_HEIGHT = 640;

let score = 0;
let lives = 3;
let level = 1;
let bestScore = parseInt(localStorage.getItem('xarvis_bricks_best') || '0', 10);
bestTxt.textContent = bestScore;

let gameState = 'START';
let lastTime = 0;

// Power-up state
let powerUpTimer = 0;
let activePowerUps = [];

// Glowing Trail
const ballTrail = [];

// Paddle
const paddle = {
  baseW: 90,
  w: 90,
  h: 12,
  x: (V_WIDTH - 90) / 2,
  y: V_HEIGHT - 44,
  targetX: (V_WIDTH - 90) / 2
};

// Ball
const ball = {
  x: V_WIDTH / 2,
  y: V_HEIGHT - 60,
  r: 8,
  vx: 0,
  vy: 0,
  baseSpeed: 420,
  stuck: true
};

// Bricks
const ROWS = 5;
const COLS = 7;
const BRICK_HEIGHT = 18;
const BRICK_PAD = 6;
const BRICK_TOP = 50;
const BRICK_ROW_COLORS = [
  '#ef4444',
  '#f97316',
  '#eab308',
  '#10b981',
  '#06b6d4'
];
const BRICK_PTS = [50, 40, 30, 20, 10];

let bricks = [];

function initBricks() {
  bricks = [];
  const totalPad = (COLS + 1) * BRICK_PAD;
  const bWidth = (V_WIDTH - totalPad) / COLS;

  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      bricks.push({
        x: BRICK_PAD + c * (bWidth + BRICK_PAD),
        y: BRICK_TOP + r * (BRICK_HEIGHT + BRICK_PAD),
        w: bWidth,
        h: BRICK_HEIGHT,
        color: BRICK_ROW_COLORS[r],
        points: BRICK_PTS[r],
        val: BRICK_PTS[r],
        row: r,
        hp: 1,
        alive: true
      });
    }
  }
}

function resetBall() {
  ball.stuck = true;
  ball.x = paddle.x + paddle.w / 2;
  ball.y = paddle.y - ball.r - 2;
  ball.vx = 0;
  ball.vy = 0;
  ballTrail.length = 0;
}

function resetBallPaddle() {
  powerUpTimer = 0;
  paddle.baseW = Math.max(60, 96 - (level - 1) * 6);
  paddle.w = paddle.baseW;
  paddle.y = V_HEIGHT - 44;
  paddle.x = (V_WIDTH - paddle.w) / 2;
  paddle.targetX = paddle.x;

  resetBall();
  activePowerUps.length = 0;
}

function launchBall() {
  if (!ball.stuck) return;
  ball.stuck = false;
  const currentSpeed = ball.baseSpeed + (level - 1) * 35;
  const angle = (Math.PI / 4) + (Math.random() * (Math.PI / 2));
  ball.vx = Math.cos(angle) * currentSpeed;
  ball.vy = -Math.abs(Math.sin(angle) * currentSpeed);
  hint.style.display = 'none';
}

function updateLivesDisplay() {
  let hearts = '';
  for (let i = 0; i < lives; i++) hearts += '&#10084; ';
  livesTxt.innerHTML = hearts || '&#128128;';
}

function updateScore(pts) {
  score += pts;
  scoreTxt.textContent = score;
  if (score > bestScore) {
    bestScore = score;
    bestTxt.textContent = bestScore;
    localStorage.setItem('xarvis_bricks_best', bestScore);
  }
}

// Canvas scaling with uniform aspect ratio & letterboxing to prevent oval/distortion
function resizeCanvas() {
  const rect = canvas.getBoundingClientRect();
  const w = rect.width || canvas.parentElement.clientWidth || 360;
  const h = rect.height || canvas.parentElement.clientHeight || 500;
  const dpr = window.devicePixelRatio || 1;

  canvas.width = w * dpr;
  canvas.height = h * dpr;

  const scaleX = canvas.width / V_WIDTH;
  const scaleY = canvas.height / V_HEIGHT;
  const scale = Math.min(scaleX, scaleY);

  ctx.resetTransform?.();
  const offsetX = (canvas.width - V_WIDTH * scale) / 2;
  const offsetY = (canvas.height - V_HEIGHT * scale) / 2;
  ctx.translate(offsetX, offsetY);
  ctx.scale(scale, scale);

  paddle.y = V_HEIGHT - 44;
  if (ball.stuck) {
    ball.y = paddle.y - ball.r - 2;
  }
}
window.addEventListener('resize', resizeCanvas);

// --- Inputs ---
let isDragging = false;

function movePaddleToClientX(clientX) {
  const rect = canvas.getBoundingClientRect();
  const displayWidth = rect.width;
  const displayHeight = rect.height;
  if (!displayWidth || !displayHeight) return;

  const scaleX = (displayWidth * (window.devicePixelRatio || 1)) / V_WIDTH;
  const scaleY = (displayHeight * (window.devicePixelRatio || 1)) / V_HEIGHT;
  const scale = Math.min(scaleX, scaleY);

  const canvasOffsetX = (displayWidth * (window.devicePixelRatio || 1) - V_WIDTH * scale) / 2;
  const clientRelX = clientX - rect.left;
  const pixelX = clientRelX * (window.devicePixelRatio || 1);

  const virtualX = (pixelX - canvasOffsetX) / scale;

  paddle.x = Math.max(0, Math.min(V_WIDTH - paddle.w, virtualX - paddle.w / 2));
  paddle.targetX = paddle.x;
  if (ball.stuck) {
    ball.x = paddle.x + paddle.w / 2;
  }
}

const wrap = document.getElementById('game-wrap');

wrap.addEventListener('touchstart', (e) => {
  AudioEngine.init();
  isDragging = true;
  if (e.touches.length > 0) {
    movePaddleToClientX(e.touches[0].clientX);
  }
  if (ball.stuck && gameState === 'PLAYING') {
    launchBall();
  }
}, { passive: false });

window.addEventListener('touchmove', (e) => {
  if (!isDragging) return;
  if (e.touches.length > 0) {
    movePaddleToClientX(e.touches[0].clientX);
  }
}, { passive: true });

window.addEventListener('touchend', () => { isDragging = false; });

wrap.addEventListener('mousedown', (e) => {
  AudioEngine.init();
  isDragging = true;
  movePaddleToClientX(e.clientX);
  if (ball.stuck && gameState === 'PLAYING') launchBall();
});

window.addEventListener('mousemove', (e) => {
  if (isDragging) movePaddleToClientX(e.clientX);
});

window.addEventListener('mouseup', () => { isDragging = false; });

const keys = {};
window.addEventListener('keydown', (e) => {
  keys[e.key] = true;
  AudioEngine.init();
  if ((e.key === ' ' || e.key === 'ArrowUp') && ball.stuck && gameState === 'PLAYING') {
    launchBall();
  }
});
window.addEventListener('keyup', (e) => { keys[e.key] = false; });

function handleKeyboard(dt) {
  const moveSpeed = 500 * dt;
  if (keys['ArrowLeft'] || keys['a'] || keys['A']) {
    paddle.x = Math.max(0, paddle.x - moveSpeed);
    if (ball.stuck) ball.x = paddle.x + paddle.w / 2;
  }
  if (keys['ArrowRight'] || keys['d'] || keys['D']) {
    paddle.x = Math.min(V_WIDTH - paddle.w, paddle.x + moveSpeed);
    if (ball.stuck) ball.x = paddle.x + paddle.w / 2;
  }
}

// --- Particles ---
const sparks = [];
function spawnSparks(x, y, color) {
  for (let i = 0; i < 9; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 40 + Math.random() * 140;
    sparks.push({
      x, y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      color,
      life: 0.45,
      maxLife: 0.45
    });
  }
}

function updateParticles(dt) {
  for (let i = sparks.length - 1; i >= 0; i--) {
    const p = sparks[i];
    p.life -= dt;
    if (p.life <= 0) {
      sparks.splice(i, 1);
      continue;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
  }
}

// --- Game Logic ---
function resetGame() {
  score = 0;
  lives = 3;
  level = 1;
  scoreTxt.textContent = '0';
  levelTxt.textContent = '1';
  updateLivesDisplay();
  initBricks();
  resetBallPaddle();
  gameState = 'PLAYING';
  overlay.classList.add('hidden');
  hint.style.display = 'block';
}

function nextLevel() {
  level++;
  levelTxt.textContent = level;
  AudioEngine.win();
  initBricks();
  resetBallPaddle();
  gameState = 'PLAYING';
  overlayTitle.textContent = `Level ${level} Ahead!`;
  overlaySub.textContent = `Bricks reset, speed increased. Ready when you are.`;
  startBtn.textContent = 'Begin Level';
  overlay.classList.remove('hidden');
}

function triggerGameOver() {
  gameState = 'GAMEOVER';
  overlayTitle.textContent = 'Game Over';
  overlaySub.textContent = `Final Score: ${score}. Best: ${bestScore}.`;
  startBtn.textContent = 'Try Again';
  overlay.classList.remove('hidden');
}

function spawnPowerUp(x, y) {
  if (Math.random() < 0.25) {
    activePowerUps.push({
      x, y,
      w: 24,
      h: 14,
      vy: 120,
      type: 'WIDE_PADDLE'
    });
  }
}

function updatePhysics(dt) {
  if (gameState !== 'PLAYING') return;

  handleKeyboard(dt);

  // Manage Power-up Active Timer (10 seconds)
  if (powerUpTimer > 0) {
    powerUpTimer -= dt;
    paddle.w = paddle.baseW * 1.5;
    if (powerUpTimer <= 0) {
      powerUpTimer = 0;
      paddle.w = paddle.baseW;
      paddle.x = Math.max(0, Math.min(V_WIDTH - paddle.w, paddle.x));
    }
  }

  if (ball.stuck) {
    ball.x = paddle.x + paddle.w / 2;
    ball.y = paddle.y - ball.r - 2;
    ballTrail.length = 0;
    return;
  }

  // Record Glowing Trail Position
  ballTrail.unshift({ x: ball.x, y: ball.y });
  if (ballTrail.length > 14) ballTrail.pop();

  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;

  // Update falling power-ups
  for (let i = activePowerUps.length - 1; i >= 0; i--) {
    const p = activePowerUps[i];
    p.y += p.vy * dt;

    if (
      p.y + p.h >= paddle.y &&
      p.y <= paddle.y + paddle.h &&
      p.x + p.w >= paddle.x &&
      p.x <= paddle.x + paddle.w
    ) {
      powerUpTimer = 10; // 10 seconds wide paddle
      AudioEngine.powerup();
      activePowerUps.splice(i, 1);
      continue;
    }

    if (p.y > V_HEIGHT) {
      activePowerUps.splice(i, 1);
    }
  }

  // Wall reflections
  if (ball.x - ball.r <= 0) {
    ball.x = ball.r;
    ball.vx *= -1;
    AudioEngine.wall();
  } else if (ball.x + ball.r >= V_WIDTH) {
    ball.x = V_WIDTH - ball.r;
    ball.vx *= -1;
    AudioEngine.wall();
  }

  if (ball.y - ball.r <= 0) {
    ball.y = ball.r;
    ball.vy *= -1;
    AudioEngine.wall();
  }

  // Bottom death
  if (ball.y - ball.r > V_HEIGHT) {
    lives--;
    updateLivesDisplay();
    AudioEngine.fail();
    if (lives <= 0) {
      triggerGameOver();
    } else {
      resetBall();
    }
    return;
  }

  // Paddle collision
  if (
    ball.y + ball.r >= paddle.y &&
    ball.y - ball.r <= paddle.y + paddle.h &&
    ball.x >= paddle.x &&
    ball.x <= paddle.x + paddle.w &&
    ball.vy > 0
  ) {
    ball.y = paddle.y - ball.r;
    let hitPos = (ball.x - (paddle.x + paddle.w / 2)) / (paddle.w / 2);
    hitPos = Math.max(-1, Math.min(1, hitPos));
    let speed = Math.hypot(ball.vx, ball.vy);
    let maxAngle = Math.PI / 3;
    let angle = hitPos * maxAngle;
    
    ball.vx = speed * Math.sin(angle);
    ball.vy = -speed * Math.cos(angle);
    
    if (Math.abs(ball.vy) < 150) {
      ball.vy = -150;
    }

    AudioEngine.paddle();
  }

  // Brick collision
  for (let i = 0; i < bricks.length; i++) {
    const b = bricks[i];
    if (b.hp <= 0) continue;

    if (
      ball.x + ball.r >= b.x &&
      ball.x - ball.r <= b.x + b.w &&
      ball.y + ball.r >= b.y &&
      ball.y - ball.r <= b.y + b.h
    ) {
      let overlapX = Math.min(ball.x + ball.r - b.x, b.x + b.w - (ball.x - ball.r));
      let overlapY = Math.min(ball.y + ball.r - b.y, b.y + b.h - (ball.y - ball.r));

      if (overlapX < overlapY) {
        ball.vx *= -1;
      } else {
        ball.vy *= -1;
      }

      b.hp--;
      spawnSparks(b.x + b.w/2, b.y + b.h/2, b.color);

      if (b.hp <= 0) {
        updateScore(b.val);
        spawnPowerUp(b.x + b.w/2, b.y + b.h/2);
        AudioEngine.break();
      } else {
        AudioEngine.bounce();
      }
      break;
    }
  }

  // Check win condition
  let remainingBricks = bricks.filter(b => b.hp > 0).length;
  if (remainingBricks === 0) {
    nextLevel();
  }
}

function render() {
  ctx.fillStyle = '#050510';
  ctx.fillRect(0, 0, V_WIDTH, V_HEIGHT);

  // Grid background
  ctx.strokeStyle = 'rgba(0, 240, 255, 0.05)';
  ctx.lineWidth = 1;
  for (let x = 0; x < V_WIDTH; x += 40) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, V_HEIGHT);
    ctx.stroke();
  }
  for (let y = 0; y < V_HEIGHT; y += 40) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(V_WIDTH, y);
    ctx.stroke();
  }

  // Bricks
  for (let b of bricks) {
    if (b.hp <= 0) continue;
    ctx.fillStyle = b.color;
    ctx.shadowColor = b.color;
    ctx.shadowBlur = 8;
    ctx.fillRect(b.x, b.y, b.w, b.h);
    ctx.shadowBlur = 0;

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
    ctx.strokeRect(b.x, b.y, b.w, b.h);
  }

  // Powerups
  for (let p of activePowerUps) {
    ctx.fillStyle = '#ff00ff';
    ctx.shadowColor = '#ff00ff';
    ctx.shadowBlur = 10;
    ctx.fillRect(p.x, p.y, p.w, p.h);
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('W', p.x + p.w/2, p.y + p.h/2);
  }

  // Paddle
  ctx.fillStyle = '#00f0ff';
  ctx.shadowColor = '#00f0ff';
  ctx.shadowBlur = 12;
  ctx.fillRect(paddle.x, paddle.y, paddle.w, paddle.h);
  ctx.shadowBlur = 0;

  // Ball trail
  for (let i = 0; i < ballTrail.length; i++) {
    let t = ballTrail[i];
    let alpha = (1 - i / ballTrail.length) * 0.4;
    ctx.fillStyle = `rgba(0, 240, 255, ${alpha})`;
    ctx.beginPath();
    ctx.arc(t.x, t.y, ball.r * (1 - i / ballTrail.length * 0.5), 0, Math.PI * 2);
    ctx.fill();
  }

  // Ball
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = '#00f0ff';
  ctx.shadowBlur = 15;
  ctx.beginPath();
  ctx.arc(ball.x, ball.y, ball.r, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;

  // Sparks
  for (let s of sparks) {
    ctx.fillStyle = s.color;
    ctx.globalAlpha = s.life / s.maxLife;
    ctx.fillRect(s.x, s.y, 3, 3);
  }
  ctx.globalAlpha = 1.0;
}

function gameLoop(now) {
  let dt = (now - lastTime) / 1000;
  if (dt > 0.1) dt = 0.1;
  lastTime = now;

  updateParticles(dt);
  updatePhysics(dt);
  render();

  requestAnimationFrame(gameLoop);
}

startBtn.addEventListener('click', () => {
  AudioEngine.init();
  resetGame();
});

resetBtn.addEventListener('click', () => {
  AudioEngine.init();
  resetGame();
});

// Initialize
resizeCanvas();
resetGame();
requestAnimationFrame((now) => {
  lastTime = now;
  requestAnimationFrame(gameLoop);
});