// ============================================================
// 3D PINBALL GAME
// Three.js rendering + custom 2D physics on table surface
// ============================================================

// --- Constants ---
const TABLE_WIDTH = 10;
const TABLE_HEIGHT = 20;
const TABLE_TILT = 0.10; // radians (~5.7 degrees)
const WALL_HEIGHT = 0.8;
const WALL_THICKNESS = 0.3;
const BALL_RADIUS = 0.28;
const GRAVITY = 9.0;
const RESTITUTION = 0.6;
const WALL_RESTITUTION = 0.5;
const BUMPER_RESTITUTION = 1.5;
const FLIPPER_LENGTH = 2.5;
const FLIPPER_REST_ANGLE = 0.45; // radians from horizontal
const FLIPPER_ACTIVE_ANGLE = -0.5;
const FLIPPER_SPEED = 15; // radians per second
const FLIPPER_HIT_BOOST = 18;
const LAUNCH_CHANNEL_X = TABLE_WIDTH / 2 - 0.5;
const LAUNCH_Y = -TABLE_HEIGHT / 2 + 1.5;
const MAX_BALL_SPEED = 40;
const DRAIN_Y = -TABLE_HEIGHT / 2 - 1;

// --- 2D Vector ---
class Vec2 {
    constructor(x = 0, y = 0) { this.x = x; this.y = y; }
    clone() { return new Vec2(this.x, this.y); }
    add(v) { return new Vec2(this.x + v.x, this.y + v.y); }
    sub(v) { return new Vec2(this.x - v.x, this.y - v.y); }
    scale(s) { return new Vec2(this.x * s, this.y * s); }
    dot(v) { return this.x * v.x + this.y * v.y; }
    len() { return Math.sqrt(this.x * this.x + this.y * this.y); }
    normalize() { const l = this.len(); return l > 0 ? this.scale(1 / l) : new Vec2(); }
    rotate(angle) {
        const c = Math.cos(angle), s = Math.sin(angle);
        return new Vec2(this.x * c - this.y * s, this.x * s + this.y * c);
    }
}

// --- Sound Manager (Web Audio API) ---
class SoundManager {
    constructor() {
        this.ctx = null;
        this.enabled = true;
    }

    init() {
        try {
            this.ctx = new (window.AudioContext || window.webkitAudioContext)();
        } catch (e) {
            this.enabled = false;
        }
    }

    play(type) {
        if (!this.enabled || !this.ctx) return;
        try {
            const now = this.ctx.currentTime;
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            osc.connect(gain);
            gain.connect(this.ctx.destination);

            switch (type) {
                case 'bumper':
                    osc.type = 'sine';
                    osc.frequency.setValueAtTime(800, now);
                    osc.frequency.exponentialRampToValueAtTime(400, now + 0.15);
                    gain.gain.setValueAtTime(0.25, now);
                    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
                    osc.start(now);
                    osc.stop(now + 0.15);
                    break;
                case 'wall':
                    osc.type = 'triangle';
                    osc.frequency.setValueAtTime(300, now);
                    osc.frequency.exponentialRampToValueAtTime(150, now + 0.08);
                    gain.gain.setValueAtTime(0.15, now);
                    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
                    osc.start(now);
                    osc.stop(now + 0.08);
                    break;
                case 'flipper':
                    osc.type = 'square';
                    osc.frequency.setValueAtTime(200, now);
                    osc.frequency.exponentialRampToValueAtTime(100, now + 0.06);
                    gain.gain.setValueAtTime(0.12, now);
                    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
                    osc.start(now);
                    osc.stop(now + 0.06);
                    break;
                case 'launch':
                    osc.type = 'sawtooth';
                    osc.frequency.setValueAtTime(100, now);
                    osc.frequency.exponentialRampToValueAtTime(600, now + 0.2);
                    gain.gain.setValueAtTime(0.2, now);
                    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
                    osc.start(now);
                    osc.stop(now + 0.3);
                    break;
                case 'drain':
                    osc.type = 'sine';
                    osc.frequency.setValueAtTime(400, now);
                    osc.frequency.exponentialRampToValueAtTime(80, now + 0.5);
                    gain.gain.setValueAtTime(0.2, now);
                    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
                    osc.start(now);
                    osc.stop(now + 0.5);
                    break;
                case 'gameover':
                    osc.type = 'sine';
                    osc.frequency.setValueAtTime(500, now);
                    osc.frequency.exponentialRampToValueAtTime(100, now + 0.8);
                    gain.gain.setValueAtTime(0.25, now);
                    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.8);
                    osc.start(now);
                    osc.stop(now + 0.8);
                    break;
                case 'score':
                    osc.type = 'sine';
                    osc.frequency.setValueAtTime(600, now);
                    osc.frequency.setValueAtTime(900, now + 0.05);
                    gain.gain.setValueAtTime(0.15, now);
                    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
                    osc.start(now);
                    osc.stop(now + 0.12);
                    break;
            }
        } catch (e) { /* ignore audio errors */ }
    }
}

// --- Wall (line segment) ---
class Wall {
    constructor(x1, y1, x2, y2) {
        this.p1 = new Vec2(x1, y1);
        this.p2 = new Vec2(x2, y2);
        const d = this.p2.sub(this.p1);
        this.normal = new Vec2(-d.y, d.x).normalize();
        this.length = d.len();
    }
}

// --- Bumper (circle) ---
class Bumper {
    constructor(x, y, radius, points) {
        this.pos = new Vec2(x, y);
        this.radius = radius;
        this.points = points || 100;
        this.hitTimer = 0;
        this.mesh = null;
    }
}

// --- Flipper ---
class Flipper {
    constructor(pivotX, pivotY, side) {
        this.pivot = new Vec2(pivotX, pivotY);
        this.side = side; // 'left' or 'right'
        this.length = FLIPPER_LENGTH;
        this.active = false;

        if (side === 'left') {
            // Left flipper: extends right, swings from down-right to up-right
            this.restAngle = -FLIPPER_REST_ANGLE;   // ~-0.45 (pointing right-down)
            this.activeAngle = FLIPPER_REST_ANGLE;   // ~+0.45 (pointing right-up)
            this.currentAngle = this.restAngle;
        } else {
            // Right flipper: extends left, swings from down-left to up-left
            this.restAngle = Math.PI + FLIPPER_REST_ANGLE;   // ~3.59 (pointing left-down)
            this.activeAngle = Math.PI - FLIPPER_REST_ANGLE;  // ~2.69 (pointing left-up)
            this.currentAngle = this.restAngle;
        }
        this.angularVelocity = 0;
        this.mesh = null;
    }

    getTip() {
        return new Vec2(
            this.pivot.x + Math.cos(this.currentAngle) * this.length,
            this.pivot.y + Math.sin(this.currentAngle) * this.length
        );
    }

    update(dt) {
        const target = this.active ? this.activeAngle : this.restAngle;
        const diff = target - this.currentAngle;
        const prevAngle = this.currentAngle;

        if (Math.abs(diff) < 0.01) {
            this.currentAngle = target;
            this.angularVelocity = 0;
        } else {
            const speed = this.active ? FLIPPER_SPEED * 1.5 : FLIPPER_SPEED;
            this.currentAngle += Math.sign(diff) * speed * dt;
            // Clamp
            if ((diff > 0 && this.currentAngle > target) ||
                (diff < 0 && this.currentAngle < target)) {
                this.currentAngle = target;
            }
            this.angularVelocity = (this.currentAngle - prevAngle) / dt;
        }
    }
}

// --- Main Game ---
class PinballGame {
    constructor() {
        this.score = 0;
        this.highScore = parseInt(localStorage.getItem('pinball_highscore') || '0');
        this.lives = 3;
        this.combo = 1;
        this.comboTimer = 0;
        this.ballInPlay = false;
        this.gameOver = false;
        this.gameStarted = false;
        this.launchPower = 0;
        this.isCharging = false;

        // Ball state
        this.ballPos = new Vec2(0, 0);
        this.ballVel = new Vec2(0, 0);

        // Game objects
        this.walls = [];
        this.bumpers = [];
        this.flippers = [];
        this.targets = [];

        // Three.js
        this.scene = null;
        this.camera = null;
        this.renderer = null;
        this.ballMesh = null;
        this.tableMesh = null;
        this.clock = new THREE.Clock();

        // Input
        this.keys = {};

        // Effects
        this.particles = [];
        this.scorePopups = [];

        // Sound
        this.sound = new SoundManager();

        // DOM
        this.scoreEl = document.getElementById('score-value');
        this.livesEl = document.getElementById('lives-value');
        this.comboEl = document.getElementById('combo-display');
        this.comboValEl = document.getElementById('combo-value');
        this.launchBarEl = document.getElementById('launch-bar');
        this.launchPowerEl = document.getElementById('launch-power');
        this.messageOverlay = document.getElementById('message-overlay');
        this.messageTitle = document.getElementById('message-title');
        this.messageText = document.getElementById('message-text');
        this.messageHint = document.getElementById('message-hint');
        this.startScreen = document.getElementById('start-screen');
        this.startBtn = document.getElementById('start-btn');

        this.initThreeJS();
        this.buildTable();
        this.initInput();
        this.updateUI();
        this.animate();
    }

    // ===================== THREE.JS SETUP =====================
    initThreeJS() {
        const canvas = document.getElementById('game-canvas');
        this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
        this.renderer.setSize(window.innerWidth, window.innerHeight);
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.2;

        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0x0a0a1a);
        this.scene.fog = new THREE.Fog(0x0a0a1a, 30, 50);

        // Camera - looking down at table from player perspective
        this.camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 100);
        this.camera.position.set(0, 18, 14);
        this.camera.lookAt(0, 0, -2);

        // Lighting
        const ambient = new THREE.AmbientLight(0x334466, 0.4);
        this.scene.add(ambient);

        const mainLight = new THREE.DirectionalLight(0xffeedd, 0.8);
        mainLight.position.set(5, 15, 5);
        mainLight.castShadow = true;
        mainLight.shadow.mapSize.width = 1024;
        mainLight.shadow.mapSize.height = 1024;
        mainLight.shadow.camera.near = 1;
        mainLight.shadow.camera.far = 40;
        mainLight.shadow.camera.left = -10;
        mainLight.shadow.camera.right = 10;
        mainLight.shadow.camera.top = 15;
        mainLight.shadow.camera.bottom = -15;
        this.scene.add(mainLight);

        // Colored accent lights
        const light1 = new THREE.PointLight(0xff4444, 0.6, 15);
        light1.position.set(-3, 3, -5);
        this.scene.add(light1);

        const light2 = new THREE.PointLight(0x4444ff, 0.6, 15);
        light2.position.set(3, 3, -5);
        this.scene.add(light2);

        const light3 = new THREE.PointLight(0xffaa00, 0.5, 12);
        light3.position.set(0, 3, 3);
        this.scene.add(light3);

        // Handle resize
        window.addEventListener('resize', () => {
            this.camera.aspect = window.innerWidth / window.innerHeight;
            this.camera.updateProjectionMatrix();
            this.renderer.setSize(window.innerWidth, window.innerHeight);
        });
    }

    // ===================== TABLE CONSTRUCTION =====================
    buildTable() {
        const hw = TABLE_WIDTH / 2;
        const hh = TABLE_HEIGHT / 2;

        // --- Table surface ---
        const tableGeo = new THREE.BoxGeometry(TABLE_WIDTH + 1, 0.3, TABLE_HEIGHT + 1);
        const tableMat = new THREE.MeshStandardMaterial({
            color: 0x1a1a3a,
            roughness: 0.3,
            metalness: 0.1,
        });
        this.tableMesh = new THREE.Mesh(tableGeo, tableMat);
        this.tableMesh.receiveShadow = true;
        this.tableMesh.rotation.x = -TABLE_TILT;
        this.tableMesh.position.y = -0.15;
        this.scene.add(this.tableMesh);

        // Table group (rotated with tilt)
        this.tableGroup = new THREE.Group();
        this.tableGroup.rotation.x = -TABLE_TILT;
        this.scene.add(this.tableGroup);

        // --- Playing field surface decoration ---
        const fieldGeo = new THREE.PlaneGeometry(TABLE_WIDTH - 0.2, TABLE_HEIGHT - 0.2);
        const fieldMat = new THREE.MeshStandardMaterial({
            color: 0x151530,
            roughness: 0.5,
            metalness: 0.05,
        });
        const fieldMesh = new THREE.Mesh(fieldGeo, fieldMat);
        fieldMesh.rotation.x = -Math.PI / 2;
        fieldMesh.position.y = 0.01;
        fieldMesh.receiveShadow = true;
        this.tableGroup.add(fieldMesh);

        // --- Decorative lines on table ---
        this.addTableDecorations();

        // --- Walls ---
        const wallMat = new THREE.MeshStandardMaterial({
            color: 0x3a3a6a,
            roughness: 0.4,
            metalness: 0.3,
            emissive: 0x111133,
            emissiveIntensity: 0.2,
        });

        // Wall builder helper
        const addWallMesh = (x, z, w, d) => {
            const geo = new THREE.BoxGeometry(w, WALL_HEIGHT, d);
            const mesh = new THREE.Mesh(geo, wallMat);
            mesh.position.set(x, WALL_HEIGHT / 2, z);
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            this.tableGroup.add(mesh);
        };

        // Left wall
        addWallMesh(-hw - WALL_THICKNESS / 2, 0, WALL_THICKNESS, TABLE_HEIGHT + WALL_THICKNESS * 2);
        this.walls.push(new Wall(-hw, -hh, -hw, hh));

        // Right wall
        addWallMesh(hw + WALL_THICKNESS / 2, 0, WALL_THICKNESS, TABLE_HEIGHT + WALL_THICKNESS * 2);
        this.walls.push(new Wall(hw, hh, hw, -hh));

        // Top wall
        addWallMesh(0, -hh - WALL_THICKNESS / 2, TABLE_WIDTH + WALL_THICKNESS * 2, WALL_THICKNESS);
        this.walls.push(new Wall(-hw, hh, hw, hh));

        // Bottom walls (with drain gap in the center)
        const drainGap = 2.8;
        const bottomWallLen = hw - drainGap / 2;
        // Bottom left: from x=-hw to x=-drainGap/2, at y=-hh -> 3D z = hh
        const blCenterX = (-hw + (-drainGap / 2)) / 2;
        addWallMesh(blCenterX, hh + WALL_THICKNESS / 2, bottomWallLen, WALL_THICKNESS);
        this.walls.push(new Wall(-hw, -hh, -drainGap / 2, -hh));
        // Bottom right: from x=drainGap/2 to x=hw, at y=-hh -> 3D z = hh
        const brCenterX = (drainGap / 2 + hw) / 2;
        addWallMesh(brCenterX, hh + WALL_THICKNESS / 2, bottomWallLen, WALL_THICKNESS);
        this.walls.push(new Wall(drainGap / 2, -hh, hw, -hh));

        // --- Guide walls near flippers ---
        // Left guide
        const lgx1 = -hw + 0.3, lgy1 = -hh + 5;
        const lgx2 = -2.8, lgy2 = -hh + 2;
        this.walls.push(new Wall(lgx1, lgy1, lgx2, lgy2));
        this.addWallSegmentMesh(lgx1, lgy1, lgx2, lgy2, wallMat);

        // Right guide
        const rgx1 = hw - 0.3, rgy1 = -hh + 5;
        const rgx2 = 2.8, rgy2 = -hh + 2;
        this.walls.push(new Wall(rgx1, rgy1, rgx2, rgy2));
        this.addWallSegmentMesh(rgx1, rgy1, rgx2, rgy2, wallMat);

        // --- Launch channel ---
        // Separating wall between launch channel and main field
        const lcx = hw - 1.0;
        // Physics wall from near bottom to upper area
        const lcYBottom = -hh + 0.5;
        const lcYTop = hh * 0.65;
        this.walls.push(new Wall(lcx, lcYBottom, lcx, lcYTop));
        // 3D mesh: z = -(lcYBottom+lcYTop)/2, depth = lcYTop - lcYBottom
        const lcMeshZ = -(lcYBottom + lcYTop) / 2;
        const lcMeshD = lcYTop - lcYBottom;
        addWallMesh(lcx, lcMeshZ, 0.15, lcMeshD);

        // Launch channel top curve - guides ball back into play
        this.walls.push(new Wall(lcx, lcYTop, hw - 0.3, hh - 0.5));
        this.addWallSegmentMesh(lcx, lcYTop, hw - 0.3, hh - 0.5, wallMat);

        // --- Bumpers ---
        const bumperMat = new THREE.MeshStandardMaterial({
            color: 0xff3366,
            emissive: 0xff1144,
            emissiveIntensity: 0.5,
            roughness: 0.3,
            metalness: 0.6,
        });

        const bumperPositions = [
            { x: -1.5, y: 4.0, r: 0.6, pts: 100 },
            { x: 1.5, y: 4.5, r: 0.6, pts: 100 },
            { x: 0, y: 6.0, r: 0.7, pts: 150 },
            { x: -2.5, y: 7.0, r: 0.5, pts: 100 },
            { x: 2.5, y: 6.5, r: 0.5, pts: 100 },
            { x: 0, y: 2.0, r: 0.5, pts: 200 },
        ];

        bumperPositions.forEach(b => {
            const bumper = new Bumper(b.x, b.y, b.r, b.pts);
            const geo = new THREE.CylinderGeometry(b.r, b.r, 0.6, 16);
            const mesh = new THREE.Mesh(geo, bumperMat.clone());
            mesh.position.set(b.x, 0.3, -b.y);
            mesh.castShadow = true;
            bumper.mesh = mesh;
            this.tableGroup.add(mesh);
            this.bumpers.push(bumper);
        });

        // --- Targets (rectangular bumpers on sides) ---
        const targetMat = new THREE.MeshStandardMaterial({
            color: 0x44aaff,
            emissive: 0x2266cc,
            emissiveIntensity: 0.4,
            roughness: 0.4,
            metalness: 0.5,
        });

        const targetDefs = [
            { x1: -hw + 0.3, y1: 2, x2: -hw + 0.3, y2: 4, pts: 250 },
            { x1: hw - 1.3, y1: 2, x2: hw - 1.3, y2: 4, pts: 250 },
        ];

        targetDefs.forEach(t => {
            this.walls.push(new Wall(t.x1, t.y1, t.x2, t.y2));
            const len = Math.sqrt((t.x2 - t.x1) ** 2 + (t.y2 - t.y1) ** 2);
            const cx = (t.x1 + t.x2) / 2, cy = (t.y1 + t.y2) / 2;
            const geo = new THREE.BoxGeometry(0.25, 0.5, len);
            const mesh = new THREE.Mesh(geo, targetMat);
            mesh.position.set(cx, 0.25, -cy);
            mesh.castShadow = true;
            this.tableGroup.add(mesh);
            this.targets.push({ wall: this.walls[this.walls.length - 1], points: t.pts, mesh, hitTimer: 0 });
        });

        // --- Flippers ---
        const flipperMat = new THREE.MeshStandardMaterial({
            color: 0xffaa00,
            emissive: 0xff8800,
            emissiveIntensity: 0.3,
            roughness: 0.3,
            metalness: 0.7,
        });

        const leftFlipper = new Flipper(-1.8, -hh + 1.8, 'left');
        const rightFlipper = new Flipper(1.8, -hh + 1.8, 'right');

        [leftFlipper, rightFlipper].forEach(f => {
            // Flipper paddle shape
            const shape = new THREE.Shape();
            shape.moveTo(0, -0.2);
            shape.lineTo(FLIPPER_LENGTH, -0.12);
            shape.lineTo(FLIPPER_LENGTH, 0.12);
            shape.lineTo(0, 0.2);
            shape.closePath();

            const extSettings = { depth: 0.3, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 2 };
            const geo = new THREE.ExtrudeGeometry(shape, extSettings);
            geo.rotateX(-Math.PI / 2);
            geo.translate(0, 0.15, 0);

            const mesh = new THREE.Mesh(geo, flipperMat.clone());
            mesh.castShadow = true;
            f.mesh = mesh;
            this.tableGroup.add(mesh);

            // Pivot indicator
            const pivotGeo = new THREE.CylinderGeometry(0.25, 0.25, 0.4, 12);
            const pivotMesh = new THREE.Mesh(pivotGeo, flipperMat);
            pivotMesh.position.set(f.pivot.x, 0.2, -f.pivot.y);
            this.tableGroup.add(pivotMesh);
        });

        this.flippers = [leftFlipper, rightFlipper];

        // --- Ball ---
        const ballGeo = new THREE.SphereGeometry(BALL_RADIUS, 24, 24);
        const ballMat = new THREE.MeshStandardMaterial({
            color: 0xdddddd,
            roughness: 0.1,
            metalness: 0.9,
        });
        this.ballMesh = new THREE.Mesh(ballGeo, ballMat);
        this.ballMesh.castShadow = true;
        this.ballMesh.visible = false;
        this.tableGroup.add(this.ballMesh);

        // Ball glow
        const glowGeo = new THREE.SphereGeometry(BALL_RADIUS * 1.4, 16, 16);
        const glowMat = new THREE.MeshBasicMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0.1,
        });
        this.ballGlow = new THREE.Mesh(glowGeo, glowMat);
        this.ballMesh.add(this.ballGlow);

        // Particle system for trail
        this.trailParticles = [];
    }

    addTableDecorations() {
        // Center diamond pattern
        const lineMat = new THREE.MeshBasicMaterial({ color: 0x2a2a5a });
        const points = [
            new Vec2(0, 0), new Vec2(-1.5, 3),
            new Vec2(-1.5, 3), new Vec2(0, 6),
            new Vec2(0, 6), new Vec2(1.5, 3),
            new Vec2(1.5, 3), new Vec2(0, 0),
        ];
        for (let i = 0; i < points.length; i += 2) {
            this.addLineMesh(points[i].x, points[i].y, points[i + 1].x, points[i + 1].y, lineMat, 0.05);
        }

        // Scoring lanes indicators at top
        for (let i = -2; i <= 2; i++) {
            const geo = new THREE.PlaneGeometry(0.3, 1.2);
            const mat = new THREE.MeshStandardMaterial({
                color: i === 0 ? 0xff4466 : 0x3355aa,
                emissive: i === 0 ? 0xff2244 : 0x2244aa,
                emissiveIntensity: 0.3,
            });
            const mesh = new THREE.Mesh(geo, mat);
            mesh.rotation.x = -Math.PI / 2;
            mesh.position.set(i * 1.2, 0.02, -8.5);
            this.tableGroup.add(mesh);
        }
    }

    addLineMesh(x1, y1, x2, y2, mat, width = 0.08) {
        const dx = x2 - x1, dy = y2 - y1;
        const len = Math.sqrt(dx * dx + dy * dy);
        const angle = Math.atan2(dx, dy);
        const geo = new THREE.PlaneGeometry(width, len);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.rotation.x = -Math.PI / 2;
        mesh.rotation.z = -angle;
        mesh.position.set((x1 + x2) / 2, 0.02, -(y1 + y2) / 2);
        this.tableGroup.add(mesh);
    }

    addWallSegmentMesh(x1, y1, x2, y2, mat) {
        const dx = x2 - x1, dy = y2 - y1;
        const len = Math.sqrt(dx * dx + dy * dy);
        const angle = Math.atan2(dx, dy);
        const geo = new THREE.BoxGeometry(WALL_THICKNESS, WALL_HEIGHT, len);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set((x1 + x2) / 2, WALL_HEIGHT / 2, -(y1 + y2) / 2);
        mesh.rotation.y = -angle;
        mesh.castShadow = true;
        this.tableGroup.add(mesh);
    }

    // ===================== INPUT =====================
    initInput() {
        document.addEventListener('keydown', (e) => {
            this.keys[e.code] = true;

            if (!this.gameStarted) return;

            if (e.code === 'Space' && this.ballInPlay === false && !this.gameOver) {
                this.isCharging = true;
                this.launchPower = 0;
                this.launchBarEl.classList.remove('hidden');
            }
        });

        document.addEventListener('keyup', (e) => {
            this.keys[e.code] = false;

            if (e.code === 'Space' && this.isCharging) {
                this.launchBall();
            }

            if (e.code === 'KeyR' && this.gameOver) {
                this.resetGame();
            }
        });

        this.startBtn.addEventListener('click', () => {
            this.startGame();
        });

        // Touch controls for mobile
        let leftTouch = false, rightTouch = false;
        document.addEventListener('touchstart', (e) => {
            if (!this.gameStarted) return;
            for (const touch of e.changedTouches) {
                if (touch.clientX < window.innerWidth / 2) {
                    leftTouch = true;
                    this.keys['ArrowLeft'] = true;
                } else {
                    rightTouch = true;
                    this.keys['ArrowRight'] = true;
                }
            }
            if (!this.ballInPlay && !this.gameOver) {
                this.isCharging = true;
                this.launchPower = 0;
                this.launchBarEl.classList.remove('hidden');
            }
        });
        document.addEventListener('touchend', (e) => {
            for (const touch of e.changedTouches) {
                if (touch.clientX < window.innerWidth / 2) {
                    leftTouch = false;
                    this.keys['ArrowLeft'] = false;
                } else {
                    rightTouch = false;
                    this.keys['ArrowRight'] = false;
                }
            }
            if (this.isCharging) {
                this.launchBall();
            }
        });
    }

    // ===================== GAME STATE =====================
    startGame() {
        this.sound.init();
        this.startScreen.classList.add('hidden');
        this.gameStarted = true;
        this.resetGame();
    }

    resetGame() {
        this.score = 0;
        this.lives = 3;
        this.combo = 1;
        this.comboTimer = 0;
        this.gameOver = false;
        this.ballInPlay = false;
        this.ballMesh.visible = false;
        this.messageOverlay.classList.add('hidden');
        this.updateUI();
    }

    launchBall() {
        if (!this.isCharging || this.ballInPlay || this.gameOver) return;
        this.isCharging = false;
        this.launchBarEl.classList.add('hidden');

        const power = Math.max(0.3, this.launchPower);
        this.ballPos = new Vec2(LAUNCH_CHANNEL_X, LAUNCH_Y);
        this.ballVel = new Vec2(0, power * 25 + 8);
        this.ballInPlay = true;
        this.ballMesh.visible = true;
        this.sound.play('launch');
    }

    loseLife() {
        this.lives--;
        this.combo = 1;
        this.comboTimer = 0;
        this.ballInPlay = false;
        this.ballMesh.visible = false;
        this.sound.play('drain');
        this.updateUI();

        if (this.lives <= 0) {
            this.gameOver = true;
            if (this.score > this.highScore) {
                this.highScore = this.score;
                localStorage.setItem('pinball_highscore', this.highScore.toString());
            }
            setTimeout(() => {
                this.sound.play('gameover');
                this.showMessage('GAME OVER', `最终得分: ${this.score}`, '按 R 重新开始');
            }, 600);
        } else {
            setTimeout(() => {
                this.showMessage('BALL LOST', `剩余球数: ${this.lives}`, '按空格键发射新球');
                setTimeout(() => this.messageOverlay.classList.add('hidden'), 2000);
            }, 400);
        }
    }

    addScore(points, worldX, worldY) {
        const earned = points * this.combo;
        this.score += earned;
        this.comboTimer = 3; // 3 seconds combo window
        this.sound.play('score');
        this.updateUI();
        this.showScorePopup(earned, worldX, worldY);
    }

    showScorePopup(points, wx, wy) {
        // Project 3D position to screen
        const vec = new THREE.Vector3(wx, 0.5, -wy);
        this.tableGroup.localToWorld(vec);
        vec.project(this.camera);
        const x = (vec.x * 0.5 + 0.5) * window.innerWidth;
        const y = (-vec.y * 0.5 + 0.5) * window.innerHeight;

        const el = document.createElement('div');
        el.className = 'score-popup';
        el.textContent = '+' + points;
        el.style.left = x + 'px';
        el.style.top = y + 'px';
        document.getElementById('ui-overlay').appendChild(el);
        setTimeout(() => el.remove(), 1000);
    }

    showMessage(title, text, hint) {
        this.messageTitle.textContent = title;
        this.messageText.textContent = text;
        this.messageHint.textContent = hint || '';
        this.messageOverlay.classList.remove('hidden');
    }

    updateUI() {
        this.scoreEl.textContent = this.score.toLocaleString();
        let livesStr = '';
        for (let i = 0; i < this.lives; i++) livesStr += '\u25CF ';
        this.livesEl.textContent = livesStr.trim();

        if (this.combo > 1) {
            this.comboEl.classList.remove('hidden');
            this.comboValEl.textContent = 'x' + this.combo;
        } else {
            this.comboEl.classList.add('hidden');
        }
    }

    // ===================== PHYSICS UPDATE =====================
    updatePhysics(dt) {
        if (!this.ballInPlay) return;

        dt = Math.min(dt, 1 / 30);
        const substeps = 4;
        const subDt = dt / substeps;

        for (let step = 0; step < substeps; step++) {
            // Gravity (table tilt pulls ball in -y direction)
            this.ballVel.y -= GRAVITY * subDt;

            // Friction
            const friction = 0.998;
            this.ballVel = this.ballVel.scale(friction);

            // Clamp velocity
            const speed = this.ballVel.len();
            if (speed > MAX_BALL_SPEED) {
                this.ballVel = this.ballVel.normalize().scale(MAX_BALL_SPEED);
            }

            // Update position
            this.ballPos = this.ballPos.add(this.ballVel.scale(subDt));

            // Collision detection
            this.collideBallWalls();
            this.collideBallBumpers();
            this.collideBallFlippers();
        }

        // Check drain
        if (this.ballPos.y < DRAIN_Y) {
            this.loseLife();
        }
    }

    collideBallWalls() {
        for (let i = 0; i < this.walls.length; i++) {
            const wall = this.walls[i];
            const seg = wall.p2.sub(wall.p1);
            const segLenSq = seg.dot(seg);
            if (segLenSq < 0.001) continue;

            const d = this.ballPos.sub(wall.p1);
            let t = d.dot(seg) / segLenSq;
            t = Math.max(0, Math.min(1, t));

            const closestPt = new Vec2(
                wall.p1.x + seg.x * t,
                wall.p1.y + seg.y * t
            );

            const diff = this.ballPos.sub(closestPt);
            const dist = diff.len();

            if (dist < BALL_RADIUS && dist > 0.001) {
                const normal = diff.normalize();
                // Push ball out
                this.ballPos = closestPt.add(normal.scale(BALL_RADIUS));
                // Reflect velocity
                const velDotN = this.ballVel.dot(normal);
                if (velDotN < 0) {
                    this.ballVel = this.ballVel.sub(normal.scale(velDotN * (1 + WALL_RESTITUTION)));
                    this.sound.play('wall');
                }

                // Check if it's a target wall
                for (const target of this.targets) {
                    if (target.wall === wall && target.hitTimer <= 0) {
                        this.addScore(target.points, this.ballPos.x, this.ballPos.y);
                        target.hitTimer = 0.3;
                        target.mesh.material.emissiveIntensity = 1.5;
                    }
                }
            }
        }
    }

    collideBallBumpers() {
        for (const bumper of this.bumpers) {
            const diff = this.ballPos.sub(bumper.pos);
            const dist = diff.len();
            const minDist = BALL_RADIUS + bumper.radius;

            if (dist < minDist && dist > 0.001) {
                const normal = diff.normalize();
                this.ballPos = bumper.pos.add(normal.scale(minDist));

                const velDotN = this.ballVel.dot(normal);
                if (velDotN < 0) {
                    this.ballVel = this.ballVel.sub(normal.scale(velDotN * (1 + BUMPER_RESTITUTION)));
                    // Minimum bounce speed
                    const bounceSpeed = this.ballVel.len();
                    if (bounceSpeed < 8) {
                        this.ballVel = this.ballVel.normalize().scale(8);
                    }
                }

                if (bumper.hitTimer <= 0) {
                    this.addScore(bumper.points, bumper.pos.x, bumper.pos.y);
                    bumper.hitTimer = 0.2;
                    this.sound.play('bumper');
                    this.spawnParticles(bumper.pos.x, bumper.pos.y, bumper.mesh.material.color);
                }
            }
        }
    }

    collideBallFlippers() {
        for (const flipper of this.flippers) {
            const tip = flipper.getTip();
            const seg = tip.sub(flipper.pivot);
            const segLenSq = seg.dot(seg);
            if (segLenSq < 0.001) continue;

            const d = this.ballPos.sub(flipper.pivot);
            let t = d.dot(seg) / segLenSq;
            t = Math.max(0, Math.min(1, t));

            const closestPt = new Vec2(
                flipper.pivot.x + seg.x * t,
                flipper.pivot.y + seg.y * t
            );

            // Flipper has thickness
            const flipperRadius = 0.2 + (1 - t) * 0.08;
            const diff = this.ballPos.sub(closestPt);
            const dist = diff.len();
            const minDist = BALL_RADIUS + flipperRadius;

            if (dist < minDist && dist > 0.001) {
                const normal = diff.normalize();
                this.ballPos = closestPt.add(normal.scale(minDist));

                // Flipper velocity at contact point
                const contactDist = t * flipper.length;
                const flipperVelAtContact = flipper.angularVelocity * contactDist;
                const tangent = seg.normalize();
                const flipperVel = new Vec2(-tangent.y, tangent.x).scale(flipperVelAtContact);

                const relVel = this.ballVel.sub(flipperVel);
                const relDotN = relVel.dot(normal);

                if (relDotN < 0) {
                    this.ballVel = this.ballVel.sub(normal.scale(relDotN * (1 + RESTITUTION)));

                    // Extra boost if flipper is actively swinging
                    if (flipper.active && Math.abs(flipper.angularVelocity) > 2) {
                        const boost = normal.scale(FLIPPER_HIT_BOOST * Math.abs(flipper.angularVelocity) / FLIPPER_SPEED);
                        this.ballVel = this.ballVel.add(boost);
                        this.combo = Math.min(this.combo + 1, 10);
                        this.comboTimer = 4;
                        this.updateUI();
                    }

                    this.sound.play('flipper');
                }
            }
        }
    }

    // ===================== PARTICLES =====================
    spawnParticles(x, y, color) {
        for (let i = 0; i < 8; i++) {
            const angle = Math.random() * Math.PI * 2;
            const speed = 2 + Math.random() * 4;
            const geo = new THREE.SphereGeometry(0.06, 6, 6);
            const mat = new THREE.MeshBasicMaterial({
                color: color || new THREE.Color(0xff4466),
                transparent: true,
            });
            const mesh = new THREE.Mesh(geo, mat);
            mesh.position.set(x, 0.3, -y);
            this.tableGroup.add(mesh);
            this.particles.push({
                mesh,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed,
                life: 0.5 + Math.random() * 0.3,
            });
        }
    }

    updateParticles(dt) {
        for (let i = this.particles.length - 1; i >= 0; i--) {
            const p = this.particles[i];
            p.life -= dt;
            p.mesh.position.x += p.vx * dt;
            p.mesh.position.z -= p.vy * dt;
            p.mesh.position.y += 2 * dt;
            p.mesh.material.opacity = Math.max(0, p.life * 2);
            if (p.life <= 0) {
                this.tableGroup.remove(p.mesh);
                p.mesh.geometry.dispose();
                p.mesh.material.dispose();
                this.particles.splice(i, 1);
            }
        }
    }

    // ===================== UPDATE =====================
    update(dt) {
        if (!this.gameStarted) return;

        // Launch power charging
        if (this.isCharging) {
            this.launchPower = Math.min(1, this.launchPower + dt * 1.2);
            this.launchPowerEl.style.height = (this.launchPower * 100) + '%';
        }

        // Combo timer
        if (this.comboTimer > 0) {
            this.comboTimer -= dt;
            if (this.comboTimer <= 0) {
                this.combo = 1;
                this.updateUI();
            }
        }

        // Flipper input
        const leftActive = this.keys['ArrowLeft'] || this.keys['KeyA'];
        const rightActive = this.keys['ArrowRight'] || this.keys['KeyD'];
        this.flippers[0].active = !!leftActive;
        this.flippers[1].active = !!rightActive;

        // Update flippers
        for (const f of this.flippers) {
            f.update(dt);
        }

        // Update physics
        this.updatePhysics(dt);

        // Update bumper hit timers
        for (const b of this.bumpers) {
            if (b.hitTimer > 0) {
                b.hitTimer -= dt;
                const scale = 1 + b.hitTimer * 2;
                b.mesh.scale.set(scale, 1, scale);
                b.mesh.material.emissiveIntensity = 0.5 + b.hitTimer * 3;
            } else {
                b.mesh.scale.set(1, 1, 1);
                b.mesh.material.emissiveIntensity = 0.5;
            }
        }

        // Update target hit timers
        for (const t of this.targets) {
            if (t.hitTimer > 0) {
                t.hitTimer -= dt;
                t.mesh.material.emissiveIntensity = 0.4 + t.hitTimer * 4;
            } else {
                t.mesh.material.emissiveIntensity = 0.4;
            }
        }

        // Update particles
        this.updateParticles(dt);

        // Update 3D meshes
        this.updateMeshes();
    }

    updateMeshes() {
        // Ball
        if (this.ballInPlay) {
            this.ballMesh.position.set(this.ballPos.x, BALL_RADIUS + 0.01, -this.ballPos.y);
            // Rotate ball based on velocity
            const speed = this.ballVel.len();
            if (speed > 0.1) {
                this.ballMesh.rotateX(this.ballVel.y * 0.02);
                this.ballMesh.rotateZ(-this.ballVel.x * 0.02);
            }
        }

        // Flippers
        for (const f of this.flippers) {
            if (f.mesh) {
                f.mesh.position.set(f.pivot.x, 0, -f.pivot.y);
                f.mesh.rotation.y = f.currentAngle;
            }
        }
    }

    // ===================== RENDER LOOP =====================
    animate() {
        requestAnimationFrame(() => this.animate());

        const dt = Math.min(this.clock.getDelta(), 0.05);
        this.update(dt);
        this.renderer.render(this.scene, this.camera);
    }
}

// --- Start game on load ---
window.addEventListener('DOMContentLoaded', () => {
    new PinballGame();
});
