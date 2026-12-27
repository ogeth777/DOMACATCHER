const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');

// UI Elements
const scoreEl = document.getElementById('scoreValue');
const livesEl = document.getElementById('livesValue');
const startScreen = document.getElementById('startScreen');
const gameOverScreen = document.getElementById('gameOverScreen');
const finalScoreEl = document.getElementById('finalScore');
const startBtn = document.getElementById('startBtn');
const restartBtn = document.getElementById('restartBtn');
const backToMenuBtn = document.getElementById('backToMenuBtn');
const ingameMenuBtn = document.getElementById('ingameMenuBtn');
const quickLeaderboardBtn = document.getElementById('quickLeaderboardBtn');
const agentGameStatus = document.getElementById('agentGameStatus');
const pauseBtn = document.getElementById('pauseBtn');
const pauseScreen = document.getElementById('pauseScreen');
const resumeBtn = document.getElementById('resumeBtn');
const pauseMenuBtn = document.getElementById('pauseMenuBtn');

let selectedSpeedMultiplier = 1;
const difficultyButtons = document.querySelectorAll('.diff-btn');
for (const btn of difficultyButtons) {
    btn.addEventListener('click', () => {
        const value = Number(btn.getAttribute('data-mult'));
        if (Number.isFinite(value) && value >= 1 && value <= 5) {
            selectedSpeedMultiplier = value;
        }
        for (const b of difficultyButtons) b.classList.remove('active');
        btn.classList.add('active');
    });
}

// Resize
function resize() {
    // Match the drawing buffer to the actual game viewport below the CrytoEdge navigation.
    const bounds = canvas.getBoundingClientRect();
    const width = Math.max(1, Math.round(bounds.width || window.innerWidth));
    const height = Math.max(1, Math.round(bounds.height || window.innerHeight));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
}
window.addEventListener('resize', resize);
resize();

// Game State
let isPlaying = false;
let isPaused = false;
let score = 0;
let lives = 3;
let bestScore = 0;
let comboCount = 0;
let comboMultiplier = 1;
let dailyStreak = { count: 0, lastDate: '' };
let frameCount = 0;
let animationId;
let itemSequence = 0;
let stateSequence = 0;
let sessionStartedAt = 0;
let sessionEndedAt = 0;
let pausedAt = 0;
let totalPausedMs = 0;
let lastEvent = { type: 'ready', timestamp: new Date().toISOString() };
const sessionStats = { collected: 0, missed: 0, hazardsHit: 0, hazardsAvoided: 0 };
let difficultyBaseMultiplier = 1.0;
let difficultyRampMultiplier = 1.0;
let minDistanceBetweenItems = 350; // Minimum vertical spacing between falling domains

// Local-only progression: best score and daily streak stay on this browser/device.
try { bestScore = Math.max(0, Number(localStorage.getItem('domaCatcherBestScore')) || 0); } catch {}
try {
    const savedStreak = JSON.parse(localStorage.getItem('domaCatcherDailyStreak') || '{}');
    dailyStreak = { count: Math.max(0, Number(savedStreak.count) || 0), lastDate: typeof savedStreak.lastDate === 'string' ? savedStreak.lastDate : '' };
} catch {}
function renderProgress() {
    if (bestScoreHudEl) bestScoreHudEl.textContent = '

// Physics & Objects
const gravity = 0.15;
let particles = [];
let items = [];

// Load Logo Image
const domaLogo = new Image();
domaLogo.src = 'logo.jpg';

// The Player (Portfolio/Character)
const player = {
    x: canvas.width / 2,
    y: canvas.height - 120,
    width: 80,
    height: 90,
    vx: 0,
    speed: 1.2, // Acceleration
    friction: 0.85, // Smooth sliding
    targetX: canvas.width / 2, // For touch/mouse follow
    isFollowingTarget: false
};

// Keep the player inside the visible play area when the screen changes size.
window.addEventListener('resize', () => {
    player.y = canvas.height - 120;
    player.x = Math.max(30, Math.min(canvas.width - 30, player.x));
    player.targetX = Math.max(30, Math.min(canvas.width - 30, player.targetX));
});

// Domain Database
import { DOMAIN_TYPES } from './domain-catalog.js';

// Controls
const keys = { ArrowLeft: false, ArrowRight: false, a: false, d: false };
let agentControlTimeout = null;

function releaseAgentControls() {
    for (const key of Object.keys(keys)) keys[key] = false;
    player.isFollowingTarget = false;
    if (agentControlTimeout !== null) {
        clearTimeout(agentControlTimeout);
        agentControlTimeout = null;
    }
}

window.addEventListener('keydown', e => {
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (Object.prototype.hasOwnProperty.call(keys, key)) {
        keys[key] = true;
        if (isPlaying && (key === 'ArrowLeft' || key === 'ArrowRight')) e.preventDefault();
    }
    player.isFollowingTarget = false;
});
window.addEventListener('keyup', e => {
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (Object.prototype.hasOwnProperty.call(keys, key)) keys[key] = false;
});

// Prevent stuck movement if the browser loses focus while a key is held.
window.addEventListener('blur', () => {
    releaseAgentControls();
    player.vx = 0;
});

// Mouse/Touch controls
function handlePointer(e) {
    if (!isPlaying) return;
    const bounds = canvas.getBoundingClientRect();
    player.targetX = e.clientX - bounds.left;
    player.isFollowingTarget = true;
}
canvas.addEventListener('pointerdown', handlePointer);
canvas.addEventListener('pointermove', e => {
    if (e.pointerType === 'touch' || e.buttons === 1) handlePointer(e);
});

// --- Particle System ---
class Particle {
    constructor(x, y, color) {
        this.x = x;
        this.y = y;
        this.color = color;
        this.size = Math.random() * 4 + 2;
        this.vx = (Math.random() - 0.5) * 10;
        this.vy = (Math.random() - 0.5) * 10 - 2;
        this.life = 1.0;
        this.decay = Math.random() * 0.02 + 0.02;
    }
    update() {
        this.vy += gravity;
        this.x += this.vx;
        this.y += this.vy;
        this.life -= this.decay;
    }
    draw(ctx) {
        ctx.save();
        ctx.globalAlpha = this.life;
        ctx.fillStyle = this.color;
        ctx.shadowBlur = 10;
        ctx.shadowColor = this.color;
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }
}

const MAX_PARTICLES = 240;

function createExplosion(x, y, color, count = 15) {
    const availableSlots = Math.max(0, MAX_PARTICLES - particles.length);
    const particlesToCreate = Math.min(count, availableSlots);

    for (let i = 0; i < particlesToCreate; i++) {
        particles.push(new Particle(x, y, color));
    }
}

// --- Item Logic ---
class Item {
    constructor() {
        // Roll for type based on chance
        const totalWeight = DOMAIN_TYPES.reduce((sum, type) => sum + type.chance, 0);
        let roll = Math.random() * totalWeight;
        this.data = DOMAIN_TYPES[DOMAIN_TYPES.length - 1];

        for (const type of DOMAIN_TYPES) {
            roll -= type.chance;
            if (roll < 0) {
                this.data = type;
                break;
            }
        }

        this.id = `domain-${++itemSequence}`;
        this.width = Math.min(160, Math.max(110, canvas.width - 24));
        this.height = 40;
        this.x = Math.random() * Math.max(0, canvas.width - this.width);
        this.y = -60;
        
        this.vy = 0;
        
        // Wobble effect
        this.wobblePhase = Math.random() * Math.PI * 2;
        this.wobbleSpeed = 0.03;
        this.baseX = this.x;
    }

    update() {
        this.vy = 1.75 * difficultyBaseMultiplier * difficultyRampMultiplier;
        this.y += this.vy;
        this.x = this.baseX + Math.sin(frameCount * this.wobbleSpeed + this.wobblePhase) * 15;
    }

    draw(ctx) {
        ctx.save();
        // Glow effect
        ctx.shadowBlur = 15;
        ctx.shadowColor = this.data.color;
        
        // Background
        ctx.fillStyle = `rgba(10, 10, 25, 0.8)`;
        ctx.strokeStyle = this.data.color;
        ctx.lineWidth = 2;
        
        ctx.beginPath();
        ctx.roundRect(this.x, this.y, this.width, this.height, 8);
        ctx.fill();
        ctx.stroke();

        // Text
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 14px "Space Grotesk"';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(this.data.name, this.x + this.width/2, this.y + this.height/2, this.width - 12);
        
        // Value indicator
        if (this.data.type !== 'danger') {
            ctx.fillStyle = this.data.color;
            ctx.font = '10px "Space Grotesk"';
            ctx.fillText(`$${(this.data.points/1000).toFixed(1)}k`, this.x + this.width/2, this.y + this.height + 12);
        }

        ctx.restore();
    }
}

// --- Player Drawing ---
function drawPlayer(ctx) {
    ctx.save();
    // Tilt effect based on velocity
    let tilt = player.vx * 0.05;
    ctx.translate(player.x, player.y + player.height);
    ctx.rotate(tilt);
    ctx.translate(-player.x, -(player.y + player.height));

    // Suit Body
    ctx.fillStyle = '#1e293b'; // Dark blue suit
    ctx.beginPath();
    ctx.roundRect(player.x - 20, player.y + 30, 40, 60, 5);
    ctx.fill();

    // Tie
    ctx.fillStyle = '#ff0055'; // Neon red tie
    ctx.beginPath();
    ctx.moveTo(player.x - 5, player.y + 30);
    ctx.lineTo(player.x + 5, player.y + 30);
    ctx.lineTo(player.x, player.y + 60);
    ctx.fill();

    // Head
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(player.x, player.y + 15, 18, 0, Math.PI*2);
    ctx.fill();

    // VR/Crypto Glasses (Cyberpunk vibe)
    ctx.fillStyle = '#00f3ff';
    ctx.shadowBlur = 10;
    ctx.shadowColor = '#00f3ff';
    ctx.fillRect(player.x - 15, player.y + 8, 30, 8);
    ctx.shadowBlur = 0;

    // The Portfolio Briefcase (Floating slightly)
    let floatY = Math.sin(frameCount * 0.1) * 5;
    ctx.fillStyle = '#b026ff'; // Purple briefcase
    ctx.shadowBlur = 15;
    ctx.shadowColor = '#b026ff';
    ctx.beginPath();
    ctx.roundRect(player.x + 15, player.y + 40 + floatY, 35, 25, 4);
    ctx.fill();
    
    // Briefcase handle
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(player.x + 32, player.y + 40 + floatY, 6, Math.PI, 0);
    ctx.stroke();

    // Doma Logo on briefcase
    if (domaLogo.complete) {
        ctx.save();
        ctx.beginPath();
        // Create a clipping path to make the logo round
        ctx.arc(player.x + 32, player.y + 52 + floatY, 8, 0, Math.PI * 2);
        ctx.clip();
        // Draw the image
        ctx.drawImage(domaLogo, player.x + 24, player.y + 44 + floatY, 16, 16);
        ctx.restore();
        
        // Add a subtle border around the round logo
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(player.x + 32, player.y + 52 + floatY, 8, 0, Math.PI * 2);
        ctx.stroke();
    } else {
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 14px Arial';
        ctx.textAlign = 'center';
        ctx.fillText('D', player.x + 32, player.y + 57 + floatY);
    }

    ctx.restore();
}

// --- Game Loop ---
function update() {
    if (!isPlaying) return;

    // Physics Update
    if (player.isFollowingTarget) {
        // Move towards pointer
        let dist = player.targetX - player.x;
        player.vx += dist * 0.05;
    } else {
        // Keyboard movement
        if (keys.ArrowLeft || keys.a) player.vx -= player.speed;
        if (keys.ArrowRight || keys.d) player.vx += player.speed;
    }

    // Apply friction
    player.vx *= player.friction;
    player.x += player.vx;

    // Bounds
    if (player.x < 30) { player.x = 30; player.vx = 0; }
    if (player.x > canvas.width - 30) { player.x = canvas.width - 30; player.vx = 0; }

    if (difficultyRampMultiplier < 1.6) {
        difficultyRampMultiplier += 0.00008;
    }

    // ДИСТАНЦИОННЫЙ СПАВН:
    // Спавним новый предмет, только если список пуст ИЛИ последний предмет отлетел на minDistance
    let canSpawn = false;
    if (items.length === 0) {
        canSpawn = true;
    } else {
        let lastItem = items[items.length - 1];
        if (lastItem.y > minDistanceBetweenItems) {
            canSpawn = true;
        }
    }

    if (canSpawn) {
        items.push(new Item());
    }

    // Build the player hitbox once per frame instead of once per item.
    const playerHitbox = {
        x: player.x - 25,
        y: player.y,
        width: 50,
        height: 90
    };

    // Update Items & Collisions
    for (let i = items.length - 1; i >= 0; i--) {
        let item = items[i];
        item.update();

        // Collision Check (AABB)
        if (item.x < playerHitbox.x + playerHitbox.width &&
            item.x + item.width > playerHitbox.x &&
            item.y < playerHitbox.y + playerHitbox.height &&
            item.y + item.height > playerHitbox.y) {
            
            // Hit!
            createExplosion(item.x + item.width/2, item.y + item.height/2, item.data.color, 30);
            
            if (item.data.type === 'danger') {
                breakCombo();
                lives--;
                sessionStats.hazardsHit++;
                recordGameEvent('hazard_hit', { itemId: item.id, domain: item.data.name });
                updateUI();
                if (lives <= 0) {
                    gameOver();
                    return;
                }
            } else {
                updateCombo();
                score += item.data.points * comboMultiplier;
                sessionStats.collected++;
                recordGameEvent('domain_collected', { itemId: item.id, domain: item.data.name, basePoints: item.data.points, combo: comboCount, multiplier: comboMultiplier, points: item.data.points * comboMultiplier });
                scoreEl.style.transform = 'scale(1.5)';
                setTimeout(() => scoreEl.style.transform = 'scale(1)', 100);
                updateUI();
            }
            
            items.splice(i, 1);
            continue;
        }

        // Remove off-screen
        if (item.y > canvas.height + 100) {
            if (item.data.type !== 'danger') {
                breakCombo();
                lives--;
                sessionStats.missed++;
                recordGameEvent('domain_missed', { itemId: item.id, domain: item.data.name });
                updateUI();
                if (lives <= 0) {
                    gameOver();
                    return;
                }
            } else {
                sessionStats.hazardsAvoided++;
                recordGameEvent('hazard_avoided', { itemId: item.id, domain: item.data.name });
            }
            items.splice(i, 1);
        }
    }

    // Update Particles
    for (let i = particles.length - 1; i >= 0; i--) {
        particles[i].update();
        if (particles[i].life <= 0) {
            particles.splice(i, 1);
        }
    }

    draw();
    frameCount++;
    // Publish live observations at 10 Hz so event-driven agents do not read stale state.
    if (frameCount % 6 === 0) publishAgentState();
    animationId = requestAnimationFrame(update);
}

function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    
    items.forEach(item => item.draw(ctx));
    drawPlayer(ctx);
    particles.forEach(p => p.draw(ctx));
}

// --- Game Flow ---
function updateUI() {
    // Format score with commas
    scoreEl.innerText = '
    
    let hearts = '';
    for(let i=0; i<3; i++) {
        hearts += i < lives ? '⚡' : '🌑';
    }
    livesEl.innerText = hearts;
    publishAgentState();
}

function startGame() {
    score = 0;
    lives = 3;
    comboCount = 0;
    comboMultiplier = 1;
    recordDailyPlay();
    items = [];
    particles = [];
    frameCount = 0;
    itemSequence = 0;
    sessionStats.collected = 0;
    sessionStats.missed = 0;
    sessionStats.hazardsHit = 0;
    sessionStats.hazardsAvoided = 0;
    sessionStartedAt = performance.now();
    sessionEndedAt = 0;
    pausedAt = 0;
    totalPausedMs = 0;
    isPaused = false;
    difficultyBaseMultiplier = selectedSpeedMultiplier;
    difficultyRampMultiplier = 1.0;
    minDistanceBetweenItems = 350;
    player.x = canvas.width / 2;
    player.vx = 0;
    player.targetX = player.x;

    pauseScreen.classList.remove('active');
    pauseBtn.textContent = 'PAUSE';
    pauseBtn.disabled = false;
    pauseBtn.hidden = false;
    startScreen.classList.remove('active');
    gameOverScreen.classList.remove('active');
    isPlaying = true;
    recordGameEvent('round_started', { speed: selectedSpeedMultiplier });
    window.trackDomaEvent?.('game_round_started');
    updateUI();
    update();
}

function gameOver() {
    isPlaying = false;
    isPaused = false;
    sessionEndedAt = performance.now();
    cancelAnimationFrame(animationId);
    finalScoreEl.innerText = '$' + Math.max(0, score).toLocaleString();
    pauseScreen.classList.remove('active');
    gameOverScreen.classList.add('active');
    pauseBtn.disabled = true;
    pauseBtn.hidden = true;
    pauseBtn.textContent = 'PAUSE';
    releaseAgentControls();
    recordGameEvent('round_ended', { score, lives });
    publishAgentState();
    window.trackDomaEvent?.('game_round_completed', { duration_ms: getElapsedMs() });
    // Always offer to save the completed run, including a zero-point result.
    // The leaderboard accepts non-negative scores and keeps each nickname's best score.
    setTimeout(() => openLeaderboard(true), 450);
}

function showMainMenu() {
    if (sessionStartedAt && !sessionEndedAt) sessionEndedAt = isPaused ? pausedAt : performance.now();
    isPlaying = false;
    isPaused = false;
    cancelAnimationFrame(animationId);
    pauseScreen.classList.remove('active');
    pauseBtn.disabled = true;
    pauseBtn.hidden = true;
    pauseBtn.textContent = 'PAUSE';
    startScreen.classList.add('active');
    gameOverScreen.classList.remove('active');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawPlayer(ctx);
    releaseAgentControls();
    recordGameEvent('returned_to_menu');
    publishAgentState();
}

// Browser-agent helpers expose observable game state and normal player controls only.
function getElapsedMs() {
    if (!sessionStartedAt) return 0;
    const stopAt = isPlaying ? performance.now() : (isPaused ? pausedAt : (sessionEndedAt || performance.now()));
    return Math.max(0, Math.round(stopAt - sessionStartedAt - totalPausedMs));
}

function recordGameEvent(type, details = {}) {
    lastEvent = { type, ...details, elapsedMs: getElapsedMs(), timestamp: new Date().toISOString() };
}

function getAgentGameState() {
    return {
        schemaVersion: 1,
        sequence: stateSequence,
        observedAt: new Date().toISOString(),
        status: isPlaying ? 'playing' : (isPaused ? 'paused' : (gameOverScreen.classList.contains('active') ? 'game_over' : 'menu')),
        score,
        scoreType: 'virtual_game_points',
        lives,
        startingLives: 3,
        speed: selectedSpeedMultiplier,
        elapsedMs: getElapsedMs(),
        frame: frameCount,
        stats: { ...sessionStats },
        lastEvent: { ...lastEvent },
        player: { x: Math.round(player.x), y: Math.round(player.y), targetX: Math.round(player.targetX), canvasWidth: canvas.width, canvasHeight: canvas.height },
        visibleItems: items.map(item => {
            const distanceToPlayer = Math.round(player.y - (item.y + item.height));
            return {
                id: item.id,
                name: item.data.name,
                type: item.data.type,
                points: item.data.points,
                x: Math.round(item.x),
                centerX: Math.round(item.x + item.width / 2),
                y: Math.round(item.y),
                width: item.width,
                height: item.height,
                horizontalDistanceToPlayer: Math.round(Math.abs((item.x + item.width / 2) - player.x)),
                distanceToPlayer,
                estimatedTimeToPlayerMs: item.vy > 0 && distanceToPlayer > 0
                    ? Math.round((distanceToPlayer / item.vy) * (1000 / 60))
                    : null
            };
        })
    };
}

function publishAgentState() {
    stateSequence++;
    const state = getAgentGameState();
    if (agentGameStatus) {
        agentGameStatus.textContent = `Game status: ${state.status.replace('_', ' ')}. Virtual score: ${state.score}. Lives: ${state.lives} of 3. Speed: x${state.speed}. Elapsed: ${Math.floor(state.elapsedMs / 1000)} seconds.`;
    }
    window.dispatchEvent(new CustomEvent('domacatcher:statechange', { detail: state }));
}

function pauseGame() {
    if (!isPlaying) return false;
    isPlaying = false;
    isPaused = true;
    pausedAt = performance.now();
    cancelAnimationFrame(animationId);
    releaseAgentControls();
    pauseScreen.classList.add('active');
    pauseBtn.textContent = 'RESUME';
    pauseBtn.disabled = false;
    recordGameEvent('round_paused');
    publishAgentState();
    return true;
}

function resumeGame() {
    if (!isPaused) return false;
    totalPausedMs += performance.now() - pausedAt;
    pausedAt = 0;
    isPaused = false;
    isPlaying = true;
    pauseScreen.classList.remove('active');
    pauseBtn.textContent = 'PAUSE';
    pauseBtn.disabled = false;
    recordGameEvent('round_resumed');
    publishAgentState();
    update();
    return true;
}

function agentMove(direction, durationMs = 350) {
    if (!isPlaying || (direction !== 'left' && direction !== 'right')) return false;
    releaseAgentControls();
    player.vx = 0;
    keys[direction === 'left' ? 'ArrowLeft' : 'ArrowRight'] = true;
    const duration = Number.isFinite(durationMs) ? Math.min(1200, Math.max(50, durationMs)) : 350;
    agentControlTimeout = setTimeout(releaseAgentControls, duration);
    return true;
}

function agentMoveTo(x, durationMs = 350) {
    if (!isPlaying || !Number.isFinite(x)) return false;
    releaseAgentControls();
    player.vx = 0;
    player.targetX = Math.max(30, Math.min(canvas.width - 30, x));
    player.isFollowingTarget = true;
    const duration = Number.isFinite(durationMs) ? Math.min(1200, Math.max(50, durationMs)) : 350;
    agentControlTimeout = setTimeout(releaseAgentControls, duration);
    return true;
}

// Agent controls remain explicit: browser agents use move/moveTo only.
function agentSelectSpeed(speed) {
    if (isPlaying || isPaused || !Number.isInteger(speed) || speed < 1 || speed > 5) return false;
    const button = document.querySelector(`.diff-btn[data-mult="${speed}"]`);
    if (!button) return false;
    button.click();
    return selectedSpeedMultiplier === speed;
}

function trackAgentApiUsage(method) {
    if (typeof window.trackDomaBrowserApiEvent === 'function') {
        window.trackDomaBrowserApiEvent(method);
    }
}

Object.defineProperty(window, 'DOMACatcherAgent', {
    configurable: false,
    enumerable: true,
    writable: false,
    value: Object.freeze({
        getState: getAgentGameState,
        getCapabilities: () => ({
            schemaVersion: 1,
            observationEvent: 'domacatcher:statechange',
            observationFrequencyHz: 10,
            controls: ['setSpeed', 'start', 'restart', 'pause', 'resume', 'move', 'moveTo', 'release'],
            safety: ['Read-only observations', 'Agent movement is explicit and time-bounded', 'No score or lives modification']
        }),
        start: () => { trackAgentApiUsage('start'); if (isPlaying || isPaused) return false; startGame(); return true; },
        restart: () => { trackAgentApiUsage('restart'); startGame(); return true; },
        setSpeed: (speed) => { trackAgentApiUsage('setSpeed'); return agentSelectSpeed(speed); },
        pause: () => { trackAgentApiUsage('pause'); return pauseGame(); },
        resume: () => { trackAgentApiUsage('resume'); return resumeGame(); },
        move: (direction, durationMs) => { trackAgentApiUsage('move'); return agentMove(direction, durationMs); },
        moveTo: (x, durationMs) => { trackAgentApiUsage('moveTo'); return agentMoveTo(x, durationMs); },
        release: () => { trackAgentApiUsage('release'); return releaseAgentControls(); }
    })
});

// Events
startBtn.addEventListener('click', startGame);
restartBtn.addEventListener('click', startGame);
backToMenuBtn.addEventListener('click', showMainMenu);
let menuPausedRound = false;
const gameMenuScreen = document.getElementById('gameMenuScreen');
const closeGameMenuBtn = document.getElementById('closeGameMenuBtn');
function openGameMenu() {
    menuPausedRound = isPlaying && !isPaused;
    if (menuPausedRound) pauseGame();
    window.trackDomaEvent?.('game_menu_opened');
    gameMenuScreen?.classList.add('active');
    gameMenuScreen?.setAttribute('aria-hidden', 'false');
    closeGameMenuBtn?.focus();
}
function closeGameMenu() {
    gameMenuScreen?.classList.remove('active');
    gameMenuScreen?.setAttribute('aria-hidden', 'true');
    if (menuPausedRound && isPaused) resumeGame();
    menuPausedRound = false;
    ingameMenuBtn?.focus();
}
ingameMenuBtn?.addEventListener('click', openGameMenu);
closeGameMenuBtn?.addEventListener('click', closeGameMenu);
gameMenuScreen?.addEventListener('click', event => {
    if (event.target === gameMenuScreen) closeGameMenu();
});
document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && gameMenuScreen?.classList.contains('active')) closeGameMenu();
});
const leaderboardEndpoint = '/api/leaderboard';
const leaderboardScreen = document.getElementById('leaderboardScreen');
const leaderboardList = document.getElementById('leaderboardList');
const leaderboardStatus = document.getElementById('leaderboardStatus');
const recordPrompt = document.getElementById('recordPrompt');
const recordForm = document.getElementById('recordForm');
let pendingRecordScore = 0;
async function loadLeaderboard() {
    leaderboardStatus.textContent = 'Loading scores…';
    try {
        const response = await fetch(leaderboardEndpoint, { method: 'GET' });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const data = await response.json();
        const rows = Array.isArray(data.leaderboard) ? data.leaderboard : [];
        leaderboardList.replaceChildren();
        if (!rows.length) {
            const li = document.createElement('li');
            li.className = 'leaderboard-empty';
            li.textContent = 'No records yet. Be the first!';
            leaderboardList.appendChild(li);
        } else {
            rows.forEach((row, index) => {
                const li = document.createElement('li');
                const name = document.createElement('span');
                name.textContent = row.nickname;
                const value = document.createElement('strong');
                value.className = 'leaderboard-score';
                value.textContent = '$' + Number(row.score).toLocaleString();
                li.append(name, value);
                leaderboardList.appendChild(li);
            });
        }
        leaderboardStatus.textContent = 'Top 50 players · shared leaderboard';
    } catch (error) {
        leaderboardStatus.textContent = 'Could not load leaderboard. Check your connection and try again.';
        leaderboardList.replaceChildren();
    }
}
function openLeaderboard(showPrompt = false) {
    window.trackDomaEvent?.('leaderboard_opened');
    gameMenuScreen?.classList.remove('active');
    gameMenuScreen?.setAttribute('aria-hidden', 'true');
    leaderboardScreen.classList.add('active');
    leaderboardScreen.setAttribute('aria-hidden', 'false');
    recordPrompt.hidden = !showPrompt;
    if (showPrompt) {
        pendingRecordScore = Math.max(0, Math.floor(score));
        document.getElementById('recordPromptText').textContent = 'Your portfolio reached $' + pendingRecordScore.toLocaleString() + '. Add a nickname to submit your record.';
        document.getElementById('recordNickname').focus();
    }
    loadLeaderboard();
}
function closeLeaderboard() {
    leaderboardScreen.classList.remove('active');
    leaderboardScreen.setAttribute('aria-hidden', 'true');
    recordPrompt.hidden = true;
    if (gameOverScreen.classList.contains('active')) {
        const home = document.getElementById('backToMenuBtn');
        if (home) home.focus();
    } else {
        if (leaderboardReturnFocus && leaderboardReturnFocus.isConnected) {
            leaderboardReturnFocus.focus();
        } else {
            ingameMenuBtn?.focus();
        }
    }
}
let leaderboardReturnFocus = ingameMenuBtn;
function openLeaderboardFrom(trigger) {
    if (trigger instanceof HTMLElement) leaderboardReturnFocus = trigger;
    openLeaderboard(false);
}
quickLeaderboardBtn.addEventListener('click', event => openLeaderboardFrom(event.currentTarget));
document.getElementById('closeLeaderboardBtn').addEventListener('click', closeLeaderboard);
document.getElementById('skipRecordBtn').addEventListener('click', () => { recordPrompt.hidden = true; });
document.getElementById('leaderboardRefreshBtn').addEventListener('click', loadLeaderboard);
leaderboardScreen.addEventListener('click', event => { if (event.target === leaderboardScreen) closeLeaderboard(); });
recordForm.addEventListener('submit', async event => {
    event.preventDefault();
    const nickname = document.getElementById('recordNickname').value.trim();
    const submit = recordForm.querySelector('button[type="submit"]');
    submit.disabled = true;
    submit.textContent = 'SAVING…';
    leaderboardStatus.textContent = 'Submitting your score…';
    try {
        const response = await fetch(leaderboardEndpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ nickname, score: pendingRecordScore })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Could not save record');
        recordPrompt.hidden = true;
        leaderboardStatus.textContent = 'Record saved! Your best score for this nickname is on the leaderboard.';
        await loadLeaderboard();
    } catch (error) {
        leaderboardStatus.textContent = error.message || 'Could not save record. Please try again.';
    } finally {
        submit.disabled = false;
        submit.textContent = 'SAVE RECORD';
    }
});
document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && leaderboardScreen.classList.contains('active')) closeLeaderboard();
});



pauseBtn.addEventListener('click', () => {
    if (isPaused) resumeGame();
    else pauseGame();
});
resumeBtn.addEventListener('click', resumeGame);
pauseMenuBtn.addEventListener('click', showMainMenu);
document.addEventListener('visibilitychange', () => {
    if (document.hidden && isPlaying) pauseGame();
});

// Initial Draw to show player behind overlay
drawPlayer(ctx);
 + bestScore.toLocaleString();
    if (bestScoreValueEl) bestScoreValueEl.textContent = '

// Physics & Objects
const gravity = 0.15;
let particles = [];
let items = [];

// Load Logo Image
const domaLogo = new Image();
domaLogo.src = 'logo.jpg';

// The Player (Portfolio/Character)
const player = {
    x: canvas.width / 2,
    y: canvas.height - 120,
    width: 80,
    height: 90,
    vx: 0,
    speed: 1.2, // Acceleration
    friction: 0.85, // Smooth sliding
    targetX: canvas.width / 2, // For touch/mouse follow
    isFollowingTarget: false
};

// Keep the player inside the visible play area when the screen changes size.
window.addEventListener('resize', () => {
    player.y = canvas.height - 120;
    player.x = Math.max(30, Math.min(canvas.width - 30, player.x));
    player.targetX = Math.max(30, Math.min(canvas.width - 30, player.targetX));
});

// Domain Database
import { DOMAIN_TYPES } from './domain-catalog.js';

// Controls
const keys = { ArrowLeft: false, ArrowRight: false, a: false, d: false };
let agentControlTimeout = null;

function releaseAgentControls() {
    for (const key of Object.keys(keys)) keys[key] = false;
    player.isFollowingTarget = false;
    if (agentControlTimeout !== null) {
        clearTimeout(agentControlTimeout);
        agentControlTimeout = null;
    }
}

window.addEventListener('keydown', e => {
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (Object.prototype.hasOwnProperty.call(keys, key)) {
        keys[key] = true;
        if (isPlaying && (key === 'ArrowLeft' || key === 'ArrowRight')) e.preventDefault();
    }
    player.isFollowingTarget = false;
});
window.addEventListener('keyup', e => {
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (Object.prototype.hasOwnProperty.call(keys, key)) keys[key] = false;
});

// Prevent stuck movement if the browser loses focus while a key is held.
window.addEventListener('blur', () => {
    releaseAgentControls();
    player.vx = 0;
});

// Mouse/Touch controls
function handlePointer(e) {
    if (!isPlaying) return;
    const bounds = canvas.getBoundingClientRect();
    player.targetX = e.clientX - bounds.left;
    player.isFollowingTarget = true;
}
canvas.addEventListener('pointerdown', handlePointer);
canvas.addEventListener('pointermove', e => {
    if (e.pointerType === 'touch' || e.buttons === 1) handlePointer(e);
});

// --- Particle System ---
class Particle {
    constructor(x, y, color) {
        this.x = x;
        this.y = y;
        this.color = color;
        this.size = Math.random() * 4 + 2;
        this.vx = (Math.random() - 0.5) * 10;
        this.vy = (Math.random() - 0.5) * 10 - 2;
        this.life = 1.0;
        this.decay = Math.random() * 0.02 + 0.02;
    }
    update() {
        this.vy += gravity;
        this.x += this.vx;
        this.y += this.vy;
        this.life -= this.decay;
    }
    draw(ctx) {
        ctx.save();
        ctx.globalAlpha = this.life;
        ctx.fillStyle = this.color;
        ctx.shadowBlur = 10;
        ctx.shadowColor = this.color;
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }
}

const MAX_PARTICLES = 240;

function createExplosion(x, y, color, count = 15) {
    const availableSlots = Math.max(0, MAX_PARTICLES - particles.length);
    const particlesToCreate = Math.min(count, availableSlots);

    for (let i = 0; i < particlesToCreate; i++) {
        particles.push(new Particle(x, y, color));
    }
}

// --- Item Logic ---
class Item {
    constructor() {
        // Roll for type based on chance
        const totalWeight = DOMAIN_TYPES.reduce((sum, type) => sum + type.chance, 0);
        let roll = Math.random() * totalWeight;
        this.data = DOMAIN_TYPES[DOMAIN_TYPES.length - 1];

        for (const type of DOMAIN_TYPES) {
            roll -= type.chance;
            if (roll < 0) {
                this.data = type;
                break;
            }
        }

        this.id = `domain-${++itemSequence}`;
        this.width = Math.min(160, Math.max(110, canvas.width - 24));
        this.height = 40;
        this.x = Math.random() * Math.max(0, canvas.width - this.width);
        this.y = -60;
        
        this.vy = 0;
        
        // Wobble effect
        this.wobblePhase = Math.random() * Math.PI * 2;
        this.wobbleSpeed = 0.03;
        this.baseX = this.x;
    }

    update() {
        this.vy = 1.75 * difficultyBaseMultiplier * difficultyRampMultiplier;
        this.y += this.vy;
        this.x = this.baseX + Math.sin(frameCount * this.wobbleSpeed + this.wobblePhase) * 15;
    }

    draw(ctx) {
        ctx.save();
        // Glow effect
        ctx.shadowBlur = 15;
        ctx.shadowColor = this.data.color;
        
        // Background
        ctx.fillStyle = `rgba(10, 10, 25, 0.8)`;
        ctx.strokeStyle = this.data.color;
        ctx.lineWidth = 2;
        
        ctx.beginPath();
        ctx.roundRect(this.x, this.y, this.width, this.height, 8);
        ctx.fill();
        ctx.stroke();

        // Text
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 14px "Space Grotesk"';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(this.data.name, this.x + this.width/2, this.y + this.height/2, this.width - 12);
        
        // Value indicator
        if (this.data.type !== 'danger') {
            ctx.fillStyle = this.data.color;
            ctx.font = '10px "Space Grotesk"';
            ctx.fillText(`$${(this.data.points/1000).toFixed(1)}k`, this.x + this.width/2, this.y + this.height + 12);
        }

        ctx.restore();
    }
}

// --- Player Drawing ---
function drawPlayer(ctx) {
    ctx.save();
    // Tilt effect based on velocity
    let tilt = player.vx * 0.05;
    ctx.translate(player.x, player.y + player.height);
    ctx.rotate(tilt);
    ctx.translate(-player.x, -(player.y + player.height));

    // Suit Body
    ctx.fillStyle = '#1e293b'; // Dark blue suit
    ctx.beginPath();
    ctx.roundRect(player.x - 20, player.y + 30, 40, 60, 5);
    ctx.fill();

    // Tie
    ctx.fillStyle = '#ff0055'; // Neon red tie
    ctx.beginPath();
    ctx.moveTo(player.x - 5, player.y + 30);
    ctx.lineTo(player.x + 5, player.y + 30);
    ctx.lineTo(player.x, player.y + 60);
    ctx.fill();

    // Head
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(player.x, player.y + 15, 18, 0, Math.PI*2);
    ctx.fill();

    // VR/Crypto Glasses (Cyberpunk vibe)
    ctx.fillStyle = '#00f3ff';
    ctx.shadowBlur = 10;
    ctx.shadowColor = '#00f3ff';
    ctx.fillRect(player.x - 15, player.y + 8, 30, 8);
    ctx.shadowBlur = 0;

    // The Portfolio Briefcase (Floating slightly)
    let floatY = Math.sin(frameCount * 0.1) * 5;
    ctx.fillStyle = '#b026ff'; // Purple briefcase
    ctx.shadowBlur = 15;
    ctx.shadowColor = '#b026ff';
    ctx.beginPath();
    ctx.roundRect(player.x + 15, player.y + 40 + floatY, 35, 25, 4);
    ctx.fill();
    
    // Briefcase handle
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(player.x + 32, player.y + 40 + floatY, 6, Math.PI, 0);
    ctx.stroke();

    // Doma Logo on briefcase
    if (domaLogo.complete) {
        ctx.save();
        ctx.beginPath();
        // Create a clipping path to make the logo round
        ctx.arc(player.x + 32, player.y + 52 + floatY, 8, 0, Math.PI * 2);
        ctx.clip();
        // Draw the image
        ctx.drawImage(domaLogo, player.x + 24, player.y + 44 + floatY, 16, 16);
        ctx.restore();
        
        // Add a subtle border around the round logo
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(player.x + 32, player.y + 52 + floatY, 8, 0, Math.PI * 2);
        ctx.stroke();
    } else {
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 14px Arial';
        ctx.textAlign = 'center';
        ctx.fillText('D', player.x + 32, player.y + 57 + floatY);
    }

    ctx.restore();
}

// --- Game Loop ---
function update() {
    if (!isPlaying) return;

    // Physics Update
    if (player.isFollowingTarget) {
        // Move towards pointer
        let dist = player.targetX - player.x;
        player.vx += dist * 0.05;
    } else {
        // Keyboard movement
        if (keys.ArrowLeft || keys.a) player.vx -= player.speed;
        if (keys.ArrowRight || keys.d) player.vx += player.speed;
    }

    // Apply friction
    player.vx *= player.friction;
    player.x += player.vx;

    // Bounds
    if (player.x < 30) { player.x = 30; player.vx = 0; }
    if (player.x > canvas.width - 30) { player.x = canvas.width - 30; player.vx = 0; }

    if (difficultyRampMultiplier < 1.6) {
        difficultyRampMultiplier += 0.00008;
    }

    // ДИСТАНЦИОННЫЙ СПАВН:
    // Спавним новый предмет, только если список пуст ИЛИ последний предмет отлетел на minDistance
    let canSpawn = false;
    if (items.length === 0) {
        canSpawn = true;
    } else {
        let lastItem = items[items.length - 1];
        if (lastItem.y > minDistanceBetweenItems) {
            canSpawn = true;
        }
    }

    if (canSpawn) {
        items.push(new Item());
    }

    // Build the player hitbox once per frame instead of once per item.
    const playerHitbox = {
        x: player.x - 25,
        y: player.y,
        width: 50,
        height: 90
    };

    // Update Items & Collisions
    for (let i = items.length - 1; i >= 0; i--) {
        let item = items[i];
        item.update();

        // Collision Check (AABB)
        if (item.x < playerHitbox.x + playerHitbox.width &&
            item.x + item.width > playerHitbox.x &&
            item.y < playerHitbox.y + playerHitbox.height &&
            item.y + item.height > playerHitbox.y) {
            
            // Hit!
            createExplosion(item.x + item.width/2, item.y + item.height/2, item.data.color, 30);
            
            if (item.data.type === 'danger') {
                lives--;
                sessionStats.hazardsHit++;
                recordGameEvent('hazard_hit', { itemId: item.id, domain: item.data.name });
                updateUI();
                if (lives <= 0) {
                    gameOver();
                    return;
                }
            } else {
                score += item.data.points;
                sessionStats.collected++;
                recordGameEvent('domain_collected', { itemId: item.id, domain: item.data.name, points: item.data.points });
                scoreEl.style.transform = 'scale(1.5)';
                setTimeout(() => scoreEl.style.transform = 'scale(1)', 100);
                updateUI();
            }
            
            items.splice(i, 1);
            continue;
        }

        // Remove off-screen
        if (item.y > canvas.height + 100) {
            if (item.data.type !== 'danger') {
                lives--;
                sessionStats.missed++;
                recordGameEvent('domain_missed', { itemId: item.id, domain: item.data.name });
                updateUI();
                if (lives <= 0) {
                    gameOver();
                    return;
                }
            } else {
                sessionStats.hazardsAvoided++;
                recordGameEvent('hazard_avoided', { itemId: item.id, domain: item.data.name });
            }
            items.splice(i, 1);
        }
    }

    // Update Particles
    for (let i = particles.length - 1; i >= 0; i--) {
        particles[i].update();
        if (particles[i].life <= 0) {
            particles.splice(i, 1);
        }
    }

    draw();
    frameCount++;
    // Publish live observations at 10 Hz so event-driven agents do not read stale state.
    if (frameCount % 6 === 0) publishAgentState();
    animationId = requestAnimationFrame(update);
}

function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    
    items.forEach(item => item.draw(ctx));
    drawPlayer(ctx);
    particles.forEach(p => p.draw(ctx));
}

// --- Game Flow ---
function updateUI() {
    // Format score with commas
    scoreEl.innerText = '$' + Math.max(0, score).toLocaleString();
    
    let hearts = '';
    for(let i=0; i<3; i++) {
        hearts += i < lives ? '⚡' : '🌑';
    }
    livesEl.innerText = hearts;
    publishAgentState();
}

function startGame() {
    score = 0;
    lives = 3;
    items = [];
    particles = [];
    frameCount = 0;
    itemSequence = 0;
    sessionStats.collected = 0;
    sessionStats.missed = 0;
    sessionStats.hazardsHit = 0;
    sessionStats.hazardsAvoided = 0;
    sessionStartedAt = performance.now();
    sessionEndedAt = 0;
    pausedAt = 0;
    totalPausedMs = 0;
    isPaused = false;
    difficultyBaseMultiplier = selectedSpeedMultiplier;
    difficultyRampMultiplier = 1.0;
    minDistanceBetweenItems = 350;
    player.x = canvas.width / 2;
    player.vx = 0;
    player.targetX = player.x;

    pauseScreen.classList.remove('active');
    pauseBtn.textContent = 'PAUSE';
    pauseBtn.disabled = false;
    pauseBtn.hidden = false;
    startScreen.classList.remove('active');
    gameOverScreen.classList.remove('active');
    isPlaying = true;
    recordGameEvent('round_started', { speed: selectedSpeedMultiplier });
    window.trackDomaEvent?.('game_round_started');
    updateUI();
    update();
}

function gameOver() {
    isPlaying = false;
    isPaused = false;
    sessionEndedAt = performance.now();
    cancelAnimationFrame(animationId);
    finalScoreEl.innerText = '$' + Math.max(0, score).toLocaleString();
    pauseScreen.classList.remove('active');
    gameOverScreen.classList.add('active');
    pauseBtn.disabled = true;
    pauseBtn.hidden = true;
    pauseBtn.textContent = 'PAUSE';
    releaseAgentControls();
    recordGameEvent('round_ended', { score, lives });
    publishAgentState();
    window.trackDomaEvent?.('game_round_completed', { duration_ms: getElapsedMs() });
    // Always offer to save the completed run, including a zero-point result.
    // The leaderboard accepts non-negative scores and keeps each nickname's best score.
    setTimeout(() => openLeaderboard(true), 450);
}

function showMainMenu() {
    if (sessionStartedAt && !sessionEndedAt) sessionEndedAt = isPaused ? pausedAt : performance.now();
    isPlaying = false;
    isPaused = false;
    cancelAnimationFrame(animationId);
    pauseScreen.classList.remove('active');
    pauseBtn.disabled = true;
    pauseBtn.hidden = true;
    pauseBtn.textContent = 'PAUSE';
    startScreen.classList.add('active');
    gameOverScreen.classList.remove('active');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawPlayer(ctx);
    releaseAgentControls();
    recordGameEvent('returned_to_menu');
    publishAgentState();
}

// Browser-agent helpers expose observable game state and normal player controls only.
function getElapsedMs() {
    if (!sessionStartedAt) return 0;
    const stopAt = isPlaying ? performance.now() : (isPaused ? pausedAt : (sessionEndedAt || performance.now()));
    return Math.max(0, Math.round(stopAt - sessionStartedAt - totalPausedMs));
}

function recordGameEvent(type, details = {}) {
    lastEvent = { type, ...details, elapsedMs: getElapsedMs(), timestamp: new Date().toISOString() };
}

function getAgentGameState() {
    return {
        schemaVersion: 1,
        sequence: stateSequence,
        observedAt: new Date().toISOString(),
        status: isPlaying ? 'playing' : (isPaused ? 'paused' : (gameOverScreen.classList.contains('active') ? 'game_over' : 'menu')),
        score,
        scoreType: 'virtual_game_points',
        lives,
        startingLives: 3,
        speed: selectedSpeedMultiplier,
        elapsedMs: getElapsedMs(),
        frame: frameCount,
        stats: { ...sessionStats },
        lastEvent: { ...lastEvent },
        player: { x: Math.round(player.x), y: Math.round(player.y), targetX: Math.round(player.targetX), canvasWidth: canvas.width, canvasHeight: canvas.height },
        visibleItems: items.map(item => {
            const distanceToPlayer = Math.round(player.y - (item.y + item.height));
            return {
                id: item.id,
                name: item.data.name,
                type: item.data.type,
                points: item.data.points,
                x: Math.round(item.x),
                centerX: Math.round(item.x + item.width / 2),
                y: Math.round(item.y),
                width: item.width,
                height: item.height,
                horizontalDistanceToPlayer: Math.round(Math.abs((item.x + item.width / 2) - player.x)),
                distanceToPlayer,
                estimatedTimeToPlayerMs: item.vy > 0 && distanceToPlayer > 0
                    ? Math.round((distanceToPlayer / item.vy) * (1000 / 60))
                    : null
            };
        })
    };
}

function publishAgentState() {
    stateSequence++;
    const state = getAgentGameState();
    if (agentGameStatus) {
        agentGameStatus.textContent = `Game status: ${state.status.replace('_', ' ')}. Virtual score: ${state.score}. Lives: ${state.lives} of 3. Speed: x${state.speed}. Elapsed: ${Math.floor(state.elapsedMs / 1000)} seconds.`;
    }
    window.dispatchEvent(new CustomEvent('domacatcher:statechange', { detail: state }));
}

function pauseGame() {
    if (!isPlaying) return false;
    isPlaying = false;
    isPaused = true;
    pausedAt = performance.now();
    cancelAnimationFrame(animationId);
    releaseAgentControls();
    pauseScreen.classList.add('active');
    pauseBtn.textContent = 'RESUME';
    pauseBtn.disabled = false;
    recordGameEvent('round_paused');
    publishAgentState();
    return true;
}

function resumeGame() {
    if (!isPaused) return false;
    totalPausedMs += performance.now() - pausedAt;
    pausedAt = 0;
    isPaused = false;
    isPlaying = true;
    pauseScreen.classList.remove('active');
    pauseBtn.textContent = 'PAUSE';
    pauseBtn.disabled = false;
    recordGameEvent('round_resumed');
    publishAgentState();
    update();
    return true;
}

function agentMove(direction, durationMs = 350) {
    if (!isPlaying || (direction !== 'left' && direction !== 'right')) return false;
    releaseAgentControls();
    player.vx = 0;
    keys[direction === 'left' ? 'ArrowLeft' : 'ArrowRight'] = true;
    const duration = Number.isFinite(durationMs) ? Math.min(1200, Math.max(50, durationMs)) : 350;
    agentControlTimeout = setTimeout(releaseAgentControls, duration);
    return true;
}

function agentMoveTo(x, durationMs = 350) {
    if (!isPlaying || !Number.isFinite(x)) return false;
    releaseAgentControls();
    player.vx = 0;
    player.targetX = Math.max(30, Math.min(canvas.width - 30, x));
    player.isFollowingTarget = true;
    const duration = Number.isFinite(durationMs) ? Math.min(1200, Math.max(50, durationMs)) : 350;
    agentControlTimeout = setTimeout(releaseAgentControls, duration);
    return true;
}

// Agent controls remain explicit: browser agents use move/moveTo only.
function agentSelectSpeed(speed) {
    if (isPlaying || isPaused || !Number.isInteger(speed) || speed < 1 || speed > 5) return false;
    const button = document.querySelector(`.diff-btn[data-mult="${speed}"]`);
    if (!button) return false;
    button.click();
    return selectedSpeedMultiplier === speed;
}

function trackAgentApiUsage(method) {
    if (typeof window.trackDomaBrowserApiEvent === 'function') {
        window.trackDomaBrowserApiEvent(method);
    }
}

Object.defineProperty(window, 'DOMACatcherAgent', {
    configurable: false,
    enumerable: true,
    writable: false,
    value: Object.freeze({
        getState: getAgentGameState,
        getCapabilities: () => ({
            schemaVersion: 1,
            observationEvent: 'domacatcher:statechange',
            observationFrequencyHz: 10,
            controls: ['setSpeed', 'start', 'restart', 'pause', 'resume', 'move', 'moveTo', 'release'],
            safety: ['Read-only observations', 'Agent movement is explicit and time-bounded', 'No score or lives modification']
        }),
        start: () => { trackAgentApiUsage('start'); if (isPlaying || isPaused) return false; startGame(); return true; },
        restart: () => { trackAgentApiUsage('restart'); startGame(); return true; },
        setSpeed: (speed) => { trackAgentApiUsage('setSpeed'); return agentSelectSpeed(speed); },
        pause: () => { trackAgentApiUsage('pause'); return pauseGame(); },
        resume: () => { trackAgentApiUsage('resume'); return resumeGame(); },
        move: (direction, durationMs) => { trackAgentApiUsage('move'); return agentMove(direction, durationMs); },
        moveTo: (x, durationMs) => { trackAgentApiUsage('moveTo'); return agentMoveTo(x, durationMs); },
        release: () => { trackAgentApiUsage('release'); return releaseAgentControls(); }
    })
});

// Events
startBtn.addEventListener('click', startGame);
restartBtn.addEventListener('click', startGame);
backToMenuBtn.addEventListener('click', showMainMenu);
let menuPausedRound = false;
const gameMenuScreen = document.getElementById('gameMenuScreen');
const closeGameMenuBtn = document.getElementById('closeGameMenuBtn');
function openGameMenu() {
    menuPausedRound = isPlaying && !isPaused;
    if (menuPausedRound) pauseGame();
    window.trackDomaEvent?.('game_menu_opened');
    gameMenuScreen?.classList.add('active');
    gameMenuScreen?.setAttribute('aria-hidden', 'false');
    closeGameMenuBtn?.focus();
}
function closeGameMenu() {
    gameMenuScreen?.classList.remove('active');
    gameMenuScreen?.setAttribute('aria-hidden', 'true');
    if (menuPausedRound && isPaused) resumeGame();
    menuPausedRound = false;
    ingameMenuBtn?.focus();
}
ingameMenuBtn?.addEventListener('click', openGameMenu);
closeGameMenuBtn?.addEventListener('click', closeGameMenu);
gameMenuScreen?.addEventListener('click', event => {
    if (event.target === gameMenuScreen) closeGameMenu();
});
document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && gameMenuScreen?.classList.contains('active')) closeGameMenu();
});
const leaderboardEndpoint = '/api/leaderboard';
const leaderboardScreen = document.getElementById('leaderboardScreen');
const leaderboardList = document.getElementById('leaderboardList');
const leaderboardStatus = document.getElementById('leaderboardStatus');
const recordPrompt = document.getElementById('recordPrompt');
const recordForm = document.getElementById('recordForm');
let pendingRecordScore = 0;
async function loadLeaderboard() {
    leaderboardStatus.textContent = 'Loading scores…';
    try {
        const response = await fetch(leaderboardEndpoint, { method: 'GET' });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const data = await response.json();
        const rows = Array.isArray(data.leaderboard) ? data.leaderboard : [];
        leaderboardList.replaceChildren();
        if (!rows.length) {
            const li = document.createElement('li');
            li.className = 'leaderboard-empty';
            li.textContent = 'No records yet. Be the first!';
            leaderboardList.appendChild(li);
        } else {
            rows.forEach((row, index) => {
                const li = document.createElement('li');
                const name = document.createElement('span');
                name.textContent = row.nickname;
                const value = document.createElement('strong');
                value.className = 'leaderboard-score';
                value.textContent = '$' + Number(row.score).toLocaleString();
                li.append(name, value);
                leaderboardList.appendChild(li);
            });
        }
        leaderboardStatus.textContent = 'Top 50 players · shared leaderboard';
    } catch (error) {
        leaderboardStatus.textContent = 'Could not load leaderboard. Check your connection and try again.';
        leaderboardList.replaceChildren();
    }
}
function openLeaderboard(showPrompt = false) {
    window.trackDomaEvent?.('leaderboard_opened');
    gameMenuScreen?.classList.remove('active');
    gameMenuScreen?.setAttribute('aria-hidden', 'true');
    leaderboardScreen.classList.add('active');
    leaderboardScreen.setAttribute('aria-hidden', 'false');
    recordPrompt.hidden = !showPrompt;
    if (showPrompt) {
        pendingRecordScore = Math.max(0, Math.floor(score));
        document.getElementById('recordPromptText').textContent = 'Your portfolio reached $' + pendingRecordScore.toLocaleString() + '. Add a nickname to submit your record.';
        document.getElementById('recordNickname').focus();
    }
    loadLeaderboard();
}
function closeLeaderboard() {
    leaderboardScreen.classList.remove('active');
    leaderboardScreen.setAttribute('aria-hidden', 'true');
    recordPrompt.hidden = true;
    if (gameOverScreen.classList.contains('active')) {
        const home = document.getElementById('backToMenuBtn');
        if (home) home.focus();
    } else {
        if (leaderboardReturnFocus && leaderboardReturnFocus.isConnected) {
            leaderboardReturnFocus.focus();
        } else {
            ingameMenuBtn?.focus();
        }
    }
}
let leaderboardReturnFocus = ingameMenuBtn;
function openLeaderboardFrom(trigger) {
    if (trigger instanceof HTMLElement) leaderboardReturnFocus = trigger;
    openLeaderboard(false);
}
quickLeaderboardBtn.addEventListener('click', event => openLeaderboardFrom(event.currentTarget));
document.getElementById('closeLeaderboardBtn').addEventListener('click', closeLeaderboard);
document.getElementById('skipRecordBtn').addEventListener('click', () => { recordPrompt.hidden = true; });
document.getElementById('leaderboardRefreshBtn').addEventListener('click', loadLeaderboard);
leaderboardScreen.addEventListener('click', event => { if (event.target === leaderboardScreen) closeLeaderboard(); });
recordForm.addEventListener('submit', async event => {
    event.preventDefault();
    const nickname = document.getElementById('recordNickname').value.trim();
    const submit = recordForm.querySelector('button[type="submit"]');
    submit.disabled = true;
    submit.textContent = 'SAVING…';
    leaderboardStatus.textContent = 'Submitting your score…';
    try {
        const response = await fetch(leaderboardEndpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ nickname, score: pendingRecordScore })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Could not save record');
        recordPrompt.hidden = true;
        leaderboardStatus.textContent = 'Record saved! Your best score for this nickname is on the leaderboard.';
        await loadLeaderboard();
    } catch (error) {
        leaderboardStatus.textContent = error.message || 'Could not save record. Please try again.';
    } finally {
        submit.disabled = false;
        submit.textContent = 'SAVE RECORD';
    }
});
document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && leaderboardScreen.classList.contains('active')) closeLeaderboard();
});



pauseBtn.addEventListener('click', () => {
    if (isPaused) resumeGame();
    else pauseGame();
});
resumeBtn.addEventListener('click', resumeGame);
pauseMenuBtn.addEventListener('click', showMainMenu);
document.addEventListener('visibilitychange', () => {
    if (document.hidden && isPlaying) pauseGame();
});

// Initial Draw to show player behind overlay
drawPlayer(ctx);
 + bestScore.toLocaleString();
    if (dailyStreakValueEl) dailyStreakValueEl.textContent = dailyStreak.count + (dailyStreak.count === 1 ? ' DAY' : ' DAYS');
    if (comboValueEl) comboValueEl.textContent = comboCount ? String(comboCount) : '—';
    if (comboMultiplierEl) comboMultiplierEl.textContent = comboCount ? 'x' + comboMultiplier + ' MULTIPLIER' : 'CATCH STREAK';
}
function recordDailyPlay() {
    const today = new Date().toISOString().slice(0, 10);
    if (dailyStreak.lastDate !== today) {
        const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
        dailyStreak.count = dailyStreak.lastDate === yesterday ? dailyStreak.count + 1 : 1;
        dailyStreak.lastDate = today;
        try { localStorage.setItem('domaCatcherDailyStreak', JSON.stringify(dailyStreak)); } catch {}
    }
    renderProgress();
}
function updateCombo() {
    comboCount += 1;
    comboMultiplier = comboCount >= 10 ? 5 : comboCount >= 6 ? 3 : comboCount >= 3 ? 2 : 1;
}
function breakCombo() {
    comboCount = 0;
    comboMultiplier = 1;
}

// Physics & Objects
const gravity = 0.15;
let particles = [];
let items = [];

// Load Logo Image
const domaLogo = new Image();
domaLogo.src = 'logo.jpg';

// The Player (Portfolio/Character)
const player = {
    x: canvas.width / 2,
    y: canvas.height - 120,
    width: 80,
    height: 90,
    vx: 0,
    speed: 1.2, // Acceleration
    friction: 0.85, // Smooth sliding
    targetX: canvas.width / 2, // For touch/mouse follow
    isFollowingTarget: false
};

// Keep the player inside the visible play area when the screen changes size.
window.addEventListener('resize', () => {
    player.y = canvas.height - 120;
    player.x = Math.max(30, Math.min(canvas.width - 30, player.x));
    player.targetX = Math.max(30, Math.min(canvas.width - 30, player.targetX));
});

// Domain Database
import { DOMAIN_TYPES } from './domain-catalog.js';

// Controls
const keys = { ArrowLeft: false, ArrowRight: false, a: false, d: false };
let agentControlTimeout = null;

function releaseAgentControls() {
    for (const key of Object.keys(keys)) keys[key] = false;
    player.isFollowingTarget = false;
    if (agentControlTimeout !== null) {
        clearTimeout(agentControlTimeout);
        agentControlTimeout = null;
    }
}

window.addEventListener('keydown', e => {
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (Object.prototype.hasOwnProperty.call(keys, key)) {
        keys[key] = true;
        if (isPlaying && (key === 'ArrowLeft' || key === 'ArrowRight')) e.preventDefault();
    }
    player.isFollowingTarget = false;
});
window.addEventListener('keyup', e => {
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (Object.prototype.hasOwnProperty.call(keys, key)) keys[key] = false;
});

// Prevent stuck movement if the browser loses focus while a key is held.
window.addEventListener('blur', () => {
    releaseAgentControls();
    player.vx = 0;
});

// Mouse/Touch controls
function handlePointer(e) {
    if (!isPlaying) return;
    const bounds = canvas.getBoundingClientRect();
    player.targetX = e.clientX - bounds.left;
    player.isFollowingTarget = true;
}
canvas.addEventListener('pointerdown', handlePointer);
canvas.addEventListener('pointermove', e => {
    if (e.pointerType === 'touch' || e.buttons === 1) handlePointer(e);
});

// --- Particle System ---
class Particle {
    constructor(x, y, color) {
        this.x = x;
        this.y = y;
        this.color = color;
        this.size = Math.random() * 4 + 2;
        this.vx = (Math.random() - 0.5) * 10;
        this.vy = (Math.random() - 0.5) * 10 - 2;
        this.life = 1.0;
        this.decay = Math.random() * 0.02 + 0.02;
    }
    update() {
        this.vy += gravity;
        this.x += this.vx;
        this.y += this.vy;
        this.life -= this.decay;
    }
    draw(ctx) {
        ctx.save();
        ctx.globalAlpha = this.life;
        ctx.fillStyle = this.color;
        ctx.shadowBlur = 10;
        ctx.shadowColor = this.color;
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }
}

const MAX_PARTICLES = 240;

function createExplosion(x, y, color, count = 15) {
    const availableSlots = Math.max(0, MAX_PARTICLES - particles.length);
    const particlesToCreate = Math.min(count, availableSlots);

    for (let i = 0; i < particlesToCreate; i++) {
        particles.push(new Particle(x, y, color));
    }
}

// --- Item Logic ---
class Item {
    constructor() {
        // Roll for type based on chance
        const totalWeight = DOMAIN_TYPES.reduce((sum, type) => sum + type.chance, 0);
        let roll = Math.random() * totalWeight;
        this.data = DOMAIN_TYPES[DOMAIN_TYPES.length - 1];

        for (const type of DOMAIN_TYPES) {
            roll -= type.chance;
            if (roll < 0) {
                this.data = type;
                break;
            }
        }

        this.id = `domain-${++itemSequence}`;
        this.width = Math.min(160, Math.max(110, canvas.width - 24));
        this.height = 40;
        this.x = Math.random() * Math.max(0, canvas.width - this.width);
        this.y = -60;
        
        this.vy = 0;
        
        // Wobble effect
        this.wobblePhase = Math.random() * Math.PI * 2;
        this.wobbleSpeed = 0.03;
        this.baseX = this.x;
    }

    update() {
        this.vy = 1.75 * difficultyBaseMultiplier * difficultyRampMultiplier;
        this.y += this.vy;
        this.x = this.baseX + Math.sin(frameCount * this.wobbleSpeed + this.wobblePhase) * 15;
    }

    draw(ctx) {
        ctx.save();
        // Glow effect
        ctx.shadowBlur = 15;
        ctx.shadowColor = this.data.color;
        
        // Background
        ctx.fillStyle = `rgba(10, 10, 25, 0.8)`;
        ctx.strokeStyle = this.data.color;
        ctx.lineWidth = 2;
        
        ctx.beginPath();
        ctx.roundRect(this.x, this.y, this.width, this.height, 8);
        ctx.fill();
        ctx.stroke();

        // Text
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 14px "Space Grotesk"';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(this.data.name, this.x + this.width/2, this.y + this.height/2, this.width - 12);
        
        // Value indicator
        if (this.data.type !== 'danger') {
            ctx.fillStyle = this.data.color;
            ctx.font = '10px "Space Grotesk"';
            ctx.fillText(`$${(this.data.points/1000).toFixed(1)}k`, this.x + this.width/2, this.y + this.height + 12);
        }

        ctx.restore();
    }
}

// --- Player Drawing ---
function drawPlayer(ctx) {
    ctx.save();
    // Tilt effect based on velocity
    let tilt = player.vx * 0.05;
    ctx.translate(player.x, player.y + player.height);
    ctx.rotate(tilt);
    ctx.translate(-player.x, -(player.y + player.height));

    // Suit Body
    ctx.fillStyle = '#1e293b'; // Dark blue suit
    ctx.beginPath();
    ctx.roundRect(player.x - 20, player.y + 30, 40, 60, 5);
    ctx.fill();

    // Tie
    ctx.fillStyle = '#ff0055'; // Neon red tie
    ctx.beginPath();
    ctx.moveTo(player.x - 5, player.y + 30);
    ctx.lineTo(player.x + 5, player.y + 30);
    ctx.lineTo(player.x, player.y + 60);
    ctx.fill();

    // Head
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(player.x, player.y + 15, 18, 0, Math.PI*2);
    ctx.fill();

    // VR/Crypto Glasses (Cyberpunk vibe)
    ctx.fillStyle = '#00f3ff';
    ctx.shadowBlur = 10;
    ctx.shadowColor = '#00f3ff';
    ctx.fillRect(player.x - 15, player.y + 8, 30, 8);
    ctx.shadowBlur = 0;

    // The Portfolio Briefcase (Floating slightly)
    let floatY = Math.sin(frameCount * 0.1) * 5;
    ctx.fillStyle = '#b026ff'; // Purple briefcase
    ctx.shadowBlur = 15;
    ctx.shadowColor = '#b026ff';
    ctx.beginPath();
    ctx.roundRect(player.x + 15, player.y + 40 + floatY, 35, 25, 4);
    ctx.fill();
    
    // Briefcase handle
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(player.x + 32, player.y + 40 + floatY, 6, Math.PI, 0);
    ctx.stroke();

    // Doma Logo on briefcase
    if (domaLogo.complete) {
        ctx.save();
        ctx.beginPath();
        // Create a clipping path to make the logo round
        ctx.arc(player.x + 32, player.y + 52 + floatY, 8, 0, Math.PI * 2);
        ctx.clip();
        // Draw the image
        ctx.drawImage(domaLogo, player.x + 24, player.y + 44 + floatY, 16, 16);
        ctx.restore();
        
        // Add a subtle border around the round logo
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(player.x + 32, player.y + 52 + floatY, 8, 0, Math.PI * 2);
        ctx.stroke();
    } else {
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 14px Arial';
        ctx.textAlign = 'center';
        ctx.fillText('D', player.x + 32, player.y + 57 + floatY);
    }

    ctx.restore();
}

// --- Game Loop ---
function update() {
    if (!isPlaying) return;

    // Physics Update
    if (player.isFollowingTarget) {
        // Move towards pointer
        let dist = player.targetX - player.x;
        player.vx += dist * 0.05;
    } else {
        // Keyboard movement
        if (keys.ArrowLeft || keys.a) player.vx -= player.speed;
        if (keys.ArrowRight || keys.d) player.vx += player.speed;
    }

    // Apply friction
    player.vx *= player.friction;
    player.x += player.vx;

    // Bounds
    if (player.x < 30) { player.x = 30; player.vx = 0; }
    if (player.x > canvas.width - 30) { player.x = canvas.width - 30; player.vx = 0; }

    if (difficultyRampMultiplier < 1.6) {
        difficultyRampMultiplier += 0.00008;
    }

    // ДИСТАНЦИОННЫЙ СПАВН:
    // Спавним новый предмет, только если список пуст ИЛИ последний предмет отлетел на minDistance
    let canSpawn = false;
    if (items.length === 0) {
        canSpawn = true;
    } else {
        let lastItem = items[items.length - 1];
        if (lastItem.y > minDistanceBetweenItems) {
            canSpawn = true;
        }
    }

    if (canSpawn) {
        items.push(new Item());
    }

    // Build the player hitbox once per frame instead of once per item.
    const playerHitbox = {
        x: player.x - 25,
        y: player.y,
        width: 50,
        height: 90
    };

    // Update Items & Collisions
    for (let i = items.length - 1; i >= 0; i--) {
        let item = items[i];
        item.update();

        // Collision Check (AABB)
        if (item.x < playerHitbox.x + playerHitbox.width &&
            item.x + item.width > playerHitbox.x &&
            item.y < playerHitbox.y + playerHitbox.height &&
            item.y + item.height > playerHitbox.y) {
            
            // Hit!
            createExplosion(item.x + item.width/2, item.y + item.height/2, item.data.color, 30);
            
            if (item.data.type === 'danger') {
                lives--;
                sessionStats.hazardsHit++;
                recordGameEvent('hazard_hit', { itemId: item.id, domain: item.data.name });
                updateUI();
                if (lives <= 0) {
                    gameOver();
                    return;
                }
            } else {
                score += item.data.points;
                sessionStats.collected++;
                recordGameEvent('domain_collected', { itemId: item.id, domain: item.data.name, points: item.data.points });
                scoreEl.style.transform = 'scale(1.5)';
                setTimeout(() => scoreEl.style.transform = 'scale(1)', 100);
                updateUI();
            }
            
            items.splice(i, 1);
            continue;
        }

        // Remove off-screen
        if (item.y > canvas.height + 100) {
            if (item.data.type !== 'danger') {
                lives--;
                sessionStats.missed++;
                recordGameEvent('domain_missed', { itemId: item.id, domain: item.data.name });
                updateUI();
                if (lives <= 0) {
                    gameOver();
                    return;
                }
            } else {
                sessionStats.hazardsAvoided++;
                recordGameEvent('hazard_avoided', { itemId: item.id, domain: item.data.name });
            }
            items.splice(i, 1);
        }
    }

    // Update Particles
    for (let i = particles.length - 1; i >= 0; i--) {
        particles[i].update();
        if (particles[i].life <= 0) {
            particles.splice(i, 1);
        }
    }

    draw();
    frameCount++;
    // Publish live observations at 10 Hz so event-driven agents do not read stale state.
    if (frameCount % 6 === 0) publishAgentState();
    animationId = requestAnimationFrame(update);
}

function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    
    items.forEach(item => item.draw(ctx));
    drawPlayer(ctx);
    particles.forEach(p => p.draw(ctx));
}

// --- Game Flow ---
function updateUI() {
    // Format score with commas
    scoreEl.innerText = '$' + Math.max(0, score).toLocaleString();
    
    let hearts = '';
    for(let i=0; i<3; i++) {
        hearts += i < lives ? '⚡' : '🌑';
    }
    livesEl.innerText = hearts;
    publishAgentState();
}

function startGame() {
    score = 0;
    lives = 3;
    items = [];
    particles = [];
    frameCount = 0;
    itemSequence = 0;
    sessionStats.collected = 0;
    sessionStats.missed = 0;
    sessionStats.hazardsHit = 0;
    sessionStats.hazardsAvoided = 0;
    sessionStartedAt = performance.now();
    sessionEndedAt = 0;
    pausedAt = 0;
    totalPausedMs = 0;
    isPaused = false;
    difficultyBaseMultiplier = selectedSpeedMultiplier;
    difficultyRampMultiplier = 1.0;
    minDistanceBetweenItems = 350;
    player.x = canvas.width / 2;
    player.vx = 0;
    player.targetX = player.x;

    pauseScreen.classList.remove('active');
    pauseBtn.textContent = 'PAUSE';
    pauseBtn.disabled = false;
    pauseBtn.hidden = false;
    startScreen.classList.remove('active');
    gameOverScreen.classList.remove('active');
    isPlaying = true;
    recordGameEvent('round_started', { speed: selectedSpeedMultiplier });
    window.trackDomaEvent?.('game_round_started');
    updateUI();
    update();
}

function gameOver() {
    isPlaying = false;
    isPaused = false;
    sessionEndedAt = performance.now();
    cancelAnimationFrame(animationId);
    finalScoreEl.innerText = '$' + Math.max(0, score).toLocaleString();
    pauseScreen.classList.remove('active');
    gameOverScreen.classList.add('active');
    pauseBtn.disabled = true;
    pauseBtn.hidden = true;
    pauseBtn.textContent = 'PAUSE';
    releaseAgentControls();
    recordGameEvent('round_ended', { score, lives });
    publishAgentState();
    window.trackDomaEvent?.('game_round_completed', { duration_ms: getElapsedMs() });
    // Always offer to save the completed run, including a zero-point result.
    // The leaderboard accepts non-negative scores and keeps each nickname's best score.
    setTimeout(() => openLeaderboard(true), 450);
}

function showMainMenu() {
    if (sessionStartedAt && !sessionEndedAt) sessionEndedAt = isPaused ? pausedAt : performance.now();
    isPlaying = false;
    isPaused = false;
    cancelAnimationFrame(animationId);
    pauseScreen.classList.remove('active');
    pauseBtn.disabled = true;
    pauseBtn.hidden = true;
    pauseBtn.textContent = 'PAUSE';
    startScreen.classList.add('active');
    gameOverScreen.classList.remove('active');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawPlayer(ctx);
    releaseAgentControls();
    recordGameEvent('returned_to_menu');
    publishAgentState();
}

// Browser-agent helpers expose observable game state and normal player controls only.
function getElapsedMs() {
    if (!sessionStartedAt) return 0;
    const stopAt = isPlaying ? performance.now() : (isPaused ? pausedAt : (sessionEndedAt || performance.now()));
    return Math.max(0, Math.round(stopAt - sessionStartedAt - totalPausedMs));
}

function recordGameEvent(type, details = {}) {
    lastEvent = { type, ...details, elapsedMs: getElapsedMs(), timestamp: new Date().toISOString() };
}

function getAgentGameState() {
    return {
        schemaVersion: 1,
        sequence: stateSequence,
        observedAt: new Date().toISOString(),
        status: isPlaying ? 'playing' : (isPaused ? 'paused' : (gameOverScreen.classList.contains('active') ? 'game_over' : 'menu')),
        score,
        scoreType: 'virtual_game_points',
        lives,
        startingLives: 3,
        speed: selectedSpeedMultiplier,
        elapsedMs: getElapsedMs(),
        frame: frameCount,
        stats: { ...sessionStats },
        lastEvent: { ...lastEvent },
        player: { x: Math.round(player.x), y: Math.round(player.y), targetX: Math.round(player.targetX), canvasWidth: canvas.width, canvasHeight: canvas.height },
        visibleItems: items.map(item => {
            const distanceToPlayer = Math.round(player.y - (item.y + item.height));
            return {
                id: item.id,
                name: item.data.name,
                type: item.data.type,
                points: item.data.points,
                x: Math.round(item.x),
                centerX: Math.round(item.x + item.width / 2),
                y: Math.round(item.y),
                width: item.width,
                height: item.height,
                horizontalDistanceToPlayer: Math.round(Math.abs((item.x + item.width / 2) - player.x)),
                distanceToPlayer,
                estimatedTimeToPlayerMs: item.vy > 0 && distanceToPlayer > 0
                    ? Math.round((distanceToPlayer / item.vy) * (1000 / 60))
                    : null
            };
        })
    };
}

function publishAgentState() {
    stateSequence++;
    const state = getAgentGameState();
    if (agentGameStatus) {
        agentGameStatus.textContent = `Game status: ${state.status.replace('_', ' ')}. Virtual score: ${state.score}. Lives: ${state.lives} of 3. Speed: x${state.speed}. Elapsed: ${Math.floor(state.elapsedMs / 1000)} seconds.`;
    }
    window.dispatchEvent(new CustomEvent('domacatcher:statechange', { detail: state }));
}

function pauseGame() {
    if (!isPlaying) return false;
    isPlaying = false;
    isPaused = true;
    pausedAt = performance.now();
    cancelAnimationFrame(animationId);
    releaseAgentControls();
    pauseScreen.classList.add('active');
    pauseBtn.textContent = 'RESUME';
    pauseBtn.disabled = false;
    recordGameEvent('round_paused');
    publishAgentState();
    return true;
}

function resumeGame() {
    if (!isPaused) return false;
    totalPausedMs += performance.now() - pausedAt;
    pausedAt = 0;
    isPaused = false;
    isPlaying = true;
    pauseScreen.classList.remove('active');
    pauseBtn.textContent = 'PAUSE';
    pauseBtn.disabled = false;
    recordGameEvent('round_resumed');
    publishAgentState();
    update();
    return true;
}

function agentMove(direction, durationMs = 350) {
    if (!isPlaying || (direction !== 'left' && direction !== 'right')) return false;
    releaseAgentControls();
    player.vx = 0;
    keys[direction === 'left' ? 'ArrowLeft' : 'ArrowRight'] = true;
    const duration = Number.isFinite(durationMs) ? Math.min(1200, Math.max(50, durationMs)) : 350;
    agentControlTimeout = setTimeout(releaseAgentControls, duration);
    return true;
}

function agentMoveTo(x, durationMs = 350) {
    if (!isPlaying || !Number.isFinite(x)) return false;
    releaseAgentControls();
    player.vx = 0;
    player.targetX = Math.max(30, Math.min(canvas.width - 30, x));
    player.isFollowingTarget = true;
    const duration = Number.isFinite(durationMs) ? Math.min(1200, Math.max(50, durationMs)) : 350;
    agentControlTimeout = setTimeout(releaseAgentControls, duration);
    return true;
}

// Agent controls remain explicit: browser agents use move/moveTo only.
function agentSelectSpeed(speed) {
    if (isPlaying || isPaused || !Number.isInteger(speed) || speed < 1 || speed > 5) return false;
    const button = document.querySelector(`.diff-btn[data-mult="${speed}"]`);
    if (!button) return false;
    button.click();
    return selectedSpeedMultiplier === speed;
}

function trackAgentApiUsage(method) {
    if (typeof window.trackDomaBrowserApiEvent === 'function') {
        window.trackDomaBrowserApiEvent(method);
    }
}

Object.defineProperty(window, 'DOMACatcherAgent', {
    configurable: false,
    enumerable: true,
    writable: false,
    value: Object.freeze({
        getState: getAgentGameState,
        getCapabilities: () => ({
            schemaVersion: 1,
            observationEvent: 'domacatcher:statechange',
            observationFrequencyHz: 10,
            controls: ['setSpeed', 'start', 'restart', 'pause', 'resume', 'move', 'moveTo', 'release'],
            safety: ['Read-only observations', 'Agent movement is explicit and time-bounded', 'No score or lives modification']
        }),
        start: () => { trackAgentApiUsage('start'); if (isPlaying || isPaused) return false; startGame(); return true; },
        restart: () => { trackAgentApiUsage('restart'); startGame(); return true; },
        setSpeed: (speed) => { trackAgentApiUsage('setSpeed'); return agentSelectSpeed(speed); },
        pause: () => { trackAgentApiUsage('pause'); return pauseGame(); },
        resume: () => { trackAgentApiUsage('resume'); return resumeGame(); },
        move: (direction, durationMs) => { trackAgentApiUsage('move'); return agentMove(direction, durationMs); },
        moveTo: (x, durationMs) => { trackAgentApiUsage('moveTo'); return agentMoveTo(x, durationMs); },
        release: () => { trackAgentApiUsage('release'); return releaseAgentControls(); }
    })
});

// Events
startBtn.addEventListener('click', startGame);
restartBtn.addEventListener('click', startGame);
backToMenuBtn.addEventListener('click', showMainMenu);
let menuPausedRound = false;
const gameMenuScreen = document.getElementById('gameMenuScreen');
const closeGameMenuBtn = document.getElementById('closeGameMenuBtn');
function openGameMenu() {
    menuPausedRound = isPlaying && !isPaused;
    if (menuPausedRound) pauseGame();
    window.trackDomaEvent?.('game_menu_opened');
    gameMenuScreen?.classList.add('active');
    gameMenuScreen?.setAttribute('aria-hidden', 'false');
    closeGameMenuBtn?.focus();
}
function closeGameMenu() {
    gameMenuScreen?.classList.remove('active');
    gameMenuScreen?.setAttribute('aria-hidden', 'true');
    if (menuPausedRound && isPaused) resumeGame();
    menuPausedRound = false;
    ingameMenuBtn?.focus();
}
ingameMenuBtn?.addEventListener('click', openGameMenu);
closeGameMenuBtn?.addEventListener('click', closeGameMenu);
gameMenuScreen?.addEventListener('click', event => {
    if (event.target === gameMenuScreen) closeGameMenu();
});
document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && gameMenuScreen?.classList.contains('active')) closeGameMenu();
});
const leaderboardEndpoint = '/api/leaderboard';
const leaderboardScreen = document.getElementById('leaderboardScreen');
const leaderboardList = document.getElementById('leaderboardList');
const leaderboardStatus = document.getElementById('leaderboardStatus');
const recordPrompt = document.getElementById('recordPrompt');
const recordForm = document.getElementById('recordForm');
let pendingRecordScore = 0;
async function loadLeaderboard() {
    leaderboardStatus.textContent = 'Loading scores…';
    try {
        const response = await fetch(leaderboardEndpoint, { method: 'GET' });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const data = await response.json();
        const rows = Array.isArray(data.leaderboard) ? data.leaderboard : [];
        leaderboardList.replaceChildren();
        if (!rows.length) {
            const li = document.createElement('li');
            li.className = 'leaderboard-empty';
            li.textContent = 'No records yet. Be the first!';
            leaderboardList.appendChild(li);
        } else {
            rows.forEach((row, index) => {
                const li = document.createElement('li');
                const name = document.createElement('span');
                name.textContent = row.nickname;
                const value = document.createElement('strong');
                value.className = 'leaderboard-score';
                value.textContent = '$' + Number(row.score).toLocaleString();
                li.append(name, value);
                leaderboardList.appendChild(li);
            });
        }
        leaderboardStatus.textContent = 'Top 50 players · shared leaderboard';
    } catch (error) {
        leaderboardStatus.textContent = 'Could not load leaderboard. Check your connection and try again.';
        leaderboardList.replaceChildren();
    }
}
function openLeaderboard(showPrompt = false) {
    window.trackDomaEvent?.('leaderboard_opened');
    gameMenuScreen?.classList.remove('active');
    gameMenuScreen?.setAttribute('aria-hidden', 'true');
    leaderboardScreen.classList.add('active');
    leaderboardScreen.setAttribute('aria-hidden', 'false');
    recordPrompt.hidden = !showPrompt;
    if (showPrompt) {
        pendingRecordScore = Math.max(0, Math.floor(score));
        document.getElementById('recordPromptText').textContent = 'Your portfolio reached $' + pendingRecordScore.toLocaleString() + '. Add a nickname to submit your record.';
        document.getElementById('recordNickname').focus();
    }
    loadLeaderboard();
}
function closeLeaderboard() {
    leaderboardScreen.classList.remove('active');
    leaderboardScreen.setAttribute('aria-hidden', 'true');
    recordPrompt.hidden = true;
    if (gameOverScreen.classList.contains('active')) {
        const home = document.getElementById('backToMenuBtn');
        if (home) home.focus();
    } else {
        if (leaderboardReturnFocus && leaderboardReturnFocus.isConnected) {
            leaderboardReturnFocus.focus();
        } else {
            ingameMenuBtn?.focus();
        }
    }
}
let leaderboardReturnFocus = ingameMenuBtn;
function openLeaderboardFrom(trigger) {
    if (trigger instanceof HTMLElement) leaderboardReturnFocus = trigger;
    openLeaderboard(false);
}
quickLeaderboardBtn.addEventListener('click', event => openLeaderboardFrom(event.currentTarget));
document.getElementById('closeLeaderboardBtn').addEventListener('click', closeLeaderboard);
document.getElementById('skipRecordBtn').addEventListener('click', () => { recordPrompt.hidden = true; });
document.getElementById('leaderboardRefreshBtn').addEventListener('click', loadLeaderboard);
leaderboardScreen.addEventListener('click', event => { if (event.target === leaderboardScreen) closeLeaderboard(); });
recordForm.addEventListener('submit', async event => {
    event.preventDefault();
    const nickname = document.getElementById('recordNickname').value.trim();
    const submit = recordForm.querySelector('button[type="submit"]');
    submit.disabled = true;
    submit.textContent = 'SAVING…';
    leaderboardStatus.textContent = 'Submitting your score…';
    try {
        const response = await fetch(leaderboardEndpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ nickname, score: pendingRecordScore })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Could not save record');
        recordPrompt.hidden = true;
        leaderboardStatus.textContent = 'Record saved! Your best score for this nickname is on the leaderboard.';
        await loadLeaderboard();
    } catch (error) {
        leaderboardStatus.textContent = error.message || 'Could not save record. Please try again.';
    } finally {
        submit.disabled = false;
        submit.textContent = 'SAVE RECORD';
    }
});
document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && leaderboardScreen.classList.contains('active')) closeLeaderboard();
});



pauseBtn.addEventListener('click', () => {
    if (isPaused) resumeGame();
    else pauseGame();
});
resumeBtn.addEventListener('click', resumeGame);
pauseMenuBtn.addEventListener('click', showMainMenu);
document.addEventListener('visibilitychange', () => {
    if (document.hidden && isPlaying) pauseGame();
});

// Initial Draw to show player behind overlay
drawPlayer(ctx);
 + Math.max(0, score).toLocaleString();
    if (score > bestScore) {
        bestScore = score;
        try { localStorage.setItem('domaCatcherBestScore', String(bestScore)); } catch {}
    }
    renderProgress();
    
    let hearts = '';
    for(let i=0; i<3; i++) {
        hearts += i < lives ? '⚡' : '🌑';
    }
    livesEl.innerText = hearts;
    publishAgentState();
}

function startGame() {
    score = 0;
    lives = 3;
    items = [];
    particles = [];
    frameCount = 0;
    itemSequence = 0;
    sessionStats.collected = 0;
    sessionStats.missed = 0;
    sessionStats.hazardsHit = 0;
    sessionStats.hazardsAvoided = 0;
    sessionStartedAt = performance.now();
    sessionEndedAt = 0;
    pausedAt = 0;
    totalPausedMs = 0;
    isPaused = false;
    difficultyBaseMultiplier = selectedSpeedMultiplier;
    difficultyRampMultiplier = 1.0;
    minDistanceBetweenItems = 350;
    player.x = canvas.width / 2;
    player.vx = 0;
    player.targetX = player.x;

    pauseScreen.classList.remove('active');
    pauseBtn.textContent = 'PAUSE';
    pauseBtn.disabled = false;
    pauseBtn.hidden = false;
    startScreen.classList.remove('active');
    gameOverScreen.classList.remove('active');
    isPlaying = true;
    recordGameEvent('round_started', { speed: selectedSpeedMultiplier });
    window.trackDomaEvent?.('game_round_started');
    updateUI();
    update();
}

function gameOver() {
    isPlaying = false;
    isPaused = false;
    sessionEndedAt = performance.now();
    cancelAnimationFrame(animationId);
    finalScoreEl.innerText = '$' + Math.max(0, score).toLocaleString();
    pauseScreen.classList.remove('active');
    gameOverScreen.classList.add('active');
    pauseBtn.disabled = true;
    pauseBtn.hidden = true;
    pauseBtn.textContent = 'PAUSE';
    releaseAgentControls();
    recordGameEvent('round_ended', { score, lives });
    publishAgentState();
    window.trackDomaEvent?.('game_round_completed', { duration_ms: getElapsedMs() });
    // Always offer to save the completed run, including a zero-point result.
    // The leaderboard accepts non-negative scores and keeps each nickname's best score.
    setTimeout(() => openLeaderboard(true), 450);
}

function showMainMenu() {
    if (sessionStartedAt && !sessionEndedAt) sessionEndedAt = isPaused ? pausedAt : performance.now();
    isPlaying = false;
    isPaused = false;
    cancelAnimationFrame(animationId);
    pauseScreen.classList.remove('active');
    pauseBtn.disabled = true;
    pauseBtn.hidden = true;
    pauseBtn.textContent = 'PAUSE';
    startScreen.classList.add('active');
    gameOverScreen.classList.remove('active');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawPlayer(ctx);
    releaseAgentControls();
    recordGameEvent('returned_to_menu');
    publishAgentState();
}

// Browser-agent helpers expose observable game state and normal player controls only.
function getElapsedMs() {
    if (!sessionStartedAt) return 0;
    const stopAt = isPlaying ? performance.now() : (isPaused ? pausedAt : (sessionEndedAt || performance.now()));
    return Math.max(0, Math.round(stopAt - sessionStartedAt - totalPausedMs));
}

function recordGameEvent(type, details = {}) {
    lastEvent = { type, ...details, elapsedMs: getElapsedMs(), timestamp: new Date().toISOString() };
}

function getAgentGameState() {
    return {
        schemaVersion: 1,
        sequence: stateSequence,
        observedAt: new Date().toISOString(),
        status: isPlaying ? 'playing' : (isPaused ? 'paused' : (gameOverScreen.classList.contains('active') ? 'game_over' : 'menu')),
        score,
        scoreType: 'virtual_game_points',
        lives,
        startingLives: 3,
        speed: selectedSpeedMultiplier,
        elapsedMs: getElapsedMs(),
        frame: frameCount,
        stats: { ...sessionStats },
        lastEvent: { ...lastEvent },
        player: { x: Math.round(player.x), y: Math.round(player.y), targetX: Math.round(player.targetX), canvasWidth: canvas.width, canvasHeight: canvas.height },
        visibleItems: items.map(item => {
            const distanceToPlayer = Math.round(player.y - (item.y + item.height));
            return {
                id: item.id,
                name: item.data.name,
                type: item.data.type,
                points: item.data.points,
                x: Math.round(item.x),
                centerX: Math.round(item.x + item.width / 2),
                y: Math.round(item.y),
                width: item.width,
                height: item.height,
                horizontalDistanceToPlayer: Math.round(Math.abs((item.x + item.width / 2) - player.x)),
                distanceToPlayer,
                estimatedTimeToPlayerMs: item.vy > 0 && distanceToPlayer > 0
                    ? Math.round((distanceToPlayer / item.vy) * (1000 / 60))
                    : null
            };
        })
    };
}

function publishAgentState() {
    stateSequence++;
    const state = getAgentGameState();
    if (agentGameStatus) {
        agentGameStatus.textContent = `Game status: ${state.status.replace('_', ' ')}. Virtual score: ${state.score}. Lives: ${state.lives} of 3. Speed: x${state.speed}. Elapsed: ${Math.floor(state.elapsedMs / 1000)} seconds.`;
    }
    window.dispatchEvent(new CustomEvent('domacatcher:statechange', { detail: state }));
}

function pauseGame() {
    if (!isPlaying) return false;
    isPlaying = false;
    isPaused = true;
    pausedAt = performance.now();
    cancelAnimationFrame(animationId);
    releaseAgentControls();
    pauseScreen.classList.add('active');
    pauseBtn.textContent = 'RESUME';
    pauseBtn.disabled = false;
    recordGameEvent('round_paused');
    publishAgentState();
    return true;
}

function resumeGame() {
    if (!isPaused) return false;
    totalPausedMs += performance.now() - pausedAt;
    pausedAt = 0;
    isPaused = false;
    isPlaying = true;
    pauseScreen.classList.remove('active');
    pauseBtn.textContent = 'PAUSE';
    pauseBtn.disabled = false;
    recordGameEvent('round_resumed');
    publishAgentState();
    update();
    return true;
}

function agentMove(direction, durationMs = 350) {
    if (!isPlaying || (direction !== 'left' && direction !== 'right')) return false;
    releaseAgentControls();
    player.vx = 0;
    keys[direction === 'left' ? 'ArrowLeft' : 'ArrowRight'] = true;
    const duration = Number.isFinite(durationMs) ? Math.min(1200, Math.max(50, durationMs)) : 350;
    agentControlTimeout = setTimeout(releaseAgentControls, duration);
    return true;
}

function agentMoveTo(x, durationMs = 350) {
    if (!isPlaying || !Number.isFinite(x)) return false;
    releaseAgentControls();
    player.vx = 0;
    player.targetX = Math.max(30, Math.min(canvas.width - 30, x));
    player.isFollowingTarget = true;
    const duration = Number.isFinite(durationMs) ? Math.min(1200, Math.max(50, durationMs)) : 350;
    agentControlTimeout = setTimeout(releaseAgentControls, duration);
    return true;
}

// Agent controls remain explicit: browser agents use move/moveTo only.
function agentSelectSpeed(speed) {
    if (isPlaying || isPaused || !Number.isInteger(speed) || speed < 1 || speed > 5) return false;
    const button = document.querySelector(`.diff-btn[data-mult="${speed}"]`);
    if (!button) return false;
    button.click();
    return selectedSpeedMultiplier === speed;
}

function trackAgentApiUsage(method) {
    if (typeof window.trackDomaBrowserApiEvent === 'function') {
        window.trackDomaBrowserApiEvent(method);
    }
}

Object.defineProperty(window, 'DOMACatcherAgent', {
    configurable: false,
    enumerable: true,
    writable: false,
    value: Object.freeze({
        getState: getAgentGameState,
        getCapabilities: () => ({
            schemaVersion: 1,
            observationEvent: 'domacatcher:statechange',
            observationFrequencyHz: 10,
            controls: ['setSpeed', 'start', 'restart', 'pause', 'resume', 'move', 'moveTo', 'release'],
            safety: ['Read-only observations', 'Agent movement is explicit and time-bounded', 'No score or lives modification']
        }),
        start: () => { trackAgentApiUsage('start'); if (isPlaying || isPaused) return false; startGame(); return true; },
        restart: () => { trackAgentApiUsage('restart'); startGame(); return true; },
        setSpeed: (speed) => { trackAgentApiUsage('setSpeed'); return agentSelectSpeed(speed); },
        pause: () => { trackAgentApiUsage('pause'); return pauseGame(); },
        resume: () => { trackAgentApiUsage('resume'); return resumeGame(); },
        move: (direction, durationMs) => { trackAgentApiUsage('move'); return agentMove(direction, durationMs); },
        moveTo: (x, durationMs) => { trackAgentApiUsage('moveTo'); return agentMoveTo(x, durationMs); },
        release: () => { trackAgentApiUsage('release'); return releaseAgentControls(); }
    })
});

// Events
startBtn.addEventListener('click', startGame);
restartBtn.addEventListener('click', startGame);
backToMenuBtn.addEventListener('click', showMainMenu);
let menuPausedRound = false;
const gameMenuScreen = document.getElementById('gameMenuScreen');
const closeGameMenuBtn = document.getElementById('closeGameMenuBtn');
function openGameMenu() {
    menuPausedRound = isPlaying && !isPaused;
    if (menuPausedRound) pauseGame();
    window.trackDomaEvent?.('game_menu_opened');
    gameMenuScreen?.classList.add('active');
    gameMenuScreen?.setAttribute('aria-hidden', 'false');
    closeGameMenuBtn?.focus();
}
function closeGameMenu() {
    gameMenuScreen?.classList.remove('active');
    gameMenuScreen?.setAttribute('aria-hidden', 'true');
    if (menuPausedRound && isPaused) resumeGame();
    menuPausedRound = false;
    ingameMenuBtn?.focus();
}
ingameMenuBtn?.addEventListener('click', openGameMenu);
closeGameMenuBtn?.addEventListener('click', closeGameMenu);
gameMenuScreen?.addEventListener('click', event => {
    if (event.target === gameMenuScreen) closeGameMenu();
});
document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && gameMenuScreen?.classList.contains('active')) closeGameMenu();
});
const leaderboardEndpoint = '/api/leaderboard';
const leaderboardScreen = document.getElementById('leaderboardScreen');
const leaderboardList = document.getElementById('leaderboardList');
const leaderboardStatus = document.getElementById('leaderboardStatus');
const recordPrompt = document.getElementById('recordPrompt');
const recordForm = document.getElementById('recordForm');
let pendingRecordScore = 0;
async function loadLeaderboard() {
    leaderboardStatus.textContent = 'Loading scores…';
    try {
        const response = await fetch(leaderboardEndpoint, { method: 'GET' });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const data = await response.json();
        const rows = Array.isArray(data.leaderboard) ? data.leaderboard : [];
        leaderboardList.replaceChildren();
        if (!rows.length) {
            const li = document.createElement('li');
            li.className = 'leaderboard-empty';
            li.textContent = 'No records yet. Be the first!';
            leaderboardList.appendChild(li);
        } else {
            rows.forEach((row, index) => {
                const li = document.createElement('li');
                const name = document.createElement('span');
                name.textContent = row.nickname;
                const value = document.createElement('strong');
                value.className = 'leaderboard-score';
                value.textContent = '$' + Number(row.score).toLocaleString();
                li.append(name, value);
                leaderboardList.appendChild(li);
            });
        }
        leaderboardStatus.textContent = 'Top 50 players · shared leaderboard';
    } catch (error) {
        leaderboardStatus.textContent = 'Could not load leaderboard. Check your connection and try again.';
        leaderboardList.replaceChildren();
    }
}
function openLeaderboard(showPrompt = false) {
    window.trackDomaEvent?.('leaderboard_opened');
    gameMenuScreen?.classList.remove('active');
    gameMenuScreen?.setAttribute('aria-hidden', 'true');
    leaderboardScreen.classList.add('active');
    leaderboardScreen.setAttribute('aria-hidden', 'false');
    recordPrompt.hidden = !showPrompt;
    if (showPrompt) {
        pendingRecordScore = Math.max(0, Math.floor(score));
        document.getElementById('recordPromptText').textContent = 'Your portfolio reached $' + pendingRecordScore.toLocaleString() + '. Add a nickname to submit your record.';
        document.getElementById('recordNickname').focus();
    }
    loadLeaderboard();
}
function closeLeaderboard() {
    leaderboardScreen.classList.remove('active');
    leaderboardScreen.setAttribute('aria-hidden', 'true');
    recordPrompt.hidden = true;
    if (gameOverScreen.classList.contains('active')) {
        const home = document.getElementById('backToMenuBtn');
        if (home) home.focus();
    } else {
        if (leaderboardReturnFocus && leaderboardReturnFocus.isConnected) {
            leaderboardReturnFocus.focus();
        } else {
            ingameMenuBtn?.focus();
        }
    }
}
let leaderboardReturnFocus = ingameMenuBtn;
function openLeaderboardFrom(trigger) {
    if (trigger instanceof HTMLElement) leaderboardReturnFocus = trigger;
    openLeaderboard(false);
}
quickLeaderboardBtn.addEventListener('click', event => openLeaderboardFrom(event.currentTarget));
document.getElementById('closeLeaderboardBtn').addEventListener('click', closeLeaderboard);
document.getElementById('skipRecordBtn').addEventListener('click', () => { recordPrompt.hidden = true; });
document.getElementById('leaderboardRefreshBtn').addEventListener('click', loadLeaderboard);
leaderboardScreen.addEventListener('click', event => { if (event.target === leaderboardScreen) closeLeaderboard(); });
recordForm.addEventListener('submit', async event => {
    event.preventDefault();
    const nickname = document.getElementById('recordNickname').value.trim();
    const submit = recordForm.querySelector('button[type="submit"]');
    submit.disabled = true;
    submit.textContent = 'SAVING…';
    leaderboardStatus.textContent = 'Submitting your score…';
    try {
        const response = await fetch(leaderboardEndpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ nickname, score: pendingRecordScore })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Could not save record');
        recordPrompt.hidden = true;
        leaderboardStatus.textContent = 'Record saved! Your best score for this nickname is on the leaderboard.';
        await loadLeaderboard();
    } catch (error) {
        leaderboardStatus.textContent = error.message || 'Could not save record. Please try again.';
    } finally {
        submit.disabled = false;
        submit.textContent = 'SAVE RECORD';
    }
});
document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && leaderboardScreen.classList.contains('active')) closeLeaderboard();
});



pauseBtn.addEventListener('click', () => {
    if (isPaused) resumeGame();
    else pauseGame();
});
resumeBtn.addEventListener('click', resumeGame);
pauseMenuBtn.addEventListener('click', showMainMenu);
document.addEventListener('visibilitychange', () => {
    if (document.hidden && isPlaying) pauseGame();
});

// Initial Draw to show player behind overlay
drawPlayer(ctx);
 + bestScore.toLocaleString();
    if (bestScoreValueEl) bestScoreValueEl.textContent = '

// Physics & Objects
const gravity = 0.15;
let particles = [];
let items = [];

// Load Logo Image
const domaLogo = new Image();
domaLogo.src = 'logo.jpg';

// The Player (Portfolio/Character)
const player = {
    x: canvas.width / 2,
    y: canvas.height - 120,
    width: 80,
    height: 90,
    vx: 0,
    speed: 1.2, // Acceleration
    friction: 0.85, // Smooth sliding
    targetX: canvas.width / 2, // For touch/mouse follow
    isFollowingTarget: false
};

// Keep the player inside the visible play area when the screen changes size.
window.addEventListener('resize', () => {
    player.y = canvas.height - 120;
    player.x = Math.max(30, Math.min(canvas.width - 30, player.x));
    player.targetX = Math.max(30, Math.min(canvas.width - 30, player.targetX));
});

// Domain Database
import { DOMAIN_TYPES } from './domain-catalog.js';

// Controls
const keys = { ArrowLeft: false, ArrowRight: false, a: false, d: false };
let agentControlTimeout = null;

function releaseAgentControls() {
    for (const key of Object.keys(keys)) keys[key] = false;
    player.isFollowingTarget = false;
    if (agentControlTimeout !== null) {
        clearTimeout(agentControlTimeout);
        agentControlTimeout = null;
    }
}

window.addEventListener('keydown', e => {
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (Object.prototype.hasOwnProperty.call(keys, key)) {
        keys[key] = true;
        if (isPlaying && (key === 'ArrowLeft' || key === 'ArrowRight')) e.preventDefault();
    }
    player.isFollowingTarget = false;
});
window.addEventListener('keyup', e => {
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (Object.prototype.hasOwnProperty.call(keys, key)) keys[key] = false;
});

// Prevent stuck movement if the browser loses focus while a key is held.
window.addEventListener('blur', () => {
    releaseAgentControls();
    player.vx = 0;
});

// Mouse/Touch controls
function handlePointer(e) {
    if (!isPlaying) return;
    const bounds = canvas.getBoundingClientRect();
    player.targetX = e.clientX - bounds.left;
    player.isFollowingTarget = true;
}
canvas.addEventListener('pointerdown', handlePointer);
canvas.addEventListener('pointermove', e => {
    if (e.pointerType === 'touch' || e.buttons === 1) handlePointer(e);
});

// --- Particle System ---
class Particle {
    constructor(x, y, color) {
        this.x = x;
        this.y = y;
        this.color = color;
        this.size = Math.random() * 4 + 2;
        this.vx = (Math.random() - 0.5) * 10;
        this.vy = (Math.random() - 0.5) * 10 - 2;
        this.life = 1.0;
        this.decay = Math.random() * 0.02 + 0.02;
    }
    update() {
        this.vy += gravity;
        this.x += this.vx;
        this.y += this.vy;
        this.life -= this.decay;
    }
    draw(ctx) {
        ctx.save();
        ctx.globalAlpha = this.life;
        ctx.fillStyle = this.color;
        ctx.shadowBlur = 10;
        ctx.shadowColor = this.color;
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }
}

const MAX_PARTICLES = 240;

function createExplosion(x, y, color, count = 15) {
    const availableSlots = Math.max(0, MAX_PARTICLES - particles.length);
    const particlesToCreate = Math.min(count, availableSlots);

    for (let i = 0; i < particlesToCreate; i++) {
        particles.push(new Particle(x, y, color));
    }
}

// --- Item Logic ---
class Item {
    constructor() {
        // Roll for type based on chance
        const totalWeight = DOMAIN_TYPES.reduce((sum, type) => sum + type.chance, 0);
        let roll = Math.random() * totalWeight;
        this.data = DOMAIN_TYPES[DOMAIN_TYPES.length - 1];

        for (const type of DOMAIN_TYPES) {
            roll -= type.chance;
            if (roll < 0) {
                this.data = type;
                break;
            }
        }

        this.id = `domain-${++itemSequence}`;
        this.width = Math.min(160, Math.max(110, canvas.width - 24));
        this.height = 40;
        this.x = Math.random() * Math.max(0, canvas.width - this.width);
        this.y = -60;
        
        this.vy = 0;
        
        // Wobble effect
        this.wobblePhase = Math.random() * Math.PI * 2;
        this.wobbleSpeed = 0.03;
        this.baseX = this.x;
    }

    update() {
        this.vy = 1.75 * difficultyBaseMultiplier * difficultyRampMultiplier;
        this.y += this.vy;
        this.x = this.baseX + Math.sin(frameCount * this.wobbleSpeed + this.wobblePhase) * 15;
    }

    draw(ctx) {
        ctx.save();
        // Glow effect
        ctx.shadowBlur = 15;
        ctx.shadowColor = this.data.color;
        
        // Background
        ctx.fillStyle = `rgba(10, 10, 25, 0.8)`;
        ctx.strokeStyle = this.data.color;
        ctx.lineWidth = 2;
        
        ctx.beginPath();
        ctx.roundRect(this.x, this.y, this.width, this.height, 8);
        ctx.fill();
        ctx.stroke();

        // Text
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 14px "Space Grotesk"';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(this.data.name, this.x + this.width/2, this.y + this.height/2, this.width - 12);
        
        // Value indicator
        if (this.data.type !== 'danger') {
            ctx.fillStyle = this.data.color;
            ctx.font = '10px "Space Grotesk"';
            ctx.fillText(`$${(this.data.points/1000).toFixed(1)}k`, this.x + this.width/2, this.y + this.height + 12);
        }

        ctx.restore();
    }
}

// --- Player Drawing ---
function drawPlayer(ctx) {
    ctx.save();
    // Tilt effect based on velocity
    let tilt = player.vx * 0.05;
    ctx.translate(player.x, player.y + player.height);
    ctx.rotate(tilt);
    ctx.translate(-player.x, -(player.y + player.height));

    // Suit Body
    ctx.fillStyle = '#1e293b'; // Dark blue suit
    ctx.beginPath();
    ctx.roundRect(player.x - 20, player.y + 30, 40, 60, 5);
    ctx.fill();

    // Tie
    ctx.fillStyle = '#ff0055'; // Neon red tie
    ctx.beginPath();
    ctx.moveTo(player.x - 5, player.y + 30);
    ctx.lineTo(player.x + 5, player.y + 30);
    ctx.lineTo(player.x, player.y + 60);
    ctx.fill();

    // Head
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(player.x, player.y + 15, 18, 0, Math.PI*2);
    ctx.fill();

    // VR/Crypto Glasses (Cyberpunk vibe)
    ctx.fillStyle = '#00f3ff';
    ctx.shadowBlur = 10;
    ctx.shadowColor = '#00f3ff';
    ctx.fillRect(player.x - 15, player.y + 8, 30, 8);
    ctx.shadowBlur = 0;

    // The Portfolio Briefcase (Floating slightly)
    let floatY = Math.sin(frameCount * 0.1) * 5;
    ctx.fillStyle = '#b026ff'; // Purple briefcase
    ctx.shadowBlur = 15;
    ctx.shadowColor = '#b026ff';
    ctx.beginPath();
    ctx.roundRect(player.x + 15, player.y + 40 + floatY, 35, 25, 4);
    ctx.fill();
    
    // Briefcase handle
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(player.x + 32, player.y + 40 + floatY, 6, Math.PI, 0);
    ctx.stroke();

    // Doma Logo on briefcase
    if (domaLogo.complete) {
        ctx.save();
        ctx.beginPath();
        // Create a clipping path to make the logo round
        ctx.arc(player.x + 32, player.y + 52 + floatY, 8, 0, Math.PI * 2);
        ctx.clip();
        // Draw the image
        ctx.drawImage(domaLogo, player.x + 24, player.y + 44 + floatY, 16, 16);
        ctx.restore();
        
        // Add a subtle border around the round logo
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(player.x + 32, player.y + 52 + floatY, 8, 0, Math.PI * 2);
        ctx.stroke();
    } else {
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 14px Arial';
        ctx.textAlign = 'center';
        ctx.fillText('D', player.x + 32, player.y + 57 + floatY);
    }

    ctx.restore();
}

// --- Game Loop ---
function update() {
    if (!isPlaying) return;

    // Physics Update
    if (player.isFollowingTarget) {
        // Move towards pointer
        let dist = player.targetX - player.x;
        player.vx += dist * 0.05;
    } else {
        // Keyboard movement
        if (keys.ArrowLeft || keys.a) player.vx -= player.speed;
        if (keys.ArrowRight || keys.d) player.vx += player.speed;
    }

    // Apply friction
    player.vx *= player.friction;
    player.x += player.vx;

    // Bounds
    if (player.x < 30) { player.x = 30; player.vx = 0; }
    if (player.x > canvas.width - 30) { player.x = canvas.width - 30; player.vx = 0; }

    if (difficultyRampMultiplier < 1.6) {
        difficultyRampMultiplier += 0.00008;
    }

    // ДИСТАНЦИОННЫЙ СПАВН:
    // Спавним новый предмет, только если список пуст ИЛИ последний предмет отлетел на minDistance
    let canSpawn = false;
    if (items.length === 0) {
        canSpawn = true;
    } else {
        let lastItem = items[items.length - 1];
        if (lastItem.y > minDistanceBetweenItems) {
            canSpawn = true;
        }
    }

    if (canSpawn) {
        items.push(new Item());
    }

    // Build the player hitbox once per frame instead of once per item.
    const playerHitbox = {
        x: player.x - 25,
        y: player.y,
        width: 50,
        height: 90
    };

    // Update Items & Collisions
    for (let i = items.length - 1; i >= 0; i--) {
        let item = items[i];
        item.update();

        // Collision Check (AABB)
        if (item.x < playerHitbox.x + playerHitbox.width &&
            item.x + item.width > playerHitbox.x &&
            item.y < playerHitbox.y + playerHitbox.height &&
            item.y + item.height > playerHitbox.y) {
            
            // Hit!
            createExplosion(item.x + item.width/2, item.y + item.height/2, item.data.color, 30);
            
            if (item.data.type === 'danger') {
                lives--;
                sessionStats.hazardsHit++;
                recordGameEvent('hazard_hit', { itemId: item.id, domain: item.data.name });
                updateUI();
                if (lives <= 0) {
                    gameOver();
                    return;
                }
            } else {
                score += item.data.points;
                sessionStats.collected++;
                recordGameEvent('domain_collected', { itemId: item.id, domain: item.data.name, points: item.data.points });
                scoreEl.style.transform = 'scale(1.5)';
                setTimeout(() => scoreEl.style.transform = 'scale(1)', 100);
                updateUI();
            }
            
            items.splice(i, 1);
            continue;
        }

        // Remove off-screen
        if (item.y > canvas.height + 100) {
            if (item.data.type !== 'danger') {
                lives--;
                sessionStats.missed++;
                recordGameEvent('domain_missed', { itemId: item.id, domain: item.data.name });
                updateUI();
                if (lives <= 0) {
                    gameOver();
                    return;
                }
            } else {
                sessionStats.hazardsAvoided++;
                recordGameEvent('hazard_avoided', { itemId: item.id, domain: item.data.name });
            }
            items.splice(i, 1);
        }
    }

    // Update Particles
    for (let i = particles.length - 1; i >= 0; i--) {
        particles[i].update();
        if (particles[i].life <= 0) {
            particles.splice(i, 1);
        }
    }

    draw();
    frameCount++;
    // Publish live observations at 10 Hz so event-driven agents do not read stale state.
    if (frameCount % 6 === 0) publishAgentState();
    animationId = requestAnimationFrame(update);
}

function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    
    items.forEach(item => item.draw(ctx));
    drawPlayer(ctx);
    particles.forEach(p => p.draw(ctx));
}

// --- Game Flow ---
function updateUI() {
    // Format score with commas
    scoreEl.innerText = '$' + Math.max(0, score).toLocaleString();
    
    let hearts = '';
    for(let i=0; i<3; i++) {
        hearts += i < lives ? '⚡' : '🌑';
    }
    livesEl.innerText = hearts;
    publishAgentState();
}

function startGame() {
    score = 0;
    lives = 3;
    items = [];
    particles = [];
    frameCount = 0;
    itemSequence = 0;
    sessionStats.collected = 0;
    sessionStats.missed = 0;
    sessionStats.hazardsHit = 0;
    sessionStats.hazardsAvoided = 0;
    sessionStartedAt = performance.now();
    sessionEndedAt = 0;
    pausedAt = 0;
    totalPausedMs = 0;
    isPaused = false;
    difficultyBaseMultiplier = selectedSpeedMultiplier;
    difficultyRampMultiplier = 1.0;
    minDistanceBetweenItems = 350;
    player.x = canvas.width / 2;
    player.vx = 0;
    player.targetX = player.x;

    pauseScreen.classList.remove('active');
    pauseBtn.textContent = 'PAUSE';
    pauseBtn.disabled = false;
    pauseBtn.hidden = false;
    startScreen.classList.remove('active');
    gameOverScreen.classList.remove('active');
    isPlaying = true;
    recordGameEvent('round_started', { speed: selectedSpeedMultiplier });
    window.trackDomaEvent?.('game_round_started');
    updateUI();
    update();
}

function gameOver() {
    isPlaying = false;
    isPaused = false;
    sessionEndedAt = performance.now();
    cancelAnimationFrame(animationId);
    finalScoreEl.innerText = '$' + Math.max(0, score).toLocaleString();
    pauseScreen.classList.remove('active');
    gameOverScreen.classList.add('active');
    pauseBtn.disabled = true;
    pauseBtn.hidden = true;
    pauseBtn.textContent = 'PAUSE';
    releaseAgentControls();
    recordGameEvent('round_ended', { score, lives });
    publishAgentState();
    window.trackDomaEvent?.('game_round_completed', { duration_ms: getElapsedMs() });
    // Always offer to save the completed run, including a zero-point result.
    // The leaderboard accepts non-negative scores and keeps each nickname's best score.
    setTimeout(() => openLeaderboard(true), 450);
}

function showMainMenu() {
    if (sessionStartedAt && !sessionEndedAt) sessionEndedAt = isPaused ? pausedAt : performance.now();
    isPlaying = false;
    isPaused = false;
    cancelAnimationFrame(animationId);
    pauseScreen.classList.remove('active');
    pauseBtn.disabled = true;
    pauseBtn.hidden = true;
    pauseBtn.textContent = 'PAUSE';
    startScreen.classList.add('active');
    gameOverScreen.classList.remove('active');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawPlayer(ctx);
    releaseAgentControls();
    recordGameEvent('returned_to_menu');
    publishAgentState();
}

// Browser-agent helpers expose observable game state and normal player controls only.
function getElapsedMs() {
    if (!sessionStartedAt) return 0;
    const stopAt = isPlaying ? performance.now() : (isPaused ? pausedAt : (sessionEndedAt || performance.now()));
    return Math.max(0, Math.round(stopAt - sessionStartedAt - totalPausedMs));
}

function recordGameEvent(type, details = {}) {
    lastEvent = { type, ...details, elapsedMs: getElapsedMs(), timestamp: new Date().toISOString() };
}

function getAgentGameState() {
    return {
        schemaVersion: 1,
        sequence: stateSequence,
        observedAt: new Date().toISOString(),
        status: isPlaying ? 'playing' : (isPaused ? 'paused' : (gameOverScreen.classList.contains('active') ? 'game_over' : 'menu')),
        score,
        scoreType: 'virtual_game_points',
        lives,
        startingLives: 3,
        speed: selectedSpeedMultiplier,
        elapsedMs: getElapsedMs(),
        frame: frameCount,
        stats: { ...sessionStats },
        lastEvent: { ...lastEvent },
        player: { x: Math.round(player.x), y: Math.round(player.y), targetX: Math.round(player.targetX), canvasWidth: canvas.width, canvasHeight: canvas.height },
        visibleItems: items.map(item => {
            const distanceToPlayer = Math.round(player.y - (item.y + item.height));
            return {
                id: item.id,
                name: item.data.name,
                type: item.data.type,
                points: item.data.points,
                x: Math.round(item.x),
                centerX: Math.round(item.x + item.width / 2),
                y: Math.round(item.y),
                width: item.width,
                height: item.height,
                horizontalDistanceToPlayer: Math.round(Math.abs((item.x + item.width / 2) - player.x)),
                distanceToPlayer,
                estimatedTimeToPlayerMs: item.vy > 0 && distanceToPlayer > 0
                    ? Math.round((distanceToPlayer / item.vy) * (1000 / 60))
                    : null
            };
        })
    };
}

function publishAgentState() {
    stateSequence++;
    const state = getAgentGameState();
    if (agentGameStatus) {
        agentGameStatus.textContent = `Game status: ${state.status.replace('_', ' ')}. Virtual score: ${state.score}. Lives: ${state.lives} of 3. Speed: x${state.speed}. Elapsed: ${Math.floor(state.elapsedMs / 1000)} seconds.`;
    }
    window.dispatchEvent(new CustomEvent('domacatcher:statechange', { detail: state }));
}

function pauseGame() {
    if (!isPlaying) return false;
    isPlaying = false;
    isPaused = true;
    pausedAt = performance.now();
    cancelAnimationFrame(animationId);
    releaseAgentControls();
    pauseScreen.classList.add('active');
    pauseBtn.textContent = 'RESUME';
    pauseBtn.disabled = false;
    recordGameEvent('round_paused');
    publishAgentState();
    return true;
}

function resumeGame() {
    if (!isPaused) return false;
    totalPausedMs += performance.now() - pausedAt;
    pausedAt = 0;
    isPaused = false;
    isPlaying = true;
    pauseScreen.classList.remove('active');
    pauseBtn.textContent = 'PAUSE';
    pauseBtn.disabled = false;
    recordGameEvent('round_resumed');
    publishAgentState();
    update();
    return true;
}

function agentMove(direction, durationMs = 350) {
    if (!isPlaying || (direction !== 'left' && direction !== 'right')) return false;
    releaseAgentControls();
    player.vx = 0;
    keys[direction === 'left' ? 'ArrowLeft' : 'ArrowRight'] = true;
    const duration = Number.isFinite(durationMs) ? Math.min(1200, Math.max(50, durationMs)) : 350;
    agentControlTimeout = setTimeout(releaseAgentControls, duration);
    return true;
}

function agentMoveTo(x, durationMs = 350) {
    if (!isPlaying || !Number.isFinite(x)) return false;
    releaseAgentControls();
    player.vx = 0;
    player.targetX = Math.max(30, Math.min(canvas.width - 30, x));
    player.isFollowingTarget = true;
    const duration = Number.isFinite(durationMs) ? Math.min(1200, Math.max(50, durationMs)) : 350;
    agentControlTimeout = setTimeout(releaseAgentControls, duration);
    return true;
}

// Agent controls remain explicit: browser agents use move/moveTo only.
function agentSelectSpeed(speed) {
    if (isPlaying || isPaused || !Number.isInteger(speed) || speed < 1 || speed > 5) return false;
    const button = document.querySelector(`.diff-btn[data-mult="${speed}"]`);
    if (!button) return false;
    button.click();
    return selectedSpeedMultiplier === speed;
}

function trackAgentApiUsage(method) {
    if (typeof window.trackDomaBrowserApiEvent === 'function') {
        window.trackDomaBrowserApiEvent(method);
    }
}

Object.defineProperty(window, 'DOMACatcherAgent', {
    configurable: false,
    enumerable: true,
    writable: false,
    value: Object.freeze({
        getState: getAgentGameState,
        getCapabilities: () => ({
            schemaVersion: 1,
            observationEvent: 'domacatcher:statechange',
            observationFrequencyHz: 10,
            controls: ['setSpeed', 'start', 'restart', 'pause', 'resume', 'move', 'moveTo', 'release'],
            safety: ['Read-only observations', 'Agent movement is explicit and time-bounded', 'No score or lives modification']
        }),
        start: () => { trackAgentApiUsage('start'); if (isPlaying || isPaused) return false; startGame(); return true; },
        restart: () => { trackAgentApiUsage('restart'); startGame(); return true; },
        setSpeed: (speed) => { trackAgentApiUsage('setSpeed'); return agentSelectSpeed(speed); },
        pause: () => { trackAgentApiUsage('pause'); return pauseGame(); },
        resume: () => { trackAgentApiUsage('resume'); return resumeGame(); },
        move: (direction, durationMs) => { trackAgentApiUsage('move'); return agentMove(direction, durationMs); },
        moveTo: (x, durationMs) => { trackAgentApiUsage('moveTo'); return agentMoveTo(x, durationMs); },
        release: () => { trackAgentApiUsage('release'); return releaseAgentControls(); }
    })
});

// Events
startBtn.addEventListener('click', startGame);
restartBtn.addEventListener('click', startGame);
backToMenuBtn.addEventListener('click', showMainMenu);
let menuPausedRound = false;
const gameMenuScreen = document.getElementById('gameMenuScreen');
const closeGameMenuBtn = document.getElementById('closeGameMenuBtn');
function openGameMenu() {
    menuPausedRound = isPlaying && !isPaused;
    if (menuPausedRound) pauseGame();
    window.trackDomaEvent?.('game_menu_opened');
    gameMenuScreen?.classList.add('active');
    gameMenuScreen?.setAttribute('aria-hidden', 'false');
    closeGameMenuBtn?.focus();
}
function closeGameMenu() {
    gameMenuScreen?.classList.remove('active');
    gameMenuScreen?.setAttribute('aria-hidden', 'true');
    if (menuPausedRound && isPaused) resumeGame();
    menuPausedRound = false;
    ingameMenuBtn?.focus();
}
ingameMenuBtn?.addEventListener('click', openGameMenu);
closeGameMenuBtn?.addEventListener('click', closeGameMenu);
gameMenuScreen?.addEventListener('click', event => {
    if (event.target === gameMenuScreen) closeGameMenu();
});
document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && gameMenuScreen?.classList.contains('active')) closeGameMenu();
});
const leaderboardEndpoint = '/api/leaderboard';
const leaderboardScreen = document.getElementById('leaderboardScreen');
const leaderboardList = document.getElementById('leaderboardList');
const leaderboardStatus = document.getElementById('leaderboardStatus');
const recordPrompt = document.getElementById('recordPrompt');
const recordForm = document.getElementById('recordForm');
let pendingRecordScore = 0;
async function loadLeaderboard() {
    leaderboardStatus.textContent = 'Loading scores…';
    try {
        const response = await fetch(leaderboardEndpoint, { method: 'GET' });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const data = await response.json();
        const rows = Array.isArray(data.leaderboard) ? data.leaderboard : [];
        leaderboardList.replaceChildren();
        if (!rows.length) {
            const li = document.createElement('li');
            li.className = 'leaderboard-empty';
            li.textContent = 'No records yet. Be the first!';
            leaderboardList.appendChild(li);
        } else {
            rows.forEach((row, index) => {
                const li = document.createElement('li');
                const name = document.createElement('span');
                name.textContent = row.nickname;
                const value = document.createElement('strong');
                value.className = 'leaderboard-score';
                value.textContent = '$' + Number(row.score).toLocaleString();
                li.append(name, value);
                leaderboardList.appendChild(li);
            });
        }
        leaderboardStatus.textContent = 'Top 50 players · shared leaderboard';
    } catch (error) {
        leaderboardStatus.textContent = 'Could not load leaderboard. Check your connection and try again.';
        leaderboardList.replaceChildren();
    }
}
function openLeaderboard(showPrompt = false) {
    window.trackDomaEvent?.('leaderboard_opened');
    gameMenuScreen?.classList.remove('active');
    gameMenuScreen?.setAttribute('aria-hidden', 'true');
    leaderboardScreen.classList.add('active');
    leaderboardScreen.setAttribute('aria-hidden', 'false');
    recordPrompt.hidden = !showPrompt;
    if (showPrompt) {
        pendingRecordScore = Math.max(0, Math.floor(score));
        document.getElementById('recordPromptText').textContent = 'Your portfolio reached $' + pendingRecordScore.toLocaleString() + '. Add a nickname to submit your record.';
        document.getElementById('recordNickname').focus();
    }
    loadLeaderboard();
}
function closeLeaderboard() {
    leaderboardScreen.classList.remove('active');
    leaderboardScreen.setAttribute('aria-hidden', 'true');
    recordPrompt.hidden = true;
    if (gameOverScreen.classList.contains('active')) {
        const home = document.getElementById('backToMenuBtn');
        if (home) home.focus();
    } else {
        if (leaderboardReturnFocus && leaderboardReturnFocus.isConnected) {
            leaderboardReturnFocus.focus();
        } else {
            ingameMenuBtn?.focus();
        }
    }
}
let leaderboardReturnFocus = ingameMenuBtn;
function openLeaderboardFrom(trigger) {
    if (trigger instanceof HTMLElement) leaderboardReturnFocus = trigger;
    openLeaderboard(false);
}
quickLeaderboardBtn.addEventListener('click', event => openLeaderboardFrom(event.currentTarget));
document.getElementById('closeLeaderboardBtn').addEventListener('click', closeLeaderboard);
document.getElementById('skipRecordBtn').addEventListener('click', () => { recordPrompt.hidden = true; });
document.getElementById('leaderboardRefreshBtn').addEventListener('click', loadLeaderboard);
leaderboardScreen.addEventListener('click', event => { if (event.target === leaderboardScreen) closeLeaderboard(); });
recordForm.addEventListener('submit', async event => {
    event.preventDefault();
    const nickname = document.getElementById('recordNickname').value.trim();
    const submit = recordForm.querySelector('button[type="submit"]');
    submit.disabled = true;
    submit.textContent = 'SAVING…';
    leaderboardStatus.textContent = 'Submitting your score…';
    try {
        const response = await fetch(leaderboardEndpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ nickname, score: pendingRecordScore })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Could not save record');
        recordPrompt.hidden = true;
        leaderboardStatus.textContent = 'Record saved! Your best score for this nickname is on the leaderboard.';
        await loadLeaderboard();
    } catch (error) {
        leaderboardStatus.textContent = error.message || 'Could not save record. Please try again.';
    } finally {
        submit.disabled = false;
        submit.textContent = 'SAVE RECORD';
    }
});
document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && leaderboardScreen.classList.contains('active')) closeLeaderboard();
});



pauseBtn.addEventListener('click', () => {
    if (isPaused) resumeGame();
    else pauseGame();
});
resumeBtn.addEventListener('click', resumeGame);
pauseMenuBtn.addEventListener('click', showMainMenu);
document.addEventListener('visibilitychange', () => {
    if (document.hidden && isPlaying) pauseGame();
});

// Initial Draw to show player behind overlay
drawPlayer(ctx);
 + bestScore.toLocaleString();
    if (dailyStreakValueEl) dailyStreakValueEl.textContent = dailyStreak.count + (dailyStreak.count === 1 ? ' DAY' : ' DAYS');
    if (comboValueEl) comboValueEl.textContent = comboCount ? String(comboCount) : '—';
    if (comboMultiplierEl) comboMultiplierEl.textContent = comboCount ? 'x' + comboMultiplier + ' MULTIPLIER' : 'CATCH STREAK';
}
function recordDailyPlay() {
    const today = new Date().toISOString().slice(0, 10);
    if (dailyStreak.lastDate !== today) {
        const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
        dailyStreak.count = dailyStreak.lastDate === yesterday ? dailyStreak.count + 1 : 1;
        dailyStreak.lastDate = today;
        try { localStorage.setItem('domaCatcherDailyStreak', JSON.stringify(dailyStreak)); } catch {}
    }
    renderProgress();
}
function updateCombo() {
    comboCount += 1;
    comboMultiplier = comboCount >= 10 ? 5 : comboCount >= 6 ? 3 : comboCount >= 3 ? 2 : 1;
}
function breakCombo() {
    comboCount = 0;
    comboMultiplier = 1;
}

// Physics & Objects
const gravity = 0.15;
let particles = [];
let items = [];

// Load Logo Image
const domaLogo = new Image();
domaLogo.src = 'logo.jpg';

// The Player (Portfolio/Character)
const player = {
    x: canvas.width / 2,
    y: canvas.height - 120,
    width: 80,
    height: 90,
    vx: 0,
    speed: 1.2, // Acceleration
    friction: 0.85, // Smooth sliding
    targetX: canvas.width / 2, // For touch/mouse follow
    isFollowingTarget: false
};

// Keep the player inside the visible play area when the screen changes size.
window.addEventListener('resize', () => {
    player.y = canvas.height - 120;
    player.x = Math.max(30, Math.min(canvas.width - 30, player.x));
    player.targetX = Math.max(30, Math.min(canvas.width - 30, player.targetX));
});

// Domain Database
import { DOMAIN_TYPES } from './domain-catalog.js';

// Controls
const keys = { ArrowLeft: false, ArrowRight: false, a: false, d: false };
let agentControlTimeout = null;

function releaseAgentControls() {
    for (const key of Object.keys(keys)) keys[key] = false;
    player.isFollowingTarget = false;
    if (agentControlTimeout !== null) {
        clearTimeout(agentControlTimeout);
        agentControlTimeout = null;
    }
}

window.addEventListener('keydown', e => {
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (Object.prototype.hasOwnProperty.call(keys, key)) {
        keys[key] = true;
        if (isPlaying && (key === 'ArrowLeft' || key === 'ArrowRight')) e.preventDefault();
    }
    player.isFollowingTarget = false;
});
window.addEventListener('keyup', e => {
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (Object.prototype.hasOwnProperty.call(keys, key)) keys[key] = false;
});

// Prevent stuck movement if the browser loses focus while a key is held.
window.addEventListener('blur', () => {
    releaseAgentControls();
    player.vx = 0;
});

// Mouse/Touch controls
function handlePointer(e) {
    if (!isPlaying) return;
    const bounds = canvas.getBoundingClientRect();
    player.targetX = e.clientX - bounds.left;
    player.isFollowingTarget = true;
}
canvas.addEventListener('pointerdown', handlePointer);
canvas.addEventListener('pointermove', e => {
    if (e.pointerType === 'touch' || e.buttons === 1) handlePointer(e);
});

// --- Particle System ---
class Particle {
    constructor(x, y, color) {
        this.x = x;
        this.y = y;
        this.color = color;
        this.size = Math.random() * 4 + 2;
        this.vx = (Math.random() - 0.5) * 10;
        this.vy = (Math.random() - 0.5) * 10 - 2;
        this.life = 1.0;
        this.decay = Math.random() * 0.02 + 0.02;
    }
    update() {
        this.vy += gravity;
        this.x += this.vx;
        this.y += this.vy;
        this.life -= this.decay;
    }
    draw(ctx) {
        ctx.save();
        ctx.globalAlpha = this.life;
        ctx.fillStyle = this.color;
        ctx.shadowBlur = 10;
        ctx.shadowColor = this.color;
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }
}

const MAX_PARTICLES = 240;

function createExplosion(x, y, color, count = 15) {
    const availableSlots = Math.max(0, MAX_PARTICLES - particles.length);
    const particlesToCreate = Math.min(count, availableSlots);

    for (let i = 0; i < particlesToCreate; i++) {
        particles.push(new Particle(x, y, color));
    }
}

// --- Item Logic ---
class Item {
    constructor() {
        // Roll for type based on chance
        const totalWeight = DOMAIN_TYPES.reduce((sum, type) => sum + type.chance, 0);
        let roll = Math.random() * totalWeight;
        this.data = DOMAIN_TYPES[DOMAIN_TYPES.length - 1];

        for (const type of DOMAIN_TYPES) {
            roll -= type.chance;
            if (roll < 0) {
                this.data = type;
                break;
            }
        }

        this.id = `domain-${++itemSequence}`;
        this.width = Math.min(160, Math.max(110, canvas.width - 24));
        this.height = 40;
        this.x = Math.random() * Math.max(0, canvas.width - this.width);
        this.y = -60;
        
        this.vy = 0;
        
        // Wobble effect
        this.wobblePhase = Math.random() * Math.PI * 2;
        this.wobbleSpeed = 0.03;
        this.baseX = this.x;
    }

    update() {
        this.vy = 1.75 * difficultyBaseMultiplier * difficultyRampMultiplier;
        this.y += this.vy;
        this.x = this.baseX + Math.sin(frameCount * this.wobbleSpeed + this.wobblePhase) * 15;
    }

    draw(ctx) {
        ctx.save();
        // Glow effect
        ctx.shadowBlur = 15;
        ctx.shadowColor = this.data.color;
        
        // Background
        ctx.fillStyle = `rgba(10, 10, 25, 0.8)`;
        ctx.strokeStyle = this.data.color;
        ctx.lineWidth = 2;
        
        ctx.beginPath();
        ctx.roundRect(this.x, this.y, this.width, this.height, 8);
        ctx.fill();
        ctx.stroke();

        // Text
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 14px "Space Grotesk"';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(this.data.name, this.x + this.width/2, this.y + this.height/2, this.width - 12);
        
        // Value indicator
        if (this.data.type !== 'danger') {
            ctx.fillStyle = this.data.color;
            ctx.font = '10px "Space Grotesk"';
            ctx.fillText(`$${(this.data.points/1000).toFixed(1)}k`, this.x + this.width/2, this.y + this.height + 12);
        }

        ctx.restore();
    }
}

// --- Player Drawing ---
function drawPlayer(ctx) {
    ctx.save();
    // Tilt effect based on velocity
    let tilt = player.vx * 0.05;
    ctx.translate(player.x, player.y + player.height);
    ctx.rotate(tilt);
    ctx.translate(-player.x, -(player.y + player.height));

    // Suit Body
    ctx.fillStyle = '#1e293b'; // Dark blue suit
    ctx.beginPath();
    ctx.roundRect(player.x - 20, player.y + 30, 40, 60, 5);
    ctx.fill();

    // Tie
    ctx.fillStyle = '#ff0055'; // Neon red tie
    ctx.beginPath();
    ctx.moveTo(player.x - 5, player.y + 30);
    ctx.lineTo(player.x + 5, player.y + 30);
    ctx.lineTo(player.x, player.y + 60);
    ctx.fill();

    // Head
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(player.x, player.y + 15, 18, 0, Math.PI*2);
    ctx.fill();

    // VR/Crypto Glasses (Cyberpunk vibe)
    ctx.fillStyle = '#00f3ff';
    ctx.shadowBlur = 10;
    ctx.shadowColor = '#00f3ff';
    ctx.fillRect(player.x - 15, player.y + 8, 30, 8);
    ctx.shadowBlur = 0;

    // The Portfolio Briefcase (Floating slightly)
    let floatY = Math.sin(frameCount * 0.1) * 5;
    ctx.fillStyle = '#b026ff'; // Purple briefcase
    ctx.shadowBlur = 15;
    ctx.shadowColor = '#b026ff';
    ctx.beginPath();
    ctx.roundRect(player.x + 15, player.y + 40 + floatY, 35, 25, 4);
    ctx.fill();
    
    // Briefcase handle
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(player.x + 32, player.y + 40 + floatY, 6, Math.PI, 0);
    ctx.stroke();

    // Doma Logo on briefcase
    if (domaLogo.complete) {
        ctx.save();
        ctx.beginPath();
        // Create a clipping path to make the logo round
        ctx.arc(player.x + 32, player.y + 52 + floatY, 8, 0, Math.PI * 2);
        ctx.clip();
        // Draw the image
        ctx.drawImage(domaLogo, player.x + 24, player.y + 44 + floatY, 16, 16);
        ctx.restore();
        
        // Add a subtle border around the round logo
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(player.x + 32, player.y + 52 + floatY, 8, 0, Math.PI * 2);
        ctx.stroke();
    } else {
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 14px Arial';
        ctx.textAlign = 'center';
        ctx.fillText('D', player.x + 32, player.y + 57 + floatY);
    }

    ctx.restore();
}

// --- Game Loop ---
function update() {
    if (!isPlaying) return;

    // Physics Update
    if (player.isFollowingTarget) {
        // Move towards pointer
        let dist = player.targetX - player.x;
        player.vx += dist * 0.05;
    } else {
        // Keyboard movement
        if (keys.ArrowLeft || keys.a) player.vx -= player.speed;
        if (keys.ArrowRight || keys.d) player.vx += player.speed;
    }

    // Apply friction
    player.vx *= player.friction;
    player.x += player.vx;

    // Bounds
    if (player.x < 30) { player.x = 30; player.vx = 0; }
    if (player.x > canvas.width - 30) { player.x = canvas.width - 30; player.vx = 0; }

    if (difficultyRampMultiplier < 1.6) {
        difficultyRampMultiplier += 0.00008;
    }

    // ДИСТАНЦИОННЫЙ СПАВН:
    // Спавним новый предмет, только если список пуст ИЛИ последний предмет отлетел на minDistance
    let canSpawn = false;
    if (items.length === 0) {
        canSpawn = true;
    } else {
        let lastItem = items[items.length - 1];
        if (lastItem.y > minDistanceBetweenItems) {
            canSpawn = true;
        }
    }

    if (canSpawn) {
        items.push(new Item());
    }

    // Build the player hitbox once per frame instead of once per item.
    const playerHitbox = {
        x: player.x - 25,
        y: player.y,
        width: 50,
        height: 90
    };

    // Update Items & Collisions
    for (let i = items.length - 1; i >= 0; i--) {
        let item = items[i];
        item.update();

        // Collision Check (AABB)
        if (item.x < playerHitbox.x + playerHitbox.width &&
            item.x + item.width > playerHitbox.x &&
            item.y < playerHitbox.y + playerHitbox.height &&
            item.y + item.height > playerHitbox.y) {
            
            // Hit!
            createExplosion(item.x + item.width/2, item.y + item.height/2, item.data.color, 30);
            
            if (item.data.type === 'danger') {
                lives--;
                sessionStats.hazardsHit++;
                recordGameEvent('hazard_hit', { itemId: item.id, domain: item.data.name });
                updateUI();
                if (lives <= 0) {
                    gameOver();
                    return;
                }
            } else {
                score += item.data.points;
                sessionStats.collected++;
                recordGameEvent('domain_collected', { itemId: item.id, domain: item.data.name, points: item.data.points });
                scoreEl.style.transform = 'scale(1.5)';
                setTimeout(() => scoreEl.style.transform = 'scale(1)', 100);
                updateUI();
            }
            
            items.splice(i, 1);
            continue;
        }

        // Remove off-screen
        if (item.y > canvas.height + 100) {
            if (item.data.type !== 'danger') {
                lives--;
                sessionStats.missed++;
                recordGameEvent('domain_missed', { itemId: item.id, domain: item.data.name });
                updateUI();
                if (lives <= 0) {
                    gameOver();
                    return;
                }
            } else {
                sessionStats.hazardsAvoided++;
                recordGameEvent('hazard_avoided', { itemId: item.id, domain: item.data.name });
            }
            items.splice(i, 1);
        }
    }

    // Update Particles
    for (let i = particles.length - 1; i >= 0; i--) {
        particles[i].update();
        if (particles[i].life <= 0) {
            particles.splice(i, 1);
        }
    }

    draw();
    frameCount++;
    // Publish live observations at 10 Hz so event-driven agents do not read stale state.
    if (frameCount % 6 === 0) publishAgentState();
    animationId = requestAnimationFrame(update);
}

function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    
    items.forEach(item => item.draw(ctx));
    drawPlayer(ctx);
    particles.forEach(p => p.draw(ctx));
}

// --- Game Flow ---
function updateUI() {
    // Format score with commas
    scoreEl.innerText = '$' + Math.max(0, score).toLocaleString();
    
    let hearts = '';
    for(let i=0; i<3; i++) {
        hearts += i < lives ? '⚡' : '🌑';
    }
    livesEl.innerText = hearts;
    publishAgentState();
}

function startGame() {
    score = 0;
    lives = 3;
    items = [];
    particles = [];
    frameCount = 0;
    itemSequence = 0;
    sessionStats.collected = 0;
    sessionStats.missed = 0;
    sessionStats.hazardsHit = 0;
    sessionStats.hazardsAvoided = 0;
    sessionStartedAt = performance.now();
    sessionEndedAt = 0;
    pausedAt = 0;
    totalPausedMs = 0;
    isPaused = false;
    difficultyBaseMultiplier = selectedSpeedMultiplier;
    difficultyRampMultiplier = 1.0;
    minDistanceBetweenItems = 350;
    player.x = canvas.width / 2;
    player.vx = 0;
    player.targetX = player.x;

    pauseScreen.classList.remove('active');
    pauseBtn.textContent = 'PAUSE';
    pauseBtn.disabled = false;
    pauseBtn.hidden = false;
    startScreen.classList.remove('active');
    gameOverScreen.classList.remove('active');
    isPlaying = true;
    recordGameEvent('round_started', { speed: selectedSpeedMultiplier });
    window.trackDomaEvent?.('game_round_started');
    updateUI();
    update();
}

function gameOver() {
    isPlaying = false;
    isPaused = false;
    sessionEndedAt = performance.now();
    cancelAnimationFrame(animationId);
    finalScoreEl.innerText = '$' + Math.max(0, score).toLocaleString();
    pauseScreen.classList.remove('active');
    gameOverScreen.classList.add('active');
    pauseBtn.disabled = true;
    pauseBtn.hidden = true;
    pauseBtn.textContent = 'PAUSE';
    releaseAgentControls();
    recordGameEvent('round_ended', { score, lives });
    publishAgentState();
    window.trackDomaEvent?.('game_round_completed', { duration_ms: getElapsedMs() });
    // Always offer to save the completed run, including a zero-point result.
    // The leaderboard accepts non-negative scores and keeps each nickname's best score.
    setTimeout(() => openLeaderboard(true), 450);
}

function showMainMenu() {
    if (sessionStartedAt && !sessionEndedAt) sessionEndedAt = isPaused ? pausedAt : performance.now();
    isPlaying = false;
    isPaused = false;
    cancelAnimationFrame(animationId);
    pauseScreen.classList.remove('active');
    pauseBtn.disabled = true;
    pauseBtn.hidden = true;
    pauseBtn.textContent = 'PAUSE';
    startScreen.classList.add('active');
    gameOverScreen.classList.remove('active');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawPlayer(ctx);
    releaseAgentControls();
    recordGameEvent('returned_to_menu');
    publishAgentState();
}

// Browser-agent helpers expose observable game state and normal player controls only.
function getElapsedMs() {
    if (!sessionStartedAt) return 0;
    const stopAt = isPlaying ? performance.now() : (isPaused ? pausedAt : (sessionEndedAt || performance.now()));
    return Math.max(0, Math.round(stopAt - sessionStartedAt - totalPausedMs));
}

function recordGameEvent(type, details = {}) {
    lastEvent = { type, ...details, elapsedMs: getElapsedMs(), timestamp: new Date().toISOString() };
}

function getAgentGameState() {
    return {
        schemaVersion: 1,
        sequence: stateSequence,
        observedAt: new Date().toISOString(),
        status: isPlaying ? 'playing' : (isPaused ? 'paused' : (gameOverScreen.classList.contains('active') ? 'game_over' : 'menu')),
        score,
        scoreType: 'virtual_game_points',
        lives,
        startingLives: 3,
        speed: selectedSpeedMultiplier,
        elapsedMs: getElapsedMs(),
        frame: frameCount,
        stats: { ...sessionStats },
        lastEvent: { ...lastEvent },
        player: { x: Math.round(player.x), y: Math.round(player.y), targetX: Math.round(player.targetX), canvasWidth: canvas.width, canvasHeight: canvas.height },
        visibleItems: items.map(item => {
            const distanceToPlayer = Math.round(player.y - (item.y + item.height));
            return {
                id: item.id,
                name: item.data.name,
                type: item.data.type,
                points: item.data.points,
                x: Math.round(item.x),
                centerX: Math.round(item.x + item.width / 2),
                y: Math.round(item.y),
                width: item.width,
                height: item.height,
                horizontalDistanceToPlayer: Math.round(Math.abs((item.x + item.width / 2) - player.x)),
                distanceToPlayer,
                estimatedTimeToPlayerMs: item.vy > 0 && distanceToPlayer > 0
                    ? Math.round((distanceToPlayer / item.vy) * (1000 / 60))
                    : null
            };
        })
    };
}

function publishAgentState() {
    stateSequence++;
    const state = getAgentGameState();
    if (agentGameStatus) {
        agentGameStatus.textContent = `Game status: ${state.status.replace('_', ' ')}. Virtual score: ${state.score}. Lives: ${state.lives} of 3. Speed: x${state.speed}. Elapsed: ${Math.floor(state.elapsedMs / 1000)} seconds.`;
    }
    window.dispatchEvent(new CustomEvent('domacatcher:statechange', { detail: state }));
}

function pauseGame() {
    if (!isPlaying) return false;
    isPlaying = false;
    isPaused = true;
    pausedAt = performance.now();
    cancelAnimationFrame(animationId);
    releaseAgentControls();
    pauseScreen.classList.add('active');
    pauseBtn.textContent = 'RESUME';
    pauseBtn.disabled = false;
    recordGameEvent('round_paused');
    publishAgentState();
    return true;
}

function resumeGame() {
    if (!isPaused) return false;
    totalPausedMs += performance.now() - pausedAt;
    pausedAt = 0;
    isPaused = false;
    isPlaying = true;
    pauseScreen.classList.remove('active');
    pauseBtn.textContent = 'PAUSE';
    pauseBtn.disabled = false;
    recordGameEvent('round_resumed');
    publishAgentState();
    update();
    return true;
}

function agentMove(direction, durationMs = 350) {
    if (!isPlaying || (direction !== 'left' && direction !== 'right')) return false;
    releaseAgentControls();
    player.vx = 0;
    keys[direction === 'left' ? 'ArrowLeft' : 'ArrowRight'] = true;
    const duration = Number.isFinite(durationMs) ? Math.min(1200, Math.max(50, durationMs)) : 350;
    agentControlTimeout = setTimeout(releaseAgentControls, duration);
    return true;
}

function agentMoveTo(x, durationMs = 350) {
    if (!isPlaying || !Number.isFinite(x)) return false;
    releaseAgentControls();
    player.vx = 0;
    player.targetX = Math.max(30, Math.min(canvas.width - 30, x));
    player.isFollowingTarget = true;
    const duration = Number.isFinite(durationMs) ? Math.min(1200, Math.max(50, durationMs)) : 350;
    agentControlTimeout = setTimeout(releaseAgentControls, duration);
    return true;
}

// Agent controls remain explicit: browser agents use move/moveTo only.
function agentSelectSpeed(speed) {
    if (isPlaying || isPaused || !Number.isInteger(speed) || speed < 1 || speed > 5) return false;
    const button = document.querySelector(`.diff-btn[data-mult="${speed}"]`);
    if (!button) return false;
    button.click();
    return selectedSpeedMultiplier === speed;
}

function trackAgentApiUsage(method) {
    if (typeof window.trackDomaBrowserApiEvent === 'function') {
        window.trackDomaBrowserApiEvent(method);
    }
}

Object.defineProperty(window, 'DOMACatcherAgent', {
    configurable: false,
    enumerable: true,
    writable: false,
    value: Object.freeze({
        getState: getAgentGameState,
        getCapabilities: () => ({
            schemaVersion: 1,
            observationEvent: 'domacatcher:statechange',
            observationFrequencyHz: 10,
            controls: ['setSpeed', 'start', 'restart', 'pause', 'resume', 'move', 'moveTo', 'release'],
            safety: ['Read-only observations', 'Agent movement is explicit and time-bounded', 'No score or lives modification']
        }),
        start: () => { trackAgentApiUsage('start'); if (isPlaying || isPaused) return false; startGame(); return true; },
        restart: () => { trackAgentApiUsage('restart'); startGame(); return true; },
        setSpeed: (speed) => { trackAgentApiUsage('setSpeed'); return agentSelectSpeed(speed); },
        pause: () => { trackAgentApiUsage('pause'); return pauseGame(); },
        resume: () => { trackAgentApiUsage('resume'); return resumeGame(); },
        move: (direction, durationMs) => { trackAgentApiUsage('move'); return agentMove(direction, durationMs); },
        moveTo: (x, durationMs) => { trackAgentApiUsage('moveTo'); return agentMoveTo(x, durationMs); },
        release: () => { trackAgentApiUsage('release'); return releaseAgentControls(); }
    })
});

// Events
startBtn.addEventListener('click', startGame);
restartBtn.addEventListener('click', startGame);
backToMenuBtn.addEventListener('click', showMainMenu);
let menuPausedRound = false;
const gameMenuScreen = document.getElementById('gameMenuScreen');
const closeGameMenuBtn = document.getElementById('closeGameMenuBtn');
function openGameMenu() {
    menuPausedRound = isPlaying && !isPaused;
    if (menuPausedRound) pauseGame();
    window.trackDomaEvent?.('game_menu_opened');
    gameMenuScreen?.classList.add('active');
    gameMenuScreen?.setAttribute('aria-hidden', 'false');
    closeGameMenuBtn?.focus();
}
function closeGameMenu() {
    gameMenuScreen?.classList.remove('active');
    gameMenuScreen?.setAttribute('aria-hidden', 'true');
    if (menuPausedRound && isPaused) resumeGame();
    menuPausedRound = false;
    ingameMenuBtn?.focus();
}
ingameMenuBtn?.addEventListener('click', openGameMenu);
closeGameMenuBtn?.addEventListener('click', closeGameMenu);
gameMenuScreen?.addEventListener('click', event => {
    if (event.target === gameMenuScreen) closeGameMenu();
});
document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && gameMenuScreen?.classList.contains('active')) closeGameMenu();
});
const leaderboardEndpoint = '/api/leaderboard';
const leaderboardScreen = document.getElementById('leaderboardScreen');
const leaderboardList = document.getElementById('leaderboardList');
const leaderboardStatus = document.getElementById('leaderboardStatus');
const recordPrompt = document.getElementById('recordPrompt');
const recordForm = document.getElementById('recordForm');
let pendingRecordScore = 0;
async function loadLeaderboard() {
    leaderboardStatus.textContent = 'Loading scores…';
    try {
        const response = await fetch(leaderboardEndpoint, { method: 'GET' });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const data = await response.json();
        const rows = Array.isArray(data.leaderboard) ? data.leaderboard : [];
        leaderboardList.replaceChildren();
        if (!rows.length) {
            const li = document.createElement('li');
            li.className = 'leaderboard-empty';
            li.textContent = 'No records yet. Be the first!';
            leaderboardList.appendChild(li);
        } else {
            rows.forEach((row, index) => {
                const li = document.createElement('li');
                const name = document.createElement('span');
                name.textContent = row.nickname;
                const value = document.createElement('strong');
                value.className = 'leaderboard-score';
                value.textContent = '$' + Number(row.score).toLocaleString();
                li.append(name, value);
                leaderboardList.appendChild(li);
            });
        }
        leaderboardStatus.textContent = 'Top 50 players · shared leaderboard';
    } catch (error) {
        leaderboardStatus.textContent = 'Could not load leaderboard. Check your connection and try again.';
        leaderboardList.replaceChildren();
    }
}
function openLeaderboard(showPrompt = false) {
    window.trackDomaEvent?.('leaderboard_opened');
    gameMenuScreen?.classList.remove('active');
    gameMenuScreen?.setAttribute('aria-hidden', 'true');
    leaderboardScreen.classList.add('active');
    leaderboardScreen.setAttribute('aria-hidden', 'false');
    recordPrompt.hidden = !showPrompt;
    if (showPrompt) {
        pendingRecordScore = Math.max(0, Math.floor(score));
        document.getElementById('recordPromptText').textContent = 'Your portfolio reached $' + pendingRecordScore.toLocaleString() + '. Add a nickname to submit your record.';
        document.getElementById('recordNickname').focus();
    }
    loadLeaderboard();
}
function closeLeaderboard() {
    leaderboardScreen.classList.remove('active');
    leaderboardScreen.setAttribute('aria-hidden', 'true');
    recordPrompt.hidden = true;
    if (gameOverScreen.classList.contains('active')) {
        const home = document.getElementById('backToMenuBtn');
        if (home) home.focus();
    } else {
        if (leaderboardReturnFocus && leaderboardReturnFocus.isConnected) {
            leaderboardReturnFocus.focus();
        } else {
            ingameMenuBtn?.focus();
        }
    }
}
let leaderboardReturnFocus = ingameMenuBtn;
function openLeaderboardFrom(trigger) {
    if (trigger instanceof HTMLElement) leaderboardReturnFocus = trigger;
    openLeaderboard(false);
}
quickLeaderboardBtn.addEventListener('click', event => openLeaderboardFrom(event.currentTarget));
document.getElementById('closeLeaderboardBtn').addEventListener('click', closeLeaderboard);
document.getElementById('skipRecordBtn').addEventListener('click', () => { recordPrompt.hidden = true; });
document.getElementById('leaderboardRefreshBtn').addEventListener('click', loadLeaderboard);
leaderboardScreen.addEventListener('click', event => { if (event.target === leaderboardScreen) closeLeaderboard(); });
recordForm.addEventListener('submit', async event => {
    event.preventDefault();
    const nickname = document.getElementById('recordNickname').value.trim();
    const submit = recordForm.querySelector('button[type="submit"]');
    submit.disabled = true;
    submit.textContent = 'SAVING…';
    leaderboardStatus.textContent = 'Submitting your score…';
    try {
        const response = await fetch(leaderboardEndpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ nickname, score: pendingRecordScore })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Could not save record');
        recordPrompt.hidden = true;
        leaderboardStatus.textContent = 'Record saved! Your best score for this nickname is on the leaderboard.';
        await loadLeaderboard();
    } catch (error) {
        leaderboardStatus.textContent = error.message || 'Could not save record. Please try again.';
    } finally {
        submit.disabled = false;
        submit.textContent = 'SAVE RECORD';
    }
});
document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && leaderboardScreen.classList.contains('active')) closeLeaderboard();
});



pauseBtn.addEventListener('click', () => {
    if (isPaused) resumeGame();
    else pauseGame();
});
resumeBtn.addEventListener('click', resumeGame);
pauseMenuBtn.addEventListener('click', showMainMenu);
document.addEventListener('visibilitychange', () => {
    if (document.hidden && isPlaying) pauseGame();
});

// Initial Draw to show player behind overlay
drawPlayer(ctx);
