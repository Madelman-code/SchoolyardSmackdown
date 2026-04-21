// ============================================================
//               🎓 SCHOOLYARD SMACKDOWN 🎓
//        A Vampire Survivors-like Rogue-like Game
//    Paste this entire script into Chrome DevTools Console
//          (F12 → Console tab → Paste → Enter)
//      Best on about:blank or any webpage
// ============================================================

(function() {
    'use strict';

    // ---- BOOTSTRAP ----
    document.title = 'Schoolyard Smackdown';
    document.body.innerHTML = '';
    Object.assign(document.body.style, {
        margin: '0', padding: '0', overflow: 'hidden',
        background: '#0a0a1a', userSelect: 'none'
    });

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    canvas.style.display = 'block';
    canvas.style.cursor = 'default';
    document.body.appendChild(canvas);

    function resize() {
        canvas.width = innerWidth;
        canvas.height = innerHeight;
    }
    resize();
    addEventListener('resize', resize);

    // ---- CONSTANTS ----
    const MAP_W = 5000, MAP_H = 5000;
    const TILE = 80;
    // Dynamic enemy cap: starts low, scales up with game time
    function getMaxEnemies() {
        // Starts at 15, grows by ~5 per 10 seconds, caps at 300
        return Math.min(300, 15 + Math.floor(gameTime / 10) * 5);
    }

    const STATES = { MENU: 0, PLAYING: 1, LEVEL_UP: 2, GAME_OVER: 3, PAUSED: 5 };

    // ---- AUDIO ----
    let audioCtx = null;
    function ensureAudio() {
        if (!audioCtx) {
            try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); }
            catch(e) { /* no audio support */ }
        }
        if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
    }

    function sfx(freq, dur, type, vol) {
        if (!audioCtx) return;
        try {
            const o = audioCtx.createOscillator();
            const g = audioCtx.createGain();
            o.type = type || 'square';
            o.frequency.value = freq;
            g.gain.setValueAtTime(vol || 0.08, audioCtx.currentTime);
            g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
            o.connect(g); g.connect(audioCtx.destination);
            o.start(); o.stop(audioCtx.currentTime + dur);
        } catch(e) {}
    }

    const SFX = {
        shoot: () => sfx(600, 0.06, 'triangle', 0.06),
        hit: () => sfx(200, 0.08, 'sawtooth', 0.07),
        kill: () => sfx(500, 0.12, 'triangle', 0.08),
        xp: () => sfx(1100, 0.05, 'sine', 0.04),
        levelUp: () => { sfx(523,0.12,'sine',0.1); setTimeout(()=>sfx(659,0.12,'sine',0.1),80); setTimeout(()=>sfx(784,0.18,'sine',0.1),160); },
        playerHit: () => sfx(120, 0.15, 'sawtooth', 0.12),
        boss: () => { sfx(80,0.4,'sawtooth',0.15); setTimeout(()=>sfx(60,0.4,'sawtooth',0.12),200); },
        buy: () => { sfx(880,0.1,'sine',0.08); setTimeout(()=>sfx(1100,0.12,'sine',0.08),100); },
    };

    // ---- UTILS ----
    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const ang = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);
    const lerp = (a, b, t) => a + (b - a) * t;
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const rng = (lo, hi) => Math.random() * (hi - lo) + lo;
    const pick = arr => arr[Math.floor(Math.random() * arr.length)];

    // ---- INPUT ----
    const keys = {};
    const mouse = { x: 0, y: 0, clicked: false };
    addEventListener('keydown', e => { keys[e.code] = true; e.preventDefault(); });
    addEventListener('keyup', e => { keys[e.code] = false; });
    canvas.addEventListener('mousemove', e => { mouse.x = e.clientX; mouse.y = e.clientY; });
    canvas.addEventListener('mousedown', e => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.clicked = true; });
    canvas.addEventListener('click', e => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.clicked = true; });

    function keyPressed(code) {
        if (keys[code]) { keys[code] = false; return true; }
        return false;
    }

    // ---- GAME STATE ----
    let state = STATES.MENU;
    let cam = { x: 0, y: 0, shakeAmt: 0 };
    let player, enemies, projectiles, gems, particles, dmgTexts, hazards, enemyBullets, totems;
    let gameTime, frameCount, kills, bossesAlive;
    let levelUpChoices = [];
    
    // ---- RUN-SPECIFIC UPGRADES (Replaces Gold Shop) ----
    let runUps = {};
    function runLv(id) { return runUps[id] || 0; }

    const META_DEFS = [
        { id: 'hp',     name: 'Max HP',       per: 15, max: 10, costs: [50,100,200,350,500,700,1000,1400,1800,2500] },
        { id: 'spd',    name: 'Move Speed',    per: 0.3, max: 5,  costs: [100,250,500,1000,2000] },
        { id: 'dmg',    name: 'Damage',        per: 0.08, max: 5, costs: [100,250,500,1000,2000] },
        { id: 'pickup', name: 'Pickup Range',  per: 12, max: 5,  costs: [50,150,300,600,1200] },
        { id: 'xp',     name: 'XP Gain',       per: 0.08, max: 5, costs: [80,200,400,800,1600] },
        { id: 'armor',  name: 'Armor',         per: 1, max: 5,   costs: [100,250,500,1000,2000] },
        { id: 'regen',  name: 'HP Regen',      per: 0.4, max: 5, costs: [80,200,400,800,1600] },
    ];

    // ---- COMPUTED PLAYER STATS ----
    function getStats() {
        let s = {
            maxHp: 100 + runLv('hp') * 15,
            speed: 3.2 + runLv('spd') * 0.3,
            dmgMult: 1 + runLv('dmg') * 0.08,
            pickupRange: 55 + runLv('pickup') * 12,
            xpMult: 1 + runLv('xp') * 0.08,
            armor: runLv('armor') * 1,
            regen: runLv('regen') * 0.4,
            areaMult: 1,
        };
        if (player) {
            for (const p of player.passives) {
                const d = PASSIVE_DEFS[p.id];
                if (d.stat === 'speed') s.speed += d.val * p.lv;
                if (d.stat === 'pickup') s.pickupRange += d.val * p.lv;
                if (d.stat === 'xp') s.xpMult += d.val * p.lv;
                if (d.stat === 'maxHp') s.maxHp += d.val * p.lv;
                if (d.stat === 'dmg') s.dmgMult += d.val * p.lv;
                if (d.stat === 'area') s.areaMult += d.val * p.lv;
                if (d.stat === 'regen') s.regen += d.val * p.lv;
            }
        }
        return s;
    }

    // ---- PASSIVE ITEM DEFINITIONS ----
    const PASSIVE_DEFS = [
        { id: 0, name: 'Energy Drink',   desc: '+10% speed',       stat: 'speed',  val: 0.32, color: '#00ff66', icon: '⚡' },
        { id: 1, name: 'Extra Backpack',  desc: '+20 pickup range', stat: 'pickup', val: 18,   color: '#aa7733', icon: '🎒' },
        { id: 2, name: 'Study Notes',     desc: '+10% XP gain',     stat: 'xp',     val: 0.1,  color: '#6666ff', icon: '📝' },
        { id: 3, name: 'Lunch Box',       desc: '+15 HP, +0.4 regen', stat: 'maxHp', val: 15,  color: '#ff6699', icon: '🍱', stat2: 'regen', val2: 0.4 },
        { id: 4, name: 'Calculator',      desc: '+8% damage',       stat: 'dmg',    val: 0.08, color: '#ff4466', icon: '🔢' },
        { id: 5, name: 'Detention Slip',  desc: '+10% area',        stat: 'area',   val: 0.1,  color: '#ffaa33', icon: '📋' },
    ];

    // ---- WEAPON DEFINITIONS ----
    // Each weapon class has: fire(), getDesc(), draw projectile handled in drawProj

    class Weapon {
        constructor(owner, id, name, icon, baseCd, baseDmg) {
            this.owner = owner; this.id = id; this.name = name; this.icon = icon;
            this.baseCd = baseCd; this.baseDmg = baseDmg;
            this.lv = 1; this.cdTimer = 0;
        }
        getCd() { return Math.max(8, this.baseCd - this.lv * 3); }
        getDmg() { return (this.baseDmg + this.lv * 3) * getStats().dmgMult; }
        getCount() { return 1 + Math.floor(this.lv / 2); }
        update() {
            if (this.cdTimer > 0) { this.cdTimer--; return; }
            this.fire();
            this.cdTimer = this.getCd();
        }
        fire() {}
        getDesc() { return 'Level ' + (this.lv + 1); }
    }

    // 1. Pencil Throw - directional
    class W_Pencil extends Weapon {
        constructor(o) { super(o, 'pencil', 'Pencil Throw', '✏️', 35, 10); }
        fire() {
            SFX.shoot();
            const cnt = this.getCount();
            const dmg = this.getDmg();
            const dir = player.facing;
            const baseA = Math.atan2(dir.y, dir.x);
            const spread = 0.15;
            const pierce = 1 + Math.floor(this.lv / 3);
            for (let i = 0; i < cnt; i++) {
                const a = baseA + spread * (i - (cnt - 1) / 2);
                const spd = 9;
                projectiles.push({
                    x: player.x, y: player.y, vx: Math.cos(a)*spd, vy: Math.sin(a)*spd,
                    dmg, pierce, life: 55, r: 4, weapon: 'pencil', angle: a, hits: new Set()
                });
            }
        }
        getDesc() { return `+Proj, +Pierce, -Cooldown`; }
    }

    // 2. Textbook Slam - AoE around player
    class W_Textbook extends Weapon {
        constructor(o) { super(o, 'textbook', 'Textbook Slam', '📕', 80, 20); }
        fire() {
            SFX.hit();
            const dmg = this.getDmg();
            const area = (65 + this.lv * 12) * getStats().areaMult;
            for (const e of enemies) {
                if (dist(e, player) < area + e.r) {
                    hurtEnemy(e, dmg);
                }
            }
            // Visual ring
            particles.push({ x: player.x, y: player.y, vx:0, vy:0, life: 18, maxLife: 18,
                color: '#8B4513', ring: true, ringR: area });
            for (let i = 0; i < 8; i++) {
                const a = rng(0, Math.PI*2), r = rng(20, area);
                spawnParticle(player.x + Math.cos(a)*r, player.y + Math.sin(a)*r, '#8B4513');
            }
        }
        getDesc() { return `+Area, +Damage, -Cooldown`; }
    }

    // 3. Paper Airplane - homing
    class W_PaperPlane extends Weapon {
        constructor(o) { super(o, 'plane', 'Paper Airplane', '✈️', 50, 9); }
        fire() {
            SFX.shoot();
            const cnt = this.getCount();
            const dmg = this.getDmg();
            const pierce = Math.floor(this.lv / 4);
            for (let i = 0; i < cnt; i++) {
                const a = rng(0, Math.PI * 2);
                projectiles.push({
                    x: player.x, y: player.y, vx: Math.cos(a)*3, vy: Math.sin(a)*3,
                    dmg, pierce, life: 180, r: 5, weapon: 'plane', angle: a,
                    homing: true, homingSpd: 6, hits: new Set()
                });
            }
        }
        getDesc() { return `Homing. +Proj, -Cooldown`; }
    }

    // 4. Rubber Band Snap - fires in N directions
    class W_RubberBand extends Weapon {
        constructor(o) { super(o, 'rubber', 'Rubber Band', '🔴', 45, 7); }
        fire() {
            SFX.shoot();
            const dirs = [4,4,6,6,8,8,10,12][this.lv - 1] || 4;
            const dmg = this.getDmg();
            const pierce = Math.floor(this.lv / 5);
            for (let i = 0; i < dirs; i++) {
                const a = (Math.PI * 2 / dirs) * i;
                projectiles.push({
                    x: player.x, y: player.y, vx: Math.cos(a)*7, vy: Math.sin(a)*7,
                    dmg, pierce, life: 40, r: 4, weapon: 'rubber', angle: a, hits: new Set()
                });
            }
        }
        getDesc() { return `+Directions, +Pierce, -CD`; }
    }

    // 5. Hall Pass Shield - orbiting
    class W_HallPass extends Weapon {
        constructor(o) { super(o, 'hallpass', 'Hall Pass Shield', '🛡️', 9999, 11); }
        fire() {
            // Remove old orbits and recreate
            projectiles = projectiles.filter(p => p.weapon !== 'hallpass');
            const cnt = [2,3,3,4,4,5,5,6][this.lv - 1] || 2;
            const dmg = this.getDmg();
            const orbitR = 75 * getStats().areaMult;
            for (let i = 0; i < cnt; i++) {
                projectiles.push({
                    x: player.x, y: player.y, vx:0, vy:0,
                    dmg, pierce: 999, life: 99999, r: 9, weapon: 'hallpass',
                    angle: (Math.PI * 2 / cnt) * i,
                    orbit: true, orbitR, orbitSpd: 3.0, hitClear: 0, hits: new Set()
                });
            }
            this.cdTimer = 99999;
        }
        getDesc() { return `+Shields, +Damage`; }
    }

    // 6. Cafeteria Tray - boomerang
    class W_Tray extends Weapon {
        constructor(o) { super(o, 'tray', 'Cafeteria Tray', '🍽️', 55, 18); }
        fire() {
            SFX.shoot();
            const cnt = this.getCount();
            const dmg = this.getDmg();
            for (let i = 0; i < cnt; i++) {
                let a = Math.atan2(player.facing.y, player.facing.x);
                // Find nearest enemy for aiming
                let nearest = null, nd = 600;
                for (const e of enemies) {
                    const d = dist(e, player);
                    if (d < nd) { nd = d; nearest = e; }
                }
                if (nearest) a = ang(player, nearest);
                a += rng(-0.15, 0.15) * i;

                projectiles.push({
                    x: player.x, y: player.y, vx: Math.cos(a)*8, vy: Math.sin(a)*8,
                    dmg, pierce: 999, life: 120, r: 10, weapon: 'tray', angle: a,
                    boomerang: true, boomT: 0, boomRange: 45, startX: player.x, startY: player.y,
                    hits: new Set()
                });
            }
        }
        getDesc() { return `Boomerang. +Trays, -CD`; }
    }

    const WEAPON_CLASSES = [W_Pencil, W_Textbook, W_PaperPlane, W_RubberBand, W_HallPass, W_Tray];

    // ---- ENEMY DEFINITIONS ----
    const ENEMY_DEFS = {
        math:       { name: 'Math Teacher',    hp: 22,  spd: 1.3, dmg: 7,  r: 13, xp: 2, ai: 'chase',   color: '#667788', accent: '#dda520' },
        english:    { name: 'English Teacher',  hp: 14,  spd: 1.7, dmg: 4,  r: 11, xp: 1, ai: 'chase',   color: '#886644', accent: '#f5deb3' },
        gym:        { name: 'Gym Teacher',      hp: 32,  spd: 2.5, dmg: 9,  r: 15, xp: 3, ai: 'chase',   color: '#cc3333', accent: '#ffffff' },
        substitute: { name: 'Substitute',       hp: 10,  spd: 2.8, dmg: 3,  r: 10, xp: 1, ai: 'zigzag',  color: '#aaaa77', accent: '#ffff00' },
        science:    { name: 'Science Teacher',  hp: 28,  spd: 0.9, dmg: 11, r: 14, xp: 4, ai: 'ranged',  color: '#ddeedd', accent: '#44ff44', projCd: 120 },
        art:        { name: 'Art Teacher',      hp: 20,  spd: 1.1, dmg: 6,  r: 12, xp: 3, ai: 'trail',   color: '#9944cc', accent: '#ff44aa', trailCd: 50 },
        principal:  { name: 'The Principal',    hp: 500, spd: 1.4, dmg: 18, r: 26, xp: 60, ai: 'boss_principal', color: '#222244', accent: '#cc0000', boss: true },
        superintendent: { name: 'Superintendent', hp: 2000, spd: 1.0, dmg: 25, r: 34, xp: 200, ai: 'boss_super', color: '#1a1a3e', accent: '#880000', boss: true },
    };

    // ---- WAVE CONFIG ----
    const WAVES = [
        { t: 0,    rate: 55, types: ['math', 'english'] },
        { t: 30,   rate: 45, types: ['math', 'english', 'substitute'] },
        { t: 60,   rate: 38, types: ['math', 'english', 'substitute', 'gym'] },
        { t: 120,  rate: 30, types: ['math', 'english', 'substitute', 'gym', 'science'] },
        { t: 180,  rate: 24, types: ['math', 'english', 'substitute', 'gym', 'science', 'art'] },
        { t: 300,  rate: 18, types: ['math', 'english', 'substitute', 'gym', 'science', 'art'] },
        { t: 420,  rate: 14, types: ['math', 'english', 'substitute', 'gym', 'science', 'art'] },
        { t: 600,  rate: 10, types: ['math', 'english', 'substitute', 'gym', 'science', 'art'] },
        { t: 900,  rate: 6,  types: ['math', 'english', 'substitute', 'gym', 'science', 'art'] },
    ];

    const BOSS_TIMES = [
        { t: 180, type: 'principal' },
        { t: 300, type: 'principal' },
        { t: 420, type: 'principal' },
        { t: 600, type: 'superintendent' },
        { t: 660, type: 'principal' },
        { t: 780, type: 'principal' },
        { t: 900, type: 'principal' },
        { t: 1020, type: 'principal' },
        { t: 1200, type: 'superintendent' },
    ];

    // ---- ENTITY CREATION ----
    function makePlayer() {
        const s = getStats();
        return {
            x: MAP_W / 2, y: MAP_H / 2, r: 15,
            hp: s.maxHp, maxHp: s.maxHp,
            weapons: [], passives: [],
            facing: { x: 1, y: 0 },
            iFrames: 0,
            xp: 0, level: 1, xpNeeded: 25,
            regenTimer: 0,
        };
    }

    function makeEnemy(type, x, y) {
        const d = ENEMY_DEFS[type];
        const tScale = 1 + gameTime / 240;
        return {
            x, y, vx: 0, vy: 0, r: d.r, type, def: d,
            hp: d.hp * tScale, maxHp: d.hp * tScale,
            spd: d.spd * (1 + gameTime / 500),
            dmg: d.dmg * (1 + gameTime / 360),
            xp: d.xp, flash: 0, dead: false,
            boss: d.boss || false,
            // AI state
            aiTimer: rng(0, 60), aiTimer2: rng(0, 100), aiState: 'chase',
            zigTimer: 0, zigAngle: 0,
            phase: 1,
        };
    }

    // ---- PARTICLE / EFFECTS ----
    function spawnParticle(x, y, color, spdMul) {
        const a = rng(0, Math.PI * 2), s = rng(1, 4) * (spdMul || 1);
        particles.push({
            x, y, vx: Math.cos(a)*s, vy: Math.sin(a)*s,
            life: rng(15, 30), maxLife: 0, color, ring: false
        });
    }

    function spawnDmgText(x, y, text, color) {
        dmgTexts.push({ x: x + rng(-8, 8), y: y - 10, text: String(text), color: color || '#fff', life: 30, age: 0 });
    }

    // ---- ENEMY DAMAGE ----
    function hurtEnemy(e, dmg) {
        e.hp -= dmg;
        e.flash = 6;
        spawnDmgText(e.x, e.y, Math.round(dmg), '#ffdddd');
        SFX.hit();

        if (e.hp <= 0 && !e.dead) {
            e.dead = true;
            kills++;

            // Always drop XP gems
            const gemVal = e.boss ? 20 : (e.xp >= 4 ? 5 : e.xp);
            gems.push({ x: e.x + rng(-8,8), y: e.y + rng(-8,8), val: gemVal, r: gemVal >= 20 ? 8 : gemVal >= 5 ? 6 : 4, pulse: rng(0, 6), mag: false });
            if (e.boss) {
                for (let i = 0; i < 10; i++)
                    gems.push({ x: e.x + rng(-40,40), y: e.y + rng(-40,40), val: rng(5,20)|0, r: 6, pulse: rng(0,6), mag: false });
                cam.shakeAmt = 15;
            }

            // Death particles
            for (let i = 0; i < (e.boss ? 20 : 8); i++) spawnParticle(e.x, e.y, e.def.color, e.boss ? 2 : 1);
            SFX.kill();
        }
    }

    // ---- ENEMY AI ----
    function updateEnemyAI(e) {
        const px = player.x, py = player.y;
        const d = dist(e, player);
        const toPlayer = ang(e, player);

        switch (e.def.ai) {
            case 'chase': {
                e.vx = Math.cos(toPlayer) * e.spd;
                e.vy = Math.sin(toPlayer) * e.spd;
                break;
            }
            case 'zigzag': {
                e.zigTimer--;
                if (e.zigTimer <= 0) {
                    e.zigTimer = rng(15, 40) | 0;
                    e.zigAngle = rng(-1.2, 1.2);
                }
                const a = toPlayer + e.zigAngle;
                e.vx = Math.cos(a) * e.spd;
                e.vy = Math.sin(a) * e.spd;
                break;
            }
            case 'ranged': {
                if (d > 200) {
                    e.vx = Math.cos(toPlayer) * e.spd;
                    e.vy = Math.sin(toPlayer) * e.spd;
                } else {
                    e.vx *= 0.9; e.vy *= 0.9;
                    e.aiTimer--;
                    if (e.aiTimer <= 0) {
                        e.aiTimer = e.def.projCd || 120;
                        enemyBullets.push({
                            x: e.x, y: e.y,
                            vx: Math.cos(toPlayer) * 3.5,
                            vy: Math.sin(toPlayer) * 3.5,
                            dmg: e.dmg * 0.7, r: 5, life: 120, color: '#44ff44'
                        });
                    }
                }
                break;
            }
            case 'trail': {
                e.vx = Math.cos(toPlayer) * e.spd;
                e.vy = Math.sin(toPlayer) * e.spd;
                e.aiTimer--;
                if (e.aiTimer <= 0) {
                    e.aiTimer = e.def.trailCd || 50;
                    hazards.push({
                        x: e.x, y: e.y, r: 16, dmg: e.dmg * 0.25,
                        life: 180, age: 0, type: 'paint',
                        color: pick(['#ff44aa', '#44aaff', '#ffaa44', '#aa44ff'])
                    });
                }
                break;
            }
            case 'boss_principal': {
                e.aiTimer--; e.aiTimer2--;

                if (e.aiState === 'charging') {
                    e.x += e.chargeVx; e.y += e.chargeVy;
                    e.aiTimer2--;
                    if (e.aiTimer2 <= 0) { e.aiState = 'chase'; e.aiTimer = 200; }
                    return; // skip normal movement
                }

                e.vx = Math.cos(toPlayer) * e.spd;
                e.vy = Math.sin(toPlayer) * e.spd;

                // Charge attack
                if (e.aiTimer <= 0 && d < 400) {
                    e.aiState = 'charging';
                    e.chargeVx = Math.cos(toPlayer) * 10;
                    e.chargeVy = Math.sin(toPlayer) * 10;
                    e.aiTimer2 = 25;
                    e.vx = 0; e.vy = 0;
                    cam.shakeAmt = 4;
                }

                // Summon teachers
                if (e.aiTimer2 <= 0) {
                    e.aiTimer2 = 360;
                    for (let i = 0; i < 5; i++) {
                        const a = (Math.PI * 2 / 5) * i;
                        const sx = clamp(px + Math.cos(a)*200, 50, MAP_W - 50);
                        const sy = clamp(py + Math.sin(a)*200, 50, MAP_H - 50);
                        if (enemies.length < getMaxEnemies())
                            enemies.push(makeEnemy(pick(['math','gym','english']), sx, sy));
                    }
                }
                break;
            }
            case 'boss_super': {
                const hpPct = e.hp / e.maxHp;
                if (hpPct < 0.25) e.phase = 3;
                else if (hpPct < 0.5) e.phase = 2;

                e.vx = Math.cos(toPlayer) * e.spd;
                e.vy = Math.sin(toPlayer) * e.spd;
                e.aiTimer--; e.aiTimer2--;

                // Spiral projectiles (phase 2+)
                if (e.phase >= 2 && e.aiTimer <= 0) {
                    e.aiTimer = 60;
                    const cnt = e.phase === 3 ? 12 : 8;
                    for (let i = 0; i < cnt; i++) {
                        const a = (Math.PI * 2 / cnt) * i + gameTime * 2;
                        enemyBullets.push({
                            x: e.x, y: e.y,
                            vx: Math.cos(a) * 3, vy: Math.sin(a) * 3,
                            dmg: e.dmg * 0.4, r: 6, life: 150, color: '#ff4488'
                        });
                    }
                }

                // Budget cut zones (phase 3)
                if (e.phase >= 3 && e.aiTimer2 <= 0) {
                    e.aiTimer2 = 180;
                    for (let i = 0; i < 3; i++) {
                        const a = rng(0, Math.PI * 2), r = rng(80, 250);
                        hazards.push({
                            x: px + Math.cos(a)*r, y: py + Math.sin(a)*r,
                            r: 70, dmg: 0, life: 300, age: 0, type: 'slow',
                            color: 'rgba(100,100,255,0.3)'
                        });
                    }
                }

                // Summon principals at phase transitions
                if (e.phase === 2 && !e.summon2) {
                    e.summon2 = true;
                    spawnBoss('principal');
                }
                if (e.phase === 3 && !e.summon3) {
                    e.summon3 = true;
                    spawnBoss('principal');
                }
                break;
            }
        }
    }

    // ---- SPAWN SYSTEM ----
    function getCurrentWave() {
        let wave = WAVES[0];
        for (const w of WAVES) { if (gameTime >= w.t) wave = w; }
        return wave;
    }

    let spawnTimer = 0;
    let bossIdx = 0;

    function spawnEnemy() {
        if (enemies.length >= getMaxEnemies()) return;
        const wave = getCurrentWave();
        const type = pick(wave.types);
        const a = rng(0, Math.PI * 2);
        const r = Math.max(canvas.width, canvas.height) / 2 + 80;
        const x = clamp(player.x + Math.cos(a) * r, 50, MAP_W - 50);
        const y = clamp(player.y + Math.sin(a) * r, 50, MAP_H - 50);
        enemies.push(makeEnemy(type, x, y));
    }

    function spawnBoss(type) {
        const a = rng(0, Math.PI * 2), r = 500;
        const x = clamp(player.x + Math.cos(a)*r, 100, MAP_W - 100);
        const y = clamp(player.y + Math.sin(a)*r, 100, MAP_H - 100);
        const boss = makeEnemy(type, x, y);
        enemies.push(boss);
        bossesAlive.push(boss);
        SFX.boss();
        cam.shakeAmt = 8;
        spawnDmgText(x, y - 30, ENEMY_DEFS[type].name, '#ff8800');
    }

    // ---- LEVEL UP ----
    function xpForLevel(lv) {
        // First 3 levels are easy to get the player rolling with upgrades
        if (lv <= 1) return 8;
        if (lv <= 2) return 12;
        if (lv <= 3) return 18;
        return 10 + lv * 15;
    }

    function addXP(amount) {
        player.xp += amount * getStats().xpMult;
        while (player.xp >= player.xpNeeded) {
            player.xp -= player.xpNeeded;
            player.level++;
            player.xpNeeded = xpForLevel(player.level);
            triggerLevelUp();
        }
    }

    function triggerLevelUp() {
        SFX.levelUp();
        state = STATES.LEVEL_UP;
        levelUpChoices = generateChoices();
    }

    function generateChoices() {
        const pool = [];
        const ownedW = player.weapons.map(w => w.id);
        const ownedP = player.passives.map(p => p.id);

        // New weapons
        for (const WC of WEAPON_CLASSES) {
            const tmp = new WC(player);
            if (!ownedW.includes(tmp.id) && player.weapons.length < 6) {
                pool.push({ kind: 'newW', wClass: WC, name: tmp.name, icon: tmp.icon, desc: tmp.getDesc(), label: 'NEW', color: '#ffaa33' });
            }
        }

        // Upgrade existing weapons
        for (const w of player.weapons) {
            if (w.lv < 8) {
                pool.push({ kind: 'upW', weapon: w, name: w.name, icon: w.icon, desc: w.getDesc(), label: 'Lv ' + (w.lv+1), color: '#ffaa33' });
            }
        }

        // New passives
        for (const pd of PASSIVE_DEFS) {
            if (!ownedP.includes(pd.id) && player.passives.length < 6) {
                pool.push({ kind: 'newP', pDef: pd, name: pd.name, icon: pd.icon, desc: pd.desc, label: 'NEW', color: '#44aaff' });
            }
        }

        // Upgrade existing passives
        for (const p of player.passives) {
            if (p.lv < 5) {
                const pd = PASSIVE_DEFS[p.id];
                pool.push({ kind: 'upP', passive: p, name: pd.name, icon: pd.icon, desc: pd.desc, label: 'Lv ' + (p.lv+1), color: '#44aaff' });
            }
        }

        // If the player has no weapons (e.g. at the very start of the game), only offer weapons
        if (player.weapons.length === 0) {
            // Shuffle and return only new weapons
            let weaponPool = pool.filter(c => c.kind === 'newW');
            for (let i = weaponPool.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [weaponPool[i], weaponPool[j]] = [weaponPool[j], weaponPool[i]];
            }
            return weaponPool.slice(0, Math.min(3, weaponPool.length));
        }

        // Always offer heal
        pool.push({ kind: 'heal', name: "Nurse's Office", icon: '❤️', desc: 'Recover 30% HP', label: 'HEAL', color: '#44ff44' });

        // Shuffle
        for (let i = pool.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [pool[i], pool[j]] = [pool[j], pool[i]];
        }
        return pool.slice(0, Math.min(3, pool.length));
    }

    function selectChoice(idx) {
        if (!levelUpChoices || idx >= levelUpChoices.length) return;
        const c = levelUpChoices[idx];
        switch (c.kind) {
            case 'newW': player.weapons.push(new c.wClass(player)); break;
            case 'upW':
                c.weapon.lv++;
                if (c.weapon.id === 'hallpass') c.weapon.cdTimer = 0; // refresh orbits
                break;
            case 'newP': player.passives.push({ id: c.pDef.id, lv: 1 }); break;
            case 'upP': c.passive.lv++; break;
            case 'heal': {
                const s = getStats();
                player.hp = Math.min(player.hp + s.maxHp * 0.3, s.maxHp);
                break;
            }
            case 'phoneUp': {
                runUps[c.statId] = Math.min(c.max, (runUps[c.statId] || 0) + 3);
                break;
            }
        }
        const s = getStats();
        player.maxHp = s.maxHp;
        if (player.hp > player.maxHp) player.hp = player.maxHp;
        levelUpChoices = null;
        state = STATES.PLAYING;
    }

    // =============== DRAWING FUNCTIONS ===============

    // ---- Background ----
    function drawBackground(cx, cy) {
        const startC = Math.floor(cx / TILE);
        const startR = Math.floor(cy / TILE);
        const endC = Math.ceil((cx + canvas.width) / TILE);
        const endR = Math.ceil((cy + canvas.height) / TILE);

        for (let r = startR; r <= endR; r++) {
            for (let c = startC; c <= endC; c++) {
                if (c < 0 || r < 0 || c >= MAP_W / TILE || r >= MAP_H / TILE) continue;
                ctx.fillStyle = (r + c) % 2 === 0 ? '#e6d5b8' : '#d4c3a3';
                ctx.fillRect(c * TILE - cx, r * TILE - cy, TILE + 1, TILE + 1);
            }
        }

        // Map border
        ctx.strokeStyle = '#5c4033';
        ctx.lineWidth = 6;
        ctx.strokeRect(-cx, -cy, MAP_W, MAP_H);
    }

    // ---- Player Drawing ----
    function drawPlayer(cx, cy) {
        const sx = player.x - cx, sy = player.y - cy;
        if (player.iFrames > 0 && (frameCount & 3) < 2) return; // blink

        // Shadow
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.beginPath(); ctx.ellipse(sx, sy + 12, 14, 6, 0, 0, Math.PI * 2); ctx.fill();

        // Backpack
        const bx = sx - player.facing.x * 10;
        ctx.fillStyle = '#8b6914';
        ctx.fillRect(bx - 5, sy - 4, 10, 12);
        ctx.strokeStyle = '#6b4914'; ctx.lineWidth = 1;
        ctx.strokeRect(bx - 5, sy - 4, 10, 12);

        // Body (hoodie)
        ctx.fillStyle = '#4A90D9';
        ctx.beginPath(); ctx.arc(sx, sy, 15, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#3670B0'; ctx.lineWidth = 2; ctx.stroke();

        // Hoodie stripe
        ctx.fillStyle = '#3a78c0';
        ctx.beginPath(); ctx.arc(sx, sy, 10, Math.PI * 0.7, Math.PI * 2.3); ctx.fill();

        // Head
        const hx = sx + player.facing.x * 4, hy = sy - 5;
        ctx.fillStyle = '#f5d0a9';
        ctx.beginPath(); ctx.arc(hx, hy, 8, 0, Math.PI * 2); ctx.fill();

        // Hair
        ctx.fillStyle = '#3d2b1f';
        ctx.beginPath(); ctx.arc(hx, hy - 3, 7, Math.PI, Math.PI * 2); ctx.fill();

        // Glasses
        ctx.strokeStyle = '#333'; ctx.lineWidth = 1.5;
        ctx.strokeRect(hx - 5, hy - 2, 4, 3);
        ctx.strokeRect(hx + 1, hy - 2, 4, 3);
    }

    // ---- Enemy Drawing ----
    function drawEnemy(e, cx, cy) {
        const sx = e.x - cx, sy = e.y - cy;
        // Offscreen cull
        if (sx < -50 || sx > canvas.width + 50 || sy < -50 || sy > canvas.height + 50) return;

        // Shadow
        ctx.fillStyle = 'rgba(0,0,0,0.2)';
        ctx.beginPath(); ctx.ellipse(sx, sy + e.r * 0.7, e.r * 0.7, e.r * 0.25, 0, 0, Math.PI * 2); ctx.fill();

        // Body
        ctx.fillStyle = e.flash > 0 ? '#ffffff' : e.def.color;
        ctx.beginPath(); ctx.arc(sx, sy, e.r, 0, Math.PI * 2); ctx.fill();

        if (e.boss) {
            ctx.strokeStyle = '#ff4444'; ctx.lineWidth = 3; ctx.stroke();
            ctx.shadowColor = '#ff4444'; ctx.shadowBlur = 12;
            ctx.stroke(); ctx.shadowBlur = 0;
        } else {
            ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.lineWidth = 1.5; ctx.stroke();
        }

        // Head
        const hy = sy - e.r * 0.3;
        ctx.fillStyle = '#f0c8a0';
        ctx.beginPath(); ctx.arc(sx, hy, e.r * 0.42, 0, Math.PI * 2); ctx.fill();

        // Type-specific features
        drawEnemyFeature(e.type, sx, sy, hy, e.r);

        // HP bar
        if (e.hp < e.maxHp) {
            const bw = e.r * 2.5, bh = 4;
            ctx.fillStyle = '#222'; ctx.fillRect(sx - bw/2, sy - e.r - 10, bw, bh);
            ctx.fillStyle = e.boss ? '#ff8800' : '#ff3333';
            ctx.fillRect(sx - bw/2, sy - e.r - 10, bw * Math.max(0, e.hp / e.maxHp), bh);
        }
    }

    function drawEnemyFeature(type, sx, sy, hy, r) {
        switch (type) {
            case 'math':
                // Glasses
                ctx.strokeStyle = '#333'; ctx.lineWidth = 1.5;
                ctx.strokeRect(sx - r*0.35, hy - 2, r*0.25, r*0.2);
                ctx.strokeRect(sx + r*0.1, hy - 2, r*0.25, r*0.2);
                // Ruler
                ctx.fillStyle = '#dda520';
                ctx.fillRect(sx + r*0.7, sy - 2, r*0.7, 3);
                break;
            case 'english':
                // Book
                ctx.fillStyle = '#8B4513';
                ctx.fillRect(sx + r*0.5, sy - 5, 8, 12);
                ctx.fillStyle = '#daa520';
                ctx.fillRect(sx + r*0.5, sy - 4, 7, 2);
                break;
            case 'gym':
                // Whistle
                ctx.fillStyle = '#cccccc';
                ctx.beginPath(); ctx.arc(sx + r*0.3, sy + r*0.35, 3, 0, Math.PI*2); ctx.fill();
                // Red shorts
                ctx.fillStyle = '#ff2222';
                ctx.beginPath(); ctx.arc(sx, sy + r*0.3, r*0.55, 0.3, Math.PI - 0.3); ctx.fill();
                break;
            case 'substitute':
                // Question mark
                ctx.fillStyle = '#ffff00';
                ctx.font = 'bold ' + Math.round(r) + 'px Arial';
                ctx.textAlign = 'center';
                ctx.fillText('?', sx, hy - r*0.35);
                break;
            case 'science':
                // Lab coat outline
                ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
                ctx.beginPath(); ctx.arc(sx, sy, r + 2, 0, Math.PI*2); ctx.stroke();
                // Beaker
                ctx.fillStyle = '#44ff44';
                ctx.beginPath();
                ctx.moveTo(sx + r*0.5, sy - 3);
                ctx.lineTo(sx + r*0.7, sy + 5);
                ctx.lineTo(sx + r*0.3, sy + 5);
                ctx.closePath(); ctx.fill();
                break;
            case 'art':
                // Beret
                ctx.fillStyle = '#cc22cc';
                ctx.beginPath(); ctx.ellipse(sx, hy - r*0.3, r*0.45, r*0.18, 0.2, 0, Math.PI*2); ctx.fill();
                // Paintbrush
                ctx.strokeStyle = '#dda520'; ctx.lineWidth = 2;
                ctx.beginPath(); ctx.moveTo(sx - r*0.4, sy); ctx.lineTo(sx - r*1.1, sy - r*0.4); ctx.stroke();
                ctx.fillStyle = '#ff4488';
                ctx.beginPath(); ctx.arc(sx - r*1.1, sy - r*0.4, 3, 0, Math.PI*2); ctx.fill();
                break;
            case 'principal':
                // Tie
                ctx.fillStyle = '#cc0000';
                ctx.beginPath();
                ctx.moveTo(sx, hy + r*0.3); ctx.lineTo(sx - 5, sy + r*0.3);
                ctx.lineTo(sx, sy + r*0.55); ctx.lineTo(sx + 5, sy + r*0.3);
                ctx.closePath(); ctx.fill();
                // Megaphone
                ctx.fillStyle = '#ddd';
                ctx.beginPath();
                ctx.moveTo(sx + r*0.5, sy - 5); ctx.lineTo(sx + r*1.2, sy - 10);
                ctx.lineTo(sx + r*1.2, sy + 2); ctx.closePath(); ctx.fill();
                break;
            case 'superintendent':
                // Inner suit
                ctx.fillStyle = '#333355';
                ctx.beginPath(); ctx.arc(sx, sy, r * 0.75, 0, Math.PI*2); ctx.fill();
                // Tie
                ctx.fillStyle = '#880000';
                ctx.beginPath();
                ctx.moveTo(sx, hy + r*0.35); ctx.lineTo(sx - 6, sy + r*0.3);
                ctx.lineTo(sx, sy + r*0.65); ctx.lineTo(sx + 6, sy + r*0.3);
                ctx.closePath(); ctx.fill();
                // Briefcase
                ctx.fillStyle = '#5a3a1a';
                ctx.fillRect(sx + r*0.6, sy - 3, 14, 10);
                ctx.fillStyle = '#dda520';
                ctx.fillRect(sx + r*0.6 + 4, sy - 5, 6, 3);
                break;
        }
    }

    // ---- Projectile Drawing ----
    function drawProj(p, cx, cy) {
        const sx = p.x - cx, sy = p.y - cy;
        if (sx < -30 || sx > canvas.width + 30 || sy < -30 || sy > canvas.height + 30) return;

        ctx.save();
        switch (p.weapon) {
            case 'pencil':
                ctx.translate(sx, sy); ctx.rotate(p.angle);
                ctx.fillStyle = '#ffcc00'; ctx.fillRect(-10, -1.5, 20, 3);
                ctx.fillStyle = '#333';
                ctx.beginPath(); ctx.moveTo(10,0); ctx.lineTo(13,-2); ctx.lineTo(13,2); ctx.closePath(); ctx.fill();
                ctx.fillStyle = '#ff8888'; ctx.fillRect(-12, -2, 4, 4);
                break;
            case 'plane':
                ctx.translate(sx, sy); ctx.rotate(p.angle);
                ctx.fillStyle = '#eee';
                ctx.beginPath(); ctx.moveTo(10,0); ctx.lineTo(-6,-6); ctx.lineTo(-2,0); ctx.lineTo(-6,6); ctx.closePath(); ctx.fill();
                break;
            case 'rubber':
                ctx.translate(sx, sy); ctx.rotate(p.angle);
                ctx.fillStyle = '#cc7744';
                ctx.beginPath(); ctx.ellipse(0,0,6,3,0,0,Math.PI*2); ctx.fill();
                break;
            case 'hallpass':
                ctx.fillStyle = '#ffaa22'; ctx.fillRect(sx - 6, sy - 4, 12, 8);
                ctx.fillStyle = '#cc8800'; ctx.font = '8px Arial'; ctx.textAlign = 'center';
                ctx.fillText('HP', sx, sy + 3);
                break;
            case 'tray':
                ctx.translate(sx, sy); ctx.rotate(frameCount * 0.2);
                ctx.fillStyle = '#aaaacc';
                ctx.beginPath(); ctx.ellipse(0,0,11,8,0,0,Math.PI*2); ctx.fill();
                ctx.strokeStyle = '#888'; ctx.lineWidth = 1;
                ctx.beginPath(); ctx.ellipse(0,0,8,5,0,0,Math.PI*2); ctx.stroke();
                break;
        }
        ctx.restore();
    }

    // ---- Gem Drawing ----
    function drawGem(g, cx, cy) {
        const sx = g.x - cx, sy = g.y - cy;
        if (sx < -20 || sx > canvas.width + 20 || sy < -20 || sy > canvas.height + 20) return;

        const pulse = Math.sin(g.pulse + gameTime * 4) * 0.3 + 0.7;
        const r = g.r * pulse;

        // XP gem
        const col = g.val >= 20 ? '#cc44ff' : g.val >= 5 ? '#00bbff' : '#00ff88';
        ctx.shadowColor = col; ctx.shadowBlur = 8;
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(sx, sy - r); ctx.lineTo(sx + r, sy);
        ctx.lineTo(sx, sy + r); ctx.lineTo(sx - r, sy);
        ctx.closePath(); ctx.fill();
        ctx.shadowBlur = 0;
    }

    // ---- Hazard Drawing ----
    function drawHazard(h, cx, cy) {
        const sx = h.x - cx, sy = h.y - cy;
        if (sx < -100 || sx > canvas.width + 100 || sy < -100 || sy > canvas.height + 100) return;
        const alpha = clamp(1 - h.age / h.life, 0, 0.6);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = h.color || 'rgba(180,50,180,0.5)';
        ctx.beginPath(); ctx.arc(sx, sy, h.r, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
    }

    // ---- HUD ----
    function drawHUD() {
        const s = getStats();
        // HP Bar
        const hpW = 200, hpH = 18, hpX = 18, hpY = 18;
        ctx.fillStyle = '#1a1a2e'; ctx.fillRect(hpX - 2, hpY - 2, hpW + 4, hpH + 4);
        ctx.fillStyle = '#333'; ctx.fillRect(hpX, hpY, hpW, hpH);
        const hpPct = clamp(player.hp / s.maxHp, 0, 1);
        ctx.fillStyle = hpPct > 0.5 ? `hsl(${hpPct*120},80%,45%)` : '#ff4444';
        ctx.fillRect(hpX, hpY, hpW * hpPct, hpH);
        ctx.fillStyle = '#fff'; ctx.font = 'bold 12px Arial'; ctx.textAlign = 'center';
        ctx.fillText(`${Math.ceil(player.hp)} / ${Math.ceil(s.maxHp)}`, hpX + hpW/2, hpY + 13);

        // XP Bar
        const xpY = hpY + hpH + 5;
        ctx.fillStyle = '#1a1a2e'; ctx.fillRect(hpX - 2, xpY - 2, hpW + 4, 12);
        ctx.fillStyle = '#222'; ctx.fillRect(hpX, xpY, hpW, 8);
        ctx.fillStyle = '#44aaff'; ctx.fillRect(hpX, xpY, hpW * clamp(player.xp / player.xpNeeded, 0, 1), 8);

        // Level
        ctx.fillStyle = '#44aaff'; ctx.font = 'bold 14px Arial'; ctx.textAlign = 'left';
        ctx.fillText(`Lv.${player.level}`, hpX, xpY + 22);

        // Timer (top center)
        const min = Math.floor(gameTime / 60);
        const sec = Math.floor(gameTime % 60);
        ctx.fillStyle = '#fff'; ctx.font = 'bold 22px Arial'; ctx.textAlign = 'center';
        ctx.fillText(`${min}:${sec.toString().padStart(2, '0')}`, canvas.width / 2, 35);

        // Kills (top right)
        ctx.textAlign = 'right'; ctx.font = '16px Arial';
        ctx.fillStyle = '#fff'; ctx.fillText(`Kills: ${kills}`, canvas.width - 18, 28);

        // Weapon slots (bottom center)
        const slotSz = 44, slotGap = 6;
        const totalW = player.weapons.length * (slotSz + slotGap) - slotGap;
        const slotX0 = (canvas.width - totalW) / 2;
        const slotY = canvas.height - slotSz - 18;
        for (let i = 0; i < player.weapons.length; i++) {
            const w = player.weapons[i];
            const x = slotX0 + i * (slotSz + slotGap);
            ctx.fillStyle = 'rgba(10,10,30,0.8)'; ctx.fillRect(x, slotY, slotSz, slotSz);
            ctx.strokeStyle = '#444'; ctx.lineWidth = 2; ctx.strokeRect(x, slotY, slotSz, slotSz);

            // Cooldown overlay
            if (w.id !== 'hallpass') {
                const cdPct = clamp(w.cdTimer / w.getCd(), 0, 1);
                if (cdPct > 0) {
                    ctx.fillStyle = 'rgba(0,0,0,0.5)';
                    ctx.fillRect(x, slotY, slotSz, slotSz * cdPct);
                }
            }

            ctx.font = '22px Arial'; ctx.textAlign = 'center';
            ctx.fillText(w.icon, x + slotSz/2, slotY + 28);
            ctx.fillStyle = '#ffdd44'; ctx.font = 'bold 10px Arial';
            ctx.fillText(`Lv${w.lv}`, x + slotSz/2, slotY + slotSz - 4);
        }

        // Boss HP bar
        for (const boss of bossesAlive) {
            if (boss.dead) continue;
            const bw = 350, bh = 20;
            const bx = (canvas.width - bw) / 2, by = 55;
            ctx.fillStyle = '#1a1a2e'; ctx.fillRect(bx - 2, by - 2, bw + 4, bh + 4);
            ctx.fillStyle = '#333'; ctx.fillRect(bx, by, bw, bh);
            ctx.fillStyle = '#ff6600'; ctx.fillRect(bx, by, bw * Math.max(0, boss.hp / boss.maxHp), bh);
            ctx.fillStyle = '#fff'; ctx.font = 'bold 13px Arial'; ctx.textAlign = 'center';
            ctx.fillText(boss.def.name, canvas.width / 2, by + 15);
            break; // only show first living boss
        }

        // Minimap (bottom right)
        const mmW = 110, mmH = 110;
        const mmX = canvas.width - mmW - 12, mmY = canvas.height - mmH - 12;
        ctx.fillStyle = 'rgba(10,10,30,0.65)'; ctx.fillRect(mmX, mmY, mmW, mmH);
        ctx.strokeStyle = '#444'; ctx.lineWidth = 1; ctx.strokeRect(mmX, mmY, mmW, mmH);
        const msx = mmW / MAP_W, msy = mmH / MAP_H;
        // Enemies
        ctx.fillStyle = 'rgba(255,80,80,0.5)';
        for (const e of enemies) {
            if (e.boss) continue;
            ctx.fillRect(mmX + e.x * msx - 1, mmY + e.y * msy - 1, 2, 2);
        }
        // Bosses
        ctx.fillStyle = '#ffaa00';
        for (const e of enemies) {
            if (!e.boss) continue;
            ctx.beginPath(); ctx.arc(mmX + e.x * msx, mmY + e.y * msy, 3, 0, Math.PI*2); ctx.fill();
        }
        // Totems
        ctx.fillStyle = '#00ffff';
        for (const t of totems) {
            ctx.fillRect(mmX + t.x * msx - 2, mmY + t.y * msy - 2, 4, 4);
        }
        // Player
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.arc(mmX + player.x * msx, mmY + player.y * msy, 3, 0, Math.PI*2); ctx.fill();
    }

    // ---- UI SCREENS ----
    function drawMenu() {
        ctx.fillStyle = '#0a0a1a'; ctx.fillRect(0, 0, canvas.width, canvas.height);

        // Animated bg
        const t = Date.now() / 1000;
        for (let i = 0; i < 25; i++) {
            const x = (Math.sin(t*0.3 + i*1.1)*0.5+0.5) * canvas.width;
            const y = (Math.cos(t*0.2 + i*0.7)*0.5+0.5) * canvas.height;
            ctx.fillStyle = `hsla(${(i*30+t*20)%360},70%,60%,0.08)`;
            ctx.beginPath(); ctx.arc(x, y, rng(20,50), 0, Math.PI*2); ctx.fill();
        }

        const cy = canvas.height / 2;
        ctx.save();
        ctx.shadowColor = '#ff6600'; ctx.shadowBlur = 25;
        ctx.fillStyle = '#ff8833'; ctx.font = 'bold 58px Arial'; ctx.textAlign = 'center';
        ctx.fillText('SCHOOLYARD', canvas.width/2, cy - 75);
        ctx.fillStyle = '#ffaa44';
        ctx.fillText('SMACKDOWN', canvas.width/2, cy - 20);
        ctx.restore();

        ctx.fillStyle = '#aaaacc'; ctx.font = '17px Arial';
        ctx.fillText('A Vampire Survivors-like Rogue-like', canvas.width/2, cy + 18);

        const pulse = Math.sin(t * 3) * 0.3 + 0.7;
        ctx.globalAlpha = pulse;
        ctx.fillStyle = '#fff'; ctx.font = '22px Arial';
        ctx.fillText('Press SPACE or ENTER to Start', canvas.width/2, cy + 70);
        ctx.globalAlpha = 1;

        ctx.fillStyle = '#aaa'; ctx.font = '17px Arial';

        ctx.fillStyle = '#666'; ctx.font = '14px Arial';
        ctx.fillText('WASD / Arrow Keys to Move  •  Weapons auto-fire!', canvas.width/2, cy + 155);
        ctx.fillText('Press ESC to pause during gameplay', canvas.width/2, cy + 175);
    }

    // (Shop removed for Totem system)

    function drawLevelUp() {
        ctx.fillStyle = 'rgba(0,0,0,0.7)'; ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = '#ffdd44'; ctx.font = 'bold 34px Arial'; ctx.textAlign = 'center';
        ctx.fillText('⬆️ LEVEL UP!', canvas.width/2, canvas.height/2 - 170);
        ctx.fillStyle = '#aaa'; ctx.font = '16px Arial';
        ctx.fillText(`Level ${player.level}`, canvas.width/2, canvas.height/2 - 140);

        if (!levelUpChoices) return;
        const cardW = 175, cardH = 220, gap = 22;
        const totalW = levelUpChoices.length * (cardW + gap) - gap;
        const startX = (canvas.width - totalW) / 2;
        const startY = canvas.height/2 - 95;

        for (let i = 0; i < levelUpChoices.length; i++) {
            const c = levelUpChoices[i];
            const x = startX + i * (cardW + gap), y = startY;
            const hover = mouse.x >= x && mouse.x <= x + cardW && mouse.y >= y && mouse.y <= y + cardH;

            // Card bg
            const grad = ctx.createLinearGradient(x, y, x, y + cardH);
            grad.addColorStop(0, hover ? 'rgba(60,60,100,0.95)' : 'rgba(30,30,60,0.95)');
            grad.addColorStop(1, hover ? 'rgba(40,40,80,0.95)' : 'rgba(20,20,45,0.95)');
            ctx.fillStyle = grad; ctx.fillRect(x, y, cardW, cardH);
            ctx.strokeStyle = hover ? '#fff' : (c.color || '#888'); ctx.lineWidth = hover ? 3 : 2;
            ctx.strokeRect(x, y, cardW, cardH);

            // Label
            ctx.fillStyle = c.label === 'NEW' || c.label === 'HEAL' ? '#44ff44' : '#ffaa33';
            ctx.font = 'bold 12px Arial'; ctx.textAlign = 'center';
            ctx.fillText(c.label, x + cardW/2, y + 22);

            // Icon
            ctx.font = '36px Arial';
            ctx.fillText(c.icon || '?', x + cardW/2, y + 68);

            // Name
            ctx.fillStyle = '#fff'; ctx.font = 'bold 14px Arial';
            ctx.fillText(c.name, x + cardW/2, y + 100);

            // Desc
            ctx.fillStyle = '#aab'; ctx.font = '11px Arial';
            const words = c.desc.split(' ');
            let line = '', lineY = y + 120;
            for (const w of words) {
                const test = line + w + ' ';
                if (ctx.measureText(test).width > cardW - 16) {
                    ctx.fillText(line, x + cardW/2, lineY); line = w + ' '; lineY += 14;
                } else { line = test; }
            }
            ctx.fillText(line, x + cardW/2, lineY);

            // Key hint
            ctx.fillStyle = '#555'; ctx.font = '13px Arial';
            ctx.fillText(`[${i+1}]`, x + cardW/2, y + cardH - 12);

            // Click detection
            if (hover && mouse.clicked) { selectChoice(i); mouse.clicked = false; return; }
        }
    }

    function drawGameOver() {
        ctx.fillStyle = 'rgba(0,0,0,0.82)'; ctx.fillRect(0, 0, canvas.width, canvas.height);
        const cy = canvas.height / 2;
        ctx.fillStyle = '#ff4444'; ctx.font = 'bold 46px Arial'; ctx.textAlign = 'center';
        ctx.fillText('DETENTION!', canvas.width/2, cy - 100);
        ctx.fillStyle = '#cc3333'; ctx.font = '20px Arial';
        ctx.fillText('(GAME OVER)', canvas.width/2, cy - 70);

        ctx.fillStyle = '#ccc'; ctx.font = '19px Arial';
        const min = Math.floor(gameTime / 60), sec = Math.floor(gameTime % 60);
        ctx.fillText(`Survived: ${min}:${sec.toString().padStart(2,'0')}`, canvas.width/2, cy - 20);
        ctx.fillText(`Level: ${player.level}   |   Kills: ${kills}`, canvas.width/2, cy + 10);

        const t = Date.now() / 1000;
        ctx.globalAlpha = Math.sin(t*3)*0.3+0.7;
        ctx.fillStyle = '#fff'; ctx.font = '22px Arial';
        ctx.fillText('Press ENTER to Continue', canvas.width/2, cy + 110);
        ctx.globalAlpha = 1;

        ctx.fillStyle = '#aaa'; ctx.font = '16px Arial';
        ctx.fillText('Press S for Shop', canvas.width/2, cy + 140);
    }

    function drawPaused() {
        ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = '#fff'; ctx.font = 'bold 44px Arial'; ctx.textAlign = 'center';
        ctx.fillText('PAUSED', canvas.width/2, canvas.height/2);
        ctx.fillStyle = '#aaa'; ctx.font = '18px Arial';
        ctx.fillText('Press ESC to Resume', canvas.width/2, canvas.height/2 + 35);
    }

    // =============== MAIN UPDATE ===============
    function update() {
        switch (state) {
            case STATES.MENU: {
                if (keyPressed('Space') || keyPressed('Enter') || keyPressed('NumpadEnter')) { ensureAudio(); startGame(); }
                break;
            }
            case STATES.LEVEL_UP: {
                if (keyPressed('Digit1')) selectChoice(0);
                if (keyPressed('Digit2')) selectChoice(1);
                if (keyPressed('Digit3')) selectChoice(2);
                break;
            }
            case STATES.GAME_OVER: {
                if (keyPressed('Enter') || keyPressed('NumpadEnter') || keyPressed('Space')) state = STATES.MENU;
                break;
            }
            case STATES.PAUSED: {
                if (keyPressed('Escape')) state = STATES.PLAYING;
                break;
            }
            case STATES.PLAYING: {
                updatePlaying();
                break;
            }
        }
    }

    function updatePlaying() {
        if (keyPressed('Escape')) { state = STATES.PAUSED; return; }

        frameCount++;
        if (frameCount % 60 === 0) gameTime++;

        const stats = getStats();
        player.maxHp = stats.maxHp;

        // ---- Player Movement ----
        let mx = 0, my = 0;
        if (keys['KeyA'] || keys['ArrowLeft']) mx -= 1;
        if (keys['KeyD'] || keys['ArrowRight']) mx += 1;
        if (keys['KeyW'] || keys['ArrowUp']) my -= 1;
        if (keys['KeyS'] || keys['ArrowDown']) my += 1;

        if (mx !== 0 || my !== 0) {
            const len = Math.hypot(mx, my);
            mx /= len; my /= len;
            player.facing = { x: mx, y: my };

            // Check for slow hazards
            let spdMul = 1;
            for (const h of hazards) {
                if (h.type === 'slow' && dist(player, h) < h.r + player.r) spdMul = 0.5;
            }
            player.x += mx * stats.speed * spdMul;
            player.y += my * stats.speed * spdMul;
        }

        player.x = clamp(player.x, player.r, MAP_W - player.r);
        player.y = clamp(player.y, player.r, MAP_H - player.r);

        // HP Regen
        player.regenTimer++;
        if (player.regenTimer >= 60 && stats.regen > 0) {
            player.regenTimer = 0;
            player.hp = Math.min(player.hp + stats.regen, stats.maxHp);
        }

        // iFrames
        if (player.iFrames > 0) player.iFrames--;

        // ---- Camera ----
        const camTgtX = player.x - canvas.width/2 + player.facing.x * 35;
        const camTgtY = player.y - canvas.height/2 + player.facing.y * 35;
        cam.x = lerp(cam.x, camTgtX, 0.08);
        cam.y = lerp(cam.y, camTgtY, 0.08);
        if (cam.shakeAmt > 0) { cam.shakeAmt *= 0.9; if (cam.shakeAmt < 0.3) cam.shakeAmt = 0; }

        // ---- Weapon Firing ----
        for (const w of player.weapons) w.update();

        // ---- Spawn Enemies ----
        const wave = getCurrentWave();
        spawnTimer++;
        if (spawnTimer >= wave.rate) { spawnTimer = 0; spawnEnemy(); }

        // Boss spawns
        while (bossIdx < BOSS_TIMES.length && gameTime >= BOSS_TIMES[bossIdx].t) {
            spawnBoss(BOSS_TIMES[bossIdx].type);
            bossIdx++;
        }

        // ---- Update Enemies ----
        for (const e of enemies) {
            if (e.dead) continue;
            e.flash = Math.max(0, e.flash - 1);
            updateEnemyAI(e);
            e.x += e.vx; e.y += e.vy;
            e.x = clamp(e.x, e.r, MAP_W - e.r);
            e.y = clamp(e.y, e.r, MAP_H - e.r);

            // Simple separation
            for (const e2 of enemies) {
                if (e === e2 || e2.dead) continue;
                const d = dist(e, e2);
                if (d < e.r + e2.r && d > 0) {
                    const a = ang(e, e2);
                    e.x -= Math.cos(a) * 0.4;
                    e.y -= Math.sin(a) * 0.4;
                }
            }

            // Hit player
            if (player.iFrames <= 0 && dist(e, player) < e.r + player.r) {
                const dmg = Math.max(1, e.dmg - stats.armor);
                player.hp -= dmg;
                player.iFrames = 30;
                cam.shakeAmt = 5;
                SFX.playerHit();
                spawnDmgText(player.x, player.y, Math.round(dmg), '#ff4444');
                for (let i = 0; i < 5; i++) spawnParticle(player.x, player.y, '#ff0000');

                if (player.hp <= 0) { gameOver(); return; }
            }
        }
        enemies = enemies.filter(e => !e.dead);
        bossesAlive = bossesAlive.filter(b => !b.dead);

        // ---- Update Projectiles ----
        for (const p of projectiles) {
            p.life--;

            if (p.orbit) {
                p.angle += 3.5 / 60;
                p.x = player.x + Math.cos(p.angle) * p.orbitR;
                p.y = player.y + Math.sin(p.angle) * p.orbitR;
                p.hitClear++;
                if (p.hitClear > 30) { p.hits.clear(); p.hitClear = 0; }
            } else if (p.boomerang) {
                p.boomT++;
                if (p.boomT > p.boomRange) {
                    // Return to player
                    const a = ang(p, player);
                    p.vx = Math.cos(a) * 9;
                    p.vy = Math.sin(a) * 9;
                    if (dist(p, player) < 25) p.life = 0;
                }
                p.x += p.vx; p.y += p.vy;
            } else if (p.homing) {
                let nearest = null, nd = 500;
                for (const e of enemies) {
                    if (e.dead) continue;
                    const d = dist(p, e);
                    if (d < nd) { nd = d; nearest = e; }
                }
                if (nearest) {
                    const desired = ang(p, nearest);
                    const turn = 0.12;
                    let diff = desired - p.angle;
                    while (diff > Math.PI) diff -= Math.PI*2;
                    while (diff < -Math.PI) diff += Math.PI*2;
                    p.angle += clamp(diff, -turn, turn);
                    p.vx = Math.cos(p.angle) * p.homingSpd;
                    p.vy = Math.sin(p.angle) * p.homingSpd;
                }
                p.x += p.vx; p.y += p.vy;
            } else {
                p.x += p.vx; p.y += p.vy;
            }

            // Hit enemies
            for (const e of enemies) {
                if (e.dead || p.hits.has(e)) continue;
                if (dist(p, e) < p.r + e.r) {
                    hurtEnemy(e, p.dmg);
                    p.hits.add(e);
                    for (let i = 0; i < 3; i++) spawnParticle(p.x, p.y, '#ffcc44');
                    if (p.pierce <= 0) { p.life = 0; break; }
                    p.pierce--;
                }
            }
        }
        projectiles = projectiles.filter(p => p.life > 0);

        // ---- Enemy Bullets ----
        for (const b of enemyBullets) {
            b.x += b.vx; b.y += b.vy;
            b.life--;
            if (player.iFrames <= 0 && dist(b, player) < b.r + player.r) {
                const dmg = Math.max(1, b.dmg - stats.armor);
                player.hp -= dmg;
                player.iFrames = 20;
                cam.shakeAmt = 3;
                SFX.playerHit();
                spawnDmgText(player.x, player.y, Math.round(dmg), '#ff4444');
                b.life = 0;
                if (player.hp <= 0) { gameOver(); return; }
            }
        }
        enemyBullets = enemyBullets.filter(b => b.life > 0);

        // ---- Hazards ----
        for (const h of hazards) {
            h.age++;
            h.life--;
            if (h.type === 'paint' && player.iFrames <= 0 && dist(player, h) < h.r + player.r) {
                player.hp -= h.dmg;
                player.iFrames = 15;
                SFX.playerHit();
                if (player.hp <= 0) { gameOver(); return; }
            }
        }
        hazards = hazards.filter(h => h.life > 0);

        // ---- Totems ----
        for (let i = totems.length - 1; i >= 0; i--) {
            const t = totems[i];
            if (dist(t, player) < player.r + 20) {
                totems.splice(i, 1);
                // Pick up cell phone
                const pool = META_DEFS.filter(d => runLv(d.id) < d.max);
                if (pool.length > 0) {
                    SFX.buy();
                    state = STATES.LEVEL_UP;
                    levelUpChoices = [];
                    // shuffle
                    for (let j = pool.length - 1; j > 0; j--) {
                        const k = Math.floor(Math.random() * (j + 1));
                        [pool[j], pool[k]] = [pool[k], pool[j]];
                    }
                    const options = pool.slice(0, Math.min(3, pool.length));
                    for (const o of options) {
                        levelUpChoices.push({
                            kind: 'phoneUp', statId: o.id, max: o.max,
                            name: o.name, icon: '📱', 
                            desc: `+3 Levels. Current: ${runLv(o.id)}/${o.max}`,
                            label: 'INSTALL APP', color: '#00ffff'
                        });
                    }
                    return; // Pause game logic and show selection UI
                } else {
                    spawnDmgText(t.x, t.y, 'ALL STATS MAXED!', '#aaaaaa');
                }
            }
        }

        // ---- Gems ----
        for (const g of gems) {
            g.pulse += 0.05;
            const d = dist(g, player);
            if (d < stats.pickupRange) g.mag = true;
            if (g.mag) {
                const a = ang(g, player);
                g.x += Math.cos(a) * 8;
                g.y += Math.sin(a) * 8;
            }
            if (d < player.r + g.r) {
                addXP(g.val);
                SFX.xp();
                g.dead = true;
            }
        }
        gems = gems.filter(g => !g.dead);

        // ---- Particles & DmgTexts ----
        for (const p of particles) {
            p.x += p.vx; p.y += p.vy;
            p.vx *= 0.95; p.vy *= 0.95;
            p.life--;
            if (!p.maxLife) p.maxLife = p.life;
        }
        particles = particles.filter(p => p.life > 0);

        for (const d of dmgTexts) { d.y -= 1; d.age++; }
        dmgTexts = dmgTexts.filter(d => d.age < d.life);
    }

    // =============== MAIN RENDER ===============
    function render() {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = '#0a0a1a'; ctx.fillRect(0, 0, canvas.width, canvas.height);

        switch (state) {
            case STATES.MENU: drawMenu(); return;
            case STATES.GAME_OVER:
            case STATES.LEVEL_UP:
            case STATES.PAUSED:
            case STATES.PLAYING:
                break;
            default: return;
        }

        // Camera offset with shake
        let cx = cam.x, cy = cam.y;
        if (cam.shakeAmt > 0) {
            cx += rng(-cam.shakeAmt, cam.shakeAmt);
            cy += rng(-cam.shakeAmt, cam.shakeAmt);
        }

        drawBackground(cx, cy);

        // Hazards
        for (const h of hazards) drawHazard(h, cx, cy);

        // Gems
        for (const g of gems) drawGem(g, cx, cy);

        // Cell Phones (Totems)
        for (const t of totems) {
            const sx = t.x - cx, sy = t.y - cy;
            if (sx < -30 || sx > canvas.width + 30 || sy < -30 || sy > canvas.height + 30) continue;
            // Phone body
            ctx.fillStyle = '#111'; ctx.fillRect(sx - 10, sy - 18, 20, 36);
            ctx.strokeStyle = '#555'; ctx.lineWidth = 2; ctx.strokeRect(sx - 10, sy - 18, 20, 36);
            // Screen
            ctx.fillStyle = '#00ffff'; ctx.fillRect(sx - 8, sy - 15, 16, 26);
            // Home button
            ctx.fillStyle = '#333'; ctx.beginPath(); ctx.arc(sx, sy + 14, 2.5, 0, Math.PI*2); ctx.fill();
            // Icon
            ctx.fillStyle = '#00ffff'; ctx.font = '16px Arial'; ctx.textAlign = 'center';
            ctx.fillText('📱', sx, sy + 2);
        }

        // Enemies
        for (const e of enemies) { if (!e.dead) drawEnemy(e, cx, cy); }

        // Player
        drawPlayer(cx, cy);

        // Projectiles
        for (const p of projectiles) drawProj(p, cx, cy);

        // Enemy bullets
        for (const b of enemyBullets) {
            const sx = b.x - cx, sy = b.y - cy;
            ctx.fillStyle = b.color || '#44ff44';
            ctx.shadowColor = b.color || '#44ff44'; ctx.shadowBlur = 5;
            ctx.beginPath(); ctx.arc(sx, sy, b.r, 0, Math.PI*2); ctx.fill();
            ctx.shadowBlur = 0;
        }

        // Particles
        for (const p of particles) {
            const sx = p.x - cx, sy = p.y - cy;
            if (p.ring) {
                const alpha = p.life / (p.maxLife || 18);
                ctx.globalAlpha = alpha * 0.4;
                ctx.strokeStyle = p.color; ctx.lineWidth = 3;
                ctx.beginPath(); ctx.arc(sx, sy, p.ringR * (1 - alpha*0.2), 0, Math.PI*2); ctx.stroke();
                ctx.globalAlpha = 1;
            } else {
                const alpha = p.life / (p.maxLife || 25);
                ctx.globalAlpha = clamp(alpha, 0, 1);
                ctx.fillStyle = p.color;
                ctx.fillRect(sx - 2, sy - 2, 4, 4);
                ctx.globalAlpha = 1;
            }
        }

        // Damage texts
        for (const d of dmgTexts) {
            const sx = d.x - cx, sy = d.y - cy;
            ctx.globalAlpha = clamp(1 - d.age / d.life, 0, 1);
            ctx.fillStyle = d.color; ctx.font = 'bold 15px Arial'; ctx.textAlign = 'center';
            ctx.fillText(d.text, sx, sy);
            ctx.globalAlpha = 1;
        }

        // HUD
        drawHUD();

        // Overlays
        if (state === STATES.LEVEL_UP) drawLevelUp();
        if (state === STATES.GAME_OVER) drawGameOver();
        if (state === STATES.PAUSED) drawPaused();
    }

    // =============== GAME LIFECYCLE ===============
    function startGame() {
        player = makePlayer();
        enemies = []; projectiles = []; gems = []; particles = []; dmgTexts = [];
        hazards = []; enemyBullets = []; bossesAlive = []; totems = [];
        gameTime = 0; frameCount = 0; kills = 0;
        spawnTimer = 0; bossIdx = 0;
        cam = { x: 0, y: 0, shakeAmt: 0 };

        // Scatter cell phones (totems) around the map
        for (let i = 0; i < 6; i++) {
            totems.push({ 
                x: rng(100, MAP_W - 100), 
                y: rng(100, MAP_H - 100)
            });
        }

        const s = getStats();
        player.hp = s.maxHp; player.maxHp = s.maxHp;

        state = STATES.PLAYING;
        // Start game with a free level up to pick a weapon
        triggerLevelUp();
    }

    function gameOver() {
        state = STATES.GAME_OVER;
    }

    // =============== MAIN LOOP ===============
    let lastTime = performance.now();
    function loop(now) {
        update();
        render();
        mouse.clicked = false;
        requestAnimationFrame(loop);
    }

    requestAnimationFrame(loop);

    console.log('%c🎓 Schoolyard Smackdown loaded!%c Look at the page!',
        'color:#ff8833;font-size:20px;font-weight:bold', 'color:#aaa;font-size:14px');
})();
