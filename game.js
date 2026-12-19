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
const agentGameStatus = document.getElementById('agentGameStatus');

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
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
}
window.addEventListener('resize', resize);
resize();

// Game State
let isPlaying = false;
let score = 0;
let lives = 3;
let frameCount = 0;
let animationId;
let difficultyBaseMultiplier = 1.0;
let difficultyRampMultiplier = 1.0;
let minDistanceBetweenItems = 350; // Минимальное расстояние в пикселях между доменами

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
const DOMAIN_TYPES = [
    { name: "domapump.com", type: "rare", color: "#b026ff", points: 25000, chance: 0.05 },
    { name: "brag.com", type: "rare", color: "#b026ff", points: 15000, chance: 0.05 },
    { name: "software.ai", type: "legendary", color: "#facc15", points: 280000, chance: 0.02 },
    { name: "boner.com", type: "rare", color: "#b026ff", points: 12000, chance: 0.05 },
    { name: "domahub.xyz", type: "common", color: "#00f3ff", points: 500, chance: 0.1 },
    { name: "wines.xyz", type: "common", color: "#00f3ff", points: 300, chance: 0.1 },
    { name: "swimsuits.ai", type: "common", color: "#00f3ff", points: 450, chance: 0.1 },
    { name: "depin.ai", type: "rare", color: "#b026ff", points: 35000, chance: 0.05 },
    { name: "investors.xyz", type: "rare", color: "#b026ff", points: 20000, chance: 0.05 },
    { name: "unicorns.ai", type: "legendary", color: "#facc15", points: 150000, chance: 0.02 },
    { name: "terabytes.ai", type: "common", color: "#00f3ff", points: 800, chance: 0.08 },
    { name: "preprogrammed.com", type: "common", color: "#00f3ff", points: 600, chance: 0.08 },
    { name: "whiskey.xyz", type: "common", color: "#00f3ff", points: 400, chance: 0.1 },
    { name: "foundations.xyz", type: "common", color: "#00f3ff", points: 350, chance: 0.1 },
    { name: "straincode.com", type: "common", color: "#00f3ff", points: 250, chance: 0.1 },
    { name: "continents.ai", type: "common", color: "#00f3ff", points: 900, chance: 0.08 },
    { name: "saving.xyz", type: "common", color: "#00f3ff", points: 150, chance: 0.1 },
    { name: "rights.xyz", type: "common", color: "#00f3ff", points: 550, chance: 0.1 },
    { name: "hightech.xyz", type: "rare", color: "#b026ff", points: 45000, chance: 0.04 },
    { name: "retaildrugs.com", type: "common", color: "#00f3ff", points: 700, chance: 0.08 },
    { name: "mishka.ai", type: "common", color: "#00f3ff", points: 300, chance: 0.1 },
    { name: "cryptobancs.com", type: "legendary", color: "#facc15", points: 500000, chance: 0.01 },
    { name: "taxattorneys.xyz", type: "common", color: "#00f3ff", points: 1200, chance: 0.05 },
    { name: "moneyups.com", type: "rare", color: "#b026ff", points: 18000, chance: 0.05 },
    { name: "coingems.xyz", type: "rare", color: "#b026ff", points: 22000, chance: 0.05 },
    { name: "inshallah.co", type: "rare", color: "#b026ff", points: 77777, chance: 0.03 },
    { name: "fixwallets.com", type: "common", color: "#00f3ff", points: 400, chance: 0.1 },
    { name: "tokenbay.xyz", type: "common", color: "#00f3ff", points: 650, chance: 0.1 },
    { name: "discordwallets.com", type: "rare", color: "#b026ff", points: 30000, chance: 0.04 },
    { name: "consumertoken.com", type: "common", color: "#00f3ff", points: 500, chance: 0.1 },
    { name: "optionalize.com", type: "common", color: "#00f3ff", points: 450, chance: 0.1 },
    { name: "carleasing.xyz", type: "common", color: "#00f3ff", points: 850, chance: 0.08 },
    { name: "joykings.com", type: "rare", color: "#b026ff", points: 15000, chance: 0.05 },
    { name: "multichains.xyz", type: "common", color: "#00f3ff", points: 950, chance: 0.08 },
    { name: "tokenfactory.xyz", type: "rare", color: "#b026ff", points: 28000, chance: 0.04 },
    { name: "hyperchains.xyz", type: "rare", color: "#b026ff", points: 33000, chance: 0.04 },
    { name: "bigideaai.com", type: "common", color: "#00f3ff", points: 1100, chance: 0.05 },
    { name: "rugpull.xyz", type: "danger", color: "#ff0055", points: -50000, chance: 0.15 }
];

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
    if (keys.hasOwnProperty(e.key)) keys[e.key] = true;
    player.isFollowingTarget = false;
});
window.addEventListener('keyup', e => {
    if (keys.hasOwnProperty(e.key)) keys[e.key] = false;
});

// Prevent stuck movement if the browser loses focus while a key is held.
window.addEventListener('blur', () => {
    releaseAgentControls();
    player.vx = 0;
});

// Mouse/Touch controls
function handlePointer(e) {
    if (!isPlaying) return;
    player.targetX = e.clientX;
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

        this.width = 160;
        this.height = 40;
        this.x = Math.random() * (canvas.width - this.width);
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
        ctx.fillText(this.data.name, this.x + this.width/2, this.y + this.height/2);
        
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
                updateUI();
                // Screen shake effect could go here
                if (lives <= 0) {
                    gameOver();
                    return;
                }
            } else {
                score += item.data.points;
                // Pop score effect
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
                updateUI();
                if (lives <= 0) {
                    gameOver();
                    return;
                }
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
    difficultyBaseMultiplier = selectedSpeedMultiplier;
    difficultyRampMultiplier = 1.0;
    minDistanceBetweenItems = 350;
    player.x = canvas.width / 2;
    player.vx = 0;
    
    updateUI();
    startScreen.classList.remove('active');
    gameOverScreen.classList.remove('active');
    
    isPlaying = true;
    publishAgentState();
    update();
}

function gameOver() {
    isPlaying = false;
    cancelAnimationFrame(animationId);
    finalScoreEl.innerText = '$' + Math.max(0, score).toLocaleString();
    gameOverScreen.classList.add('active');
    releaseAgentControls();
    publishAgentState();
}

function showMainMenu() {
    isPlaying = false;
    cancelAnimationFrame(animationId);
    startScreen.classList.add('active');
    gameOverScreen.classList.remove('active');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawPlayer(ctx);
    releaseAgentControls();
    publishAgentState();
}

// Browser-agent helpers expose real state and ordinary movement only.
function getAgentGameState() {
    return {
        status: isPlaying ? 'playing' : (gameOverScreen.classList.contains('active') ? 'game_over' : 'menu'),
        score,
        lives,
        speed: selectedSpeedMultiplier,
        frame: frameCount,
        player: { x: Math.round(player.x), y: Math.round(player.y), canvasWidth: canvas.width, canvasHeight: canvas.height },
        visibleItems: items.map(item => ({
            name: item.data.name,
            type: item.data.type,
            points: item.data.points,
            x: Math.round(item.x),
            y: Math.round(item.y),
            width: item.width,
            height: item.height
        }))
    };
}

function publishAgentState() {
    const state = getAgentGameState();
    if (agentGameStatus) {
        agentGameStatus.textContent = `Game status: ${state.status.replace('_', ' ')}. Virtual score: ${state.score}. Lives: ${state.lives} of 3. Speed: x${state.speed}.`;
    }
    window.dispatchEvent(new CustomEvent('domacatcher:statechange', { detail: state }));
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

function agentSelectSpeed(speed) {
    if (isPlaying || !Number.isInteger(speed) || speed < 1 || speed > 5) return false;
    const button = document.querySelector(`.diff-btn[data-mult="${speed}"]`);
    if (!button) return false;
    button.click();
    return selectedSpeedMultiplier === speed;
}

Object.defineProperty(window, 'DOMACatcherAgent', {
    configurable: false,
    enumerable: true,
    writable: false,
    value: Object.freeze({
        getState: getAgentGameState,
        start: () => { if (isPlaying) return false; startGame(); return true; },
        restart: () => { startGame(); return true; },
        setSpeed: agentSelectSpeed,
        move: agentMove,
        moveTo: agentMoveTo,
        release: releaseAgentControls
    })
});

// Events
startBtn.addEventListener('click', startGame);
restartBtn.addEventListener('click', startGame);
backToMenuBtn.addEventListener('click', showMainMenu);
ingameMenuBtn.addEventListener('click', showMainMenu);

// Initial Draw to show player behind overlay
drawPlayer(ctx);
