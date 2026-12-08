window.GoK = window.GoK || {};

class CombatEngine {
  constructor(renderer, onHudUpdate, onBanner, onSuperCutin, onMatchEnd, onHaptic) {
    this.renderer = renderer;
    this.onHudUpdate = onHudUpdate;
    this.onBanner = onBanner;
    this.onSuperCutin = onSuperCutin;
    this.onMatchEnd = onMatchEnd;
    this.onHaptic = onHaptic || (() => {});

    this.keys = {};
    this.justPressed = {};
    this.remoteHold = {
      1: { left: false, right: false, up: false, down: false },
      2: { left: false, right: false, up: false, down: false },
    };
    this.remoteTap = { 1: {}, 2: {} };
    this.lastTap = { p1L: 0, p1R: 0, p2L: 0, p2R: 0 };

    this.rafId = null;
    this.lastTs = 0;
    this.running = false;

    this.state = null;
    this.bindInput();
  }

  setRemoteInput(slot, key, down) {
    const s = slot === 2 ? 2 : 1;
    if (!this.remoteHold[s] || !(key in this.remoteHold[s])) return;
    if (down && !this.remoteHold[s][key]) {
      this.remoteTap[s][key] = true;
    }
    this.remoteHold[s][key] = !!down;
  }

  triggerRemoteAction(slot, action, dir) {
    const s = slot === 2 ? 2 : 1;
    if (!this.state || this.state.phase !== 'fight') return;
    if (s === 2 && this.state.mode !== '2p') return;
    const f = this.state.fighters[s - 1];
    if (action === 'dash') {
      this.triggerDash(f, dir || f.facing);
      return;
    }
    if (action === 'superPower') {
      if (f && f.superCd <= 0) this.triggerSuperPower(s);
      else if (f && f.fury >= 100) this.remoteTap[s].ult = true;
      return;
    }
    this.remoteTap[s][action] = true;
  }

  bindInput() {
    window.addEventListener('keydown', (e) => {
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        if (this.running) e.preventDefault();
      }
      if (!this.keys[e.code]) {
        this.justPressed[e.code] = true;
        this.checkDoubleTap(e.code);
      }
      this.keys[e.code] = true;
    });

    window.addEventListener('keyup', (e) => {
      this.keys[e.code] = false;
    });
  }

  checkDoubleTap(code) {
    const now = performance.now();
    const tapMap = {
      KeyA: ['p1L', 0, -1],
      KeyD: ['p1R', 0, 1],
      ArrowLeft: ['p2L', 1, -1],
      ArrowRight: ['p2R', 1, 1],
    };
    const info = tapMap[code];
    if (!info || !this.state || this.state.phase !== 'fight') return;
    const [slot, idx, dir] = info;
    if (idx === 1 && this.state.mode !== '2p') return;
    if (now - this.lastTap[slot] < 240) {
      this.triggerDash(this.state.fighters[idx], dir);
      this.lastTap[slot] = 0;
    } else {
      this.lastTap[slot] = now;
    }
  }

  startMatch({ p1Id, p2Id, arenaId, mode, difficulty, storyPerk }) {
    const def1 = window.GoK.FIGHTERS.find((f) => f.id === p1Id) || window.GoK.FIGHTERS[0];
    const def2 = window.GoK.FIGHTERS.find((f) => f.id === p2Id) || window.GoK.FIGHTERS[1];
    const arena = window.GoK.ARENAS.find((a) => a.id === arenaId) || window.GoK.ARENAS[0];

    this.state = {
      mode,
      difficulty: difficulty || 'medium',
      storyPerk: storyPerk || null,
      arena,
      round: 1,
      roundsWon: [0, 0],
      timer: 99,
      phase: 'intro',
      phaseTimer: 1.5,
      time: 0,
      timeScale: 1,
      hitstop: 0,
      screenFlash: 0,
      camera: { x: 640, y: 360, zoom: 1.0, shakeMag: 0, shakeX: 0, shakeY: 0 },
      platforms: [
        { x: 250, y: 445, w: 210 },
        { x: 820, y: 445, w: 210 },
      ],
      barrels: arena.id === 'redkeep' ? [
        { x: 120, y: this.renderer.groundY, hp: 1, active: true },
        { x: 1160, y: this.renderer.groundY, hp: 1, active: true },
      ] : [],
      pickups: [],
      pickupTimer: 6.5,
      hazardTimer: 11.0,
      hazardWarning: null,
      fighters: [this.makeFighter(def1, 0, storyPerk), this.makeFighter(def2, 1, null)],
      projectiles: [],
      particles: [],
      groundEffects: [],
      afterimages: [],
      floatTexts: [],
      speechBubbles: [],
      impactStars: [],
      stats: { maxCombo: 0, dmgDealt: 0 },
    };

    this.resetRound();
    window.GoK.audio.startMusic();
    this.running = true;
    this.lastTs = performance.now();
    cancelAnimationFrame(this.rafId);
    this.rafId = requestAnimationFrame((ts) => this.loop(ts));
  }

  stop() {
    this.running = false;
    window.GoK.audio.stopMusic();
    cancelAnimationFrame(this.rafId);
  }

  makeFighter(def, slot, perk) {
    const bonusHp = slot === 0 && perk === 'hp' ? 150 : 0;
    const startFury = slot === 0 && perk === 'fury' ? 25 : 0;
    const maxHp = def.maxHp + bonusHp;
    return {
      slot,
      def,
      x: slot === 0 ? 340 : 940,
      y: this.renderer.groundY,
      vx: 0,
      vy: 0,
      facing: slot === 0 ? 1 : -1,
      hp: maxHp,
      maxHp,
      fury: startFury,
      jumpsLeft: 2,
      state: 'idle',
      blocking: false,
      parryTimer: 0,
      attackType: null,
      attackTimer: 0,
      attackDuration: 0,
      attackHitDone: false,
      comboStep: 0,
      comboResetTimer: 0,
      comboCount: 0,
      specialCd: 0,
      superCd: 0,
      superTimer: 0,
      tauntCd: 0,
      tauntTimer: 0,
      buffTimer: 0,
      buffType: null, // 'chai' (2x dmg) | 'kursi' (crown + knockback)
      hurtTimer: 0,
      hitFlash: 0,
      slowTimer: 0,
      walkCycle: 0,
      isDead: false,
      aiCd: 0.25,
    };
  }

  resetRound() {
    const s = this.state;
    s.timer = 99;
    s.phase = 'intro';
    s.phaseTimer = 1.55;
    s.timeScale = 1;
    s.projectiles = [];
    s.particles = [];
    s.groundEffects = [];
    s.afterimages = [];
    s.floatTexts = [];
    s.speechBubbles = [];
    s.impactStars = [];
    s.pickups = [];
    s.pickupTimer = 6.0;
    s.hazardTimer = 10.5;
    s.hazardWarning = null;
    if (s.arena.id === 'redkeep') {
      s.barrels = [
        { x: 120, y: this.renderer.groundY, active: true },
        { x: 1160, y: this.renderer.groundY, active: true },
      ];
    }

    s.fighters.forEach((f, idx) => {
      f.x = idx === 0 ? 340 : 940;
      f.y = this.renderer.groundY;
      f.vx = 0;
      f.vy = 0;
      f.facing = idx === 0 ? 1 : -1;
      f.hp = f.maxHp;
      f.jumpsLeft = 2;
      f.state = 'idle';
      f.blocking = false;
      f.parryTimer = 0;
      f.attackTimer = 0;
      f.hurtTimer = 0;
      f.hitFlash = 0;
      f.slowTimer = 0;
      f.specialCd = 0;
      f.superCd = 0;
      f.superTimer = 0;
      f.tauntCd = 0;
      f.tauntTimer = 0;
      f.buffTimer = 0;
      f.buffType = null;
      f.comboCount = 0;
      f.isDead = false;
    });

    window.GoK.audio.roundStart();
    this.onBanner(`ROUND ${s.round}`, 'TAIYAAR HO JAO!', 1400);
    this.onHudUpdate(s);
  }

  loop(ts) {
    if (!this.running) return;
    const rawDt = Math.min(0.033, Math.max(0.001, (ts - this.lastTs) / 1000));
    this.lastTs = ts;

    this.update(rawDt);
    const renderStart = performance.now();
    this.renderer.render(this.state);
    this.trackPerformance(performance.now() - renderStart);
    this.justPressed = {};
    this.remoteTap[1] = {};
    this.remoteTap[2] = {};

    this.trackPerformance(rawDt);

    this.rafId = requestAnimationFrame((t) => this.loop(t));
  }

  // Watches how long a frame actually takes to draw and turns the heavy
  // visual effects off when the phone cannot keep up, so the game stays
  // responsive instead of lagging. A forced light mode (small phone screen)
  // is never lifted again.
  trackPerformance(renderMs) {
    this.perfSamples = (this.perfSamples || 0) + 1;
    this.perfTotal = (this.perfTotal || 0) + renderMs;
    if (this.perfSamples < 45) return;
    const avg = this.perfTotal / this.perfSamples;
    this.perfSamples = 0;
    this.perfTotal = 0;
    if (this.renderer.lowPowerForced) {
      this.renderer.lowPower = true;
      return;
    }
    if (avg > 11 && !this.renderer.lowPower) {
      this.renderer.lowPower = true;
    } else if (avg < 5 && this.renderer.lowPower) {
      this.renderer.lowPower = false;
    }
  }

  update(rawDt) {
    const s = this.state;
    s.time += rawDt;
    if (s.screenFlash > 0) s.screenFlash = Math.max(0, s.screenFlash - rawDt * 2.5);

    if (s.hitstop > 0) {
      s.hitstop -= rawDt;
      this.updateCamera(rawDt);
      return;
    }

    const dt = rawDt * s.timeScale;

    if (s.phase === 'intro') {
      s.phaseTimer -= rawDt;
      if (s.phaseTimer <= 0) {
        s.phase = 'fight';
        this.onBanner('', 'LADAI SHURU!', 750);
      }
    } else if (s.phase === 'fight') {
      s.timer = Math.max(0, s.timer - dt);
      if (s.timer <= 0) {
        this.resolveTimeOut();
      }
      this.handlePlayerInput(s.fighters[0], {
        left: 'KeyA', right: 'KeyD', up: 'KeyW', down: 'KeyS',
        light: 'KeyF', heavy: 'KeyG', special: 'KeyH', ult: ['Space', 'KeyU'], superBtn: 'KeyE', taunt: 'KeyT',
      }, 1);
      if (s.mode === '2p') {
        this.handlePlayerInput(s.fighters[1], {
          left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown',
          light: 'KeyJ', heavy: 'KeyK', special: 'KeyL', ult: ['Enter', 'KeyI'], superBtn: 'KeyO', taunt: 'KeyM',
        }, 2);
      } else {
        this.updateAI(s.fighters[1], s.fighters[0], dt);
      }

      this.updatePickupsAndHazards(dt);
    } else if (s.phase === 'ko') {
      s.phaseTimer -= rawDt;
      if (s.phaseTimer <= 0) {
        this.advanceRoundOrEnd();
      }
    }

    for (let i = 0; i < 2; i++) {
      this.updateFighter(s.fighters[i], s.fighters[1 - i], dt);
    }

    this.resolvePushApart(s.fighters[0], s.fighters[1]);
    this.updateProjectiles(dt);
    this.updateEffects(dt);
    this.updateCamera(rawDt);
    this.onHudUpdate(s);
  }

  handlePlayerInput(f, map, slot) {
    if (f.isDead || f.hurtTimer > 0 || f.attackTimer > 0) return;

    const rHold = this.remoteHold[slot] || {};
    const rTap = this.remoteTap[slot] || {};

    const wasBlocking = f.blocking;
    const onSurface = f.y >= this.renderer.groundY - 2 || this.isOnPlatform(f);
    f.blocking = (!!this.keys[map.down] || !!rHold.down) && onSurface;
    if (f.blocking && !wasBlocking) {
      f.parryTimer = 0.17;
    }

    if (f.blocking) {
      f.vx *= 0.7;
      f.state = 'block';
      return;
    }

    const goRight = this.keys[map.right] || rHold.right;
    const goLeft = this.keys[map.left] || rHold.left;
    const moveDir = (goRight ? 1 : 0) - (goLeft ? 1 : 0);
    const speedMult = (f.slowTimer > 0 ? 0.55 : 1) * (f.buffType === 'chai' ? 1.25 : 1) * (f.superTimer > 0 ? 1.25 : 1);
    f.vx = moveDir * f.def.speed * speedMult;
    f.state = moveDir !== 0 ? 'move' : 'idle';

    if ((this.justPressed[map.up] || rTap.up) && f.jumpsLeft > 0) {
      f.vy = -f.def.jumpPower;
      f.jumpsLeft -= 1;
      window.GoK.audio.jump();
      this.spawnDust(f.x, f.y, '#cbd5e1', 5);
    }

    if ((this.justPressed[map.taunt] || rTap.taunt) && f.tauntCd <= 0) {
      this.triggerTaunt(f);
      return;
    }

    if ((this.justPressed[map.superBtn] || rTap.superPower) && f.superCd <= 0) {
      this.triggerSuperPower(slot);
      return;
    }
    if ((map.ult.some((k) => this.justPressed[k]) || rTap.ult) && f.fury >= 100) {
      this.triggerUltimate(f, false);
      return;
    }
    if ((this.justPressed[map.special] || rTap.special) && f.specialCd <= 0) {
      this.triggerSpecial(f);
      return;
    }
    if (this.justPressed[map.heavy] || rTap.heavy) {
      this.startAttack(f, 'heavy');
      return;
    }
    if (this.justPressed[map.light] || rTap.light) {
      this.startAttack(f, 'light');
    }
  }

  triggerTaunt(f) {
    f.tauntCd = 3.0;
    f.tauntTimer = 0.45;
    f.fury = Math.min(100, f.fury + 10);
    window.GoK.audio.taunt();
    const lines = window.GoK.TAUNTS[f.def.id] || ['Aaja bhid le!'];
    const line = lines[Math.floor(Math.random() * lines.length)];
    this.spawnSpeechBubble(f, line);
    this.spawnFloatText(f.x, f.y - 145, '+10% SHAKTI!', '#ffe17d', 22);
  }

  updatePickupsAndHazards(dt) {
    const s = this.state;

    // Raven Parcel Power-Up Drops!
    s.pickupTimer -= dt;
    if (s.pickupTimer <= 0 && s.pickups.length < 2) {
      s.pickupTimer = 8.5 + Math.random() * 4;
      const kinds = ['wine', 'chai', 'wildfire_bomb', 'kursi'];
      const kind = kinds[Math.floor(Math.random() * kinds.length)];
      const x = 180 + Math.random() * 920;
      s.pickups.push({
        kind,
        x,
        y: -40,
        vy: 0,
        life: 11,
      });
      this.spawnFloatText(x, 120, '📦 RAVEN PARCEL!', '#ffe17d', 26);
    }

    for (let i = s.pickups.length - 1; i >= 0; i--) {
      const pk = s.pickups[i];
      pk.life -= dt;
      pk.vy += 900 * dt;
      pk.y += pk.vy * dt;

      // Land on platform or floor
      let landed = false;
      for (const pl of s.platforms) {
        if (pk.x >= pl.x && pk.x <= pl.x + pl.w && pk.y >= pl.y - 16 && pk.y <= pl.y + 18 && pk.vy >= 0) {
          pk.y = pl.y - 16;
          pk.vy = 0;
          landed = true;
          break;
        }
      }
      if (!landed && pk.y >= this.renderer.groundY - 16) {
        pk.y = this.renderer.groundY - 16;
        pk.vy = 0;
      }

      // Check fighter pickup
      let picked = false;
      for (const f of s.fighters) {
        if (!f.isDead && Math.abs(f.x - pk.x) < 48 && Math.abs((f.y - 45) - pk.y) < 58) {
          this.applyPickup(f, pk);
          picked = true;
          break;
        }
      }
      if (picked || pk.life <= 0) {
        s.pickups.splice(i, 1);
      }
    }

    // Arena Chaos Hazards (Dragon Breath / Ice Storm)
    s.hazardTimer -= dt;
    if (s.hazardTimer <= 0 && !s.hazardWarning) {
      const targetX = s.fighters[Math.floor(Math.random() * 2)].x;
      s.hazardWarning = {
        x: Math.max(150, Math.min(1130, targetX)),
        timer: 2.0,
        kind: s.arena.id === 'hardhome' || s.arena.id === 'winterfell' ? 'icestorm' : 'dragon',
      };
      this.onBanner(
        s.hazardWarning.kind === 'dragon' ? '⚠ DROGON AA RAHA HAI!' : '⚠ BARF KA TOOFAN!',
        'BACH KE!',
        1200
      );
    }

    if (s.hazardWarning) {
      s.hazardWarning.timer -= dt;
      if (s.hazardWarning.timer <= 0) {
        const hw = s.hazardWarning;
        s.hazardWarning = null;
        s.hazardTimer = 13 + Math.random() * 5;
        window.GoK.audio.explosion();
        s.camera.shakeMag = 18;
        s.groundEffects.push({
          kind: hw.kind === 'dragon' ? 'firepillar' : 'icespikes',
          x: hw.x,
          radius: 85,
          life: 0.75,
          maxLife: 0.75,
        });
        for (const f of s.fighters) {
          if (!f.isDead && Math.abs(f.x - hw.x) < 95 && f.y > this.renderer.groundY - 220) {
            this.applyHit(f, f, 95, 360, -340, true, true);
          }
        }
      }
    }
  }

  applyPickup(f, pk) {
    window.GoK.audio.pickup();
    if (pk.kind === 'wine') {
      f.hp = Math.min(f.maxHp, f.hp + 180);
      this.spawnFloatText(f.x, f.y - 135, '+180 HP DESI WINE!', '#ff5c8a', 26);
      this.spawnSpeechBubble(f, 'Waah! Tyrion wala stock!');
    } else if (pk.kind === 'chai') {
      f.fury = Math.min(100, f.fury + 45);
      f.buffType = 'chai';
      f.buffTimer = 7.0;
      this.spawnFloatText(f.x, f.y - 135, '⚡ KADAK CHAI (2X DMG)!', '#ffe17d', 26);
      this.spawnSpeechBubble(f, 'Ab aayega maza!');
    } else if (pk.kind === 'kursi') {
      f.buffType = 'kursi';
      f.buffTimer = 8.0;
      f.fury = Math.min(100, f.fury + 30);
      this.spawnFloatText(f.x, f.y - 135, '👑 MINI KURSI POWER!', '#f5b942', 28);
    } else if (pk.kind === 'wildfire_bomb') {
      const enemy = this.state.fighters[1 - f.slot];
      window.GoK.audio.explosion();
      this.state.camera.shakeMag = 20;
      this.state.groundEffects.push({ kind: 'shockwave', x: pk.x, radius: 240, life: 0.45, maxLife: 0.45, color: '#5cff72' });
      this.spawnDust(pk.x, pk.y, '#5cff72', 26);
      this.spawnFloatText(pk.x, pk.y - 60, '💥 WILDFIRE BOOM!', '#5cff72', 30);
      if (Math.abs(enemy.x - pk.x) < 280) {
        this.applyHit(f, enemy, 145, 580, -400, true);
      }
    }
  }

  isOnPlatform(f) {
    for (const pl of this.state.platforms) {
      if (f.x >= pl.x - 12 && f.x <= pl.x + pl.w + 12 && Math.abs(f.y - pl.y) < 8) {
        return true;
      }
    }
    return false;
  }

  updateAI(ai, target, dt) {
    if (ai.isDead || ai.hurtTimer > 0 || ai.attackTimer > 0) return;

    const diffCfg = {
      easy: { react: 0.4, aggro: 0.48, blockChance: 0.15 },
      medium: { react: 0.21, aggro: 0.72, blockChance: 0.35 },
      hard: { react: 0.11, aggro: 0.9, blockChance: 0.58 },
    }[this.state.difficulty] || { react: 0.21, aggro: 0.72, blockChance: 0.35 };

    const dx = target.x - ai.x;
    const dist = Math.abs(dx);
    const dir = dx >= 0 ? 1 : -1;

    ai.aiCd -= dt;
    if (ai.aiCd > 0) {
      if (!ai.blocking && dist > 95) {
        ai.vx = dir * ai.def.speed * 0.85;
        ai.state = 'move';
      } else {
        ai.vx *= 0.8;
      }
      return;
    }

    ai.aiCd = diffCfg.react * (0.7 + Math.random() * 0.6);
    ai.blocking = false;

    if (ai.fury >= 100 && dist < 420 && Math.random() < 0.75) {
      this.triggerUltimate(ai, false);
      return;
    }
    if (ai.superCd <= 0 && dist < 440 && Math.random() < diffCfg.aggro * 0.08) {
      this.triggerSuperPower(2);
      return;
    }

    if (target.attackTimer > 0 && dist < 135 && Math.random() < diffCfg.blockChance) {
      ai.blocking = true;
      ai.parryTimer = 0.14;
      ai.state = 'block';
      return;
    }

    // Chase nearby pickup!
    const nearestPickup = this.state.pickups[0];
    if (nearestPickup && Math.abs(nearestPickup.x - ai.x) < 280 && Math.random() < 0.6) {
      const pDir = nearestPickup.x >= ai.x ? 1 : -1;
      ai.vx = pDir * ai.def.speed;
      if (nearestPickup.y < ai.y - 60 && ai.jumpsLeft > 0) {
        ai.vy = -ai.def.jumpPower;
        ai.jumpsLeft -= 1;
      }
      return;
    }

    const incomingProj = this.state.projectiles.find(
      (p) => p.owner !== ai.slot && Math.abs(p.x - ai.x) < 150
    );
    if (incomingProj && ai.jumpsLeft > 0 && Math.random() < 0.65) {
      ai.vy = -ai.def.jumpPower;
      ai.jumpsLeft -= 1;
      window.GoK.audio.jump();
      return;
    }

    if (dist > 240 && ai.specialCd <= 0 && Math.random() < diffCfg.aggro * 0.6) {
      this.triggerSpecial(ai);
      return;
    }

    if (dist < 118) {
      if (Math.random() < diffCfg.aggro) {
        const r = Math.random();
        if (r < 0.62) this.startAttack(ai, 'light');
        else if (r < 0.88) this.startAttack(ai, 'heavy');
        else if (ai.specialCd <= 0) this.triggerSpecial(ai);
      } else {
        ai.vx = -dir * ai.def.speed * 0.5;
      }
    } else {
      ai.vx = dir * ai.def.speed;
      ai.state = 'move';
    }
  }

  triggerDash(f, dir) {
    if (f.hurtTimer > 0 || f.attackTimer > 0 || f.isDead) return;
    f.vx = dir * 940;
    window.GoK.audio.dash();
    this.spawnDust(f.x, f.y, f.def.colors.aura, 6);
    for (let i = 0; i < 3; i++) {
      this.state.afterimages.push({
        fighter: f.def,
        x: f.x - dir * i * 18,
        y: f.y,
        facing: f.facing,
        pose: { state: 'move', attackProgress: 0, walkCycle: 0, blocking: false, vx: f.vx },
        alpha: 0.7 - i * 0.18,
      });
    }
  }

  startAttack(f, type) {
    f.state = 'attack';
    f.attackType = type;
    f.attackHitDone = false;
    if (type === 'light') {
      f.comboStep = (f.comboStep % 3) + 1;
      f.comboResetTimer = 0.65;
      f.attackDuration = 0.23;
      f.vx = f.facing * 145;
    } else {
      f.comboStep = 0;
      f.attackDuration = 0.42;
      f.vx = f.facing * 220;
    }
    f.attackTimer = f.attackDuration;
    window.GoK.audio.swing();
  }

  triggerSpecial(f) {
    f.specialCd = 1.5;
    f.state = 'attack';
    f.attackType = 'special';
    f.attackDuration = 0.34;
    f.attackTimer = 0.34;
    f.attackHitDone = true;
    window.GoK.audio.special(f.def.weapon);

    const enemy = this.state.fighters[1 - f.slot];
    const id = f.def.id;

    if (id === 'jon') {
      this.state.projectiles.push({
        owner: f.slot, kind: 'wolf', x: f.x + f.facing * 45, y: f.y - 34,
        vx: f.facing * 700, vy: 0, radius: 36, dmg: 95, life: 1.3,
      });
      this.spawnFloatText(f.x, f.y - 135, 'BHEDIYA ATTACK!', '#d8e3f0', 26);
    } else if (id === 'dany') {
      this.state.projectiles.push({
        owner: f.slot, kind: 'fireball', x: f.x + f.facing * 48, y: f.y - 78,
        vx: f.facing * 600, vy: 0, radius: 26, dmg: 98, life: 1.6,
      });
      this.spawnFloatText(f.x, f.y - 135, 'TANDOOR ON!', '#ff7b00', 28);
    } else if (id === 'tyrion') {
      this.state.projectiles.push({
        owner: f.slot, kind: 'wildfire', x: f.x + f.facing * 32, y: f.y - 72,
        vx: f.facing * 480, vy: -390, gravity: 1100, bounce: true, radius: 18, dmg: 96, life: 1.8,
      });
      this.spawnFloatText(f.x, f.y - 120, 'HARA BOMB!', '#5cff72', 26);
    } else if (id === 'arya') {
      this.spawnDust(f.x, f.y - 45, '#b692ff', 10);
      f.x = Math.max(80, Math.min(1200, enemy.x - enemy.facing * 78));
      f.y = enemy.y;
      f.facing = enemy.x >= f.x ? 1 : -1;
      f.attackHitDone = false;
      this.spawnFloatText(f.x, f.y - 135, 'BEHIND YOU!', '#c4a7ff', 25);
    } else if (id === 'mountain') {
      this.state.camera.shakeMag = 16;
      this.state.groundEffects.push({ kind: 'shockwave', x: f.x, radius: 210, life: 0.35, maxLife: 0.35, color: '#ff5252' });
      if (Math.abs(enemy.x - f.x) < 220 && Math.abs(enemy.y - f.y) < 60) {
        this.applyHit(f, enemy, 115, 520, -360, true);
      }
      this.spawnFloatText(f.x, f.y - 150, 'DHARTI HIL GAYI!', '#ff5252', 28);
    } else if (id === 'nightking') {
      this.state.projectiles.push({
        owner: f.slot, kind: 'icespear', x: f.x + f.facing * 45, y: f.y - 82,
        vx: f.facing * 770, vy: 0, radius: 22, dmg: 100, slow: true, life: 1.4,
      });
      this.spawnFloatText(f.x, f.y - 140, 'AC ON!', '#48c9ff', 26);
    }
  }

  triggerSuperPower(slot) {
    if (!this.state || this.state.phase !== 'fight') return;
    const f = this.state.fighters[slot - 1];
    if (!f || f.isDead || f.hurtTimer > 0 || f.superCd > 0) return;
    f.superTimer = 5.5;
    f.superCd = 10.0;
    this.triggerUltimate(f, true);
  }

  triggerUltimate(f, isSuperPower = false) {
    if (!isSuperPower) f.fury = 0;
    f.state = 'attack';
    f.attackType = 'ultimate';
    f.attackDuration = 0.55;
    f.attackTimer = 0.55;
    f.attackHitDone = true;

    const enemy = this.state.fighters[1 - f.slot];
    window.GoK.audio.ultimate();
    this.state.hitstop = 0.28;
    this.state.screenFlash = 0.65;
    this.state.camera.shakeMag = 26;
    this.onSuperCutin(f.def.ultName);
    if (f.def.memeLine) {
      this.spawnSpeechBubble(f, f.def.memeLine);
    }

    const id = f.def.id;
    const dmgScale = isSuperPower ? 0.85 : 1.0;

    if (id === 'jon') {
      // GADDARI KARBE?! — 3 Ghost Direwolves + Frost Shockwave
      for (const dy of [-28, -58, -88]) {
        this.state.projectiles.push({
          owner: f.slot, kind: 'wolf', x: f.x + f.facing * 42, y: f.y + dy,
          vx: f.facing * 760, vy: 0, radius: 38, dmg: Math.round(95 * dmgScale), life: 1.4,
        });
      }
      this.state.groundEffects.push({ kind: 'shockwave', x: f.x, radius: 190, life: 0.42, maxLife: 0.42, color: '#9be0ff' });
      this.spawnDust(f.x, f.y - 50, '#9be0ff', 22);
    } else if (id === 'dany') {
      // AAG LAGA DI! — Twin Dragon Fire Pillars
      const dist = Math.abs(enemy.x - f.x);
      const pillarX = dist < 580 ? enemy.x : f.x + f.facing * 260;
      this.state.groundEffects.push({ kind: 'firepillar', x: pillarX, radius: 92, life: 0.8, maxLife: 0.8 });
      this.state.groundEffects.push({ kind: 'firepillar', x: Math.max(100, Math.min(1180, pillarX - f.facing * 150)), radius: 65, life: 0.65, maxLife: 0.65 });
      if (Math.abs(enemy.x - pillarX) < 130 && enemy.y > this.renderer.groundY - 280) {
        this.applyHit(f, enemy, Math.round(255 * dmgScale), 620, -470, true);
      }
    } else if (id === 'nightking') {
      // MOYE MOYE! — Giant Ice Spikes + Deep Freeze
      this.state.groundEffects.push({ kind: 'icespikes', x: enemy.x, radius: 105, life: 0.9, maxLife: 0.9 });
      enemy.slowTimer = 3.5;
      this.applyHit(f, enemy, Math.round(250 * dmgScale), 520, -430, true);
    } else if (id === 'tyrion') {
      // SYSTUMM PAAD DENGE! — Triple Bouncing Wildfire + Mega Blast
      for (const vxMult of [0.65, 1.0, 1.35]) {
        this.state.projectiles.push({
          owner: f.slot, kind: 'wildfire', x: f.x + f.facing * 28, y: f.y - 65,
          vx: f.facing * 420 * vxMult, vy: -420, gravity: 1100, bounce: true, radius: 20, dmg: Math.round(85 * dmgScale), life: 1.9,
        });
      }
      this.state.groundEffects.push({ kind: 'shockwave', x: enemy.x, radius: 245, life: 0.48, maxLife: 0.48, color: '#5cff72' });
      this.spawnDust(enemy.x, this.renderer.groundY - 40, '#5cff72', 28);
      if (Math.abs(enemy.x - f.x) < 420) {
        this.applyHit(f, enemy, Math.round(210 * dmgScale), 700, -460, true);
      }
    } else if (id === 'arya') {
      // KHATAM! TATA! BYE-BYE! — Shadow Assassin Blitz
      for (let i = 0; i < 4; i++) {
        this.state.afterimages.push({
          fighter: f.def, x: f.x + (enemy.x - f.x) * (i / 4), y: f.y,
          facing: f.facing, pose: { state: 'attack', attackType: 'heavy', attackProgress: 0.5, walkCycle: 0, blocking: false, vx: 600 },
          alpha: 0.85 - i * 0.15,
        });
      }
      f.x = Math.max(90, Math.min(1190, enemy.x - f.facing * 68));
      f.y = enemy.y;
      this.state.groundEffects.push({ kind: 'shockwave', x: enemy.x, radius: 195, life: 0.42, maxLife: 0.42, color: '#b692ff' });
      this.spawnDust(enemy.x, enemy.y - 60, '#b692ff', 24);
      this.applyHit(f, enemy, Math.round(255 * dmgScale), 680, -420, true);
    } else {
      // THE MOUNTAIN: PEHLI FURSAT MEIN NIKAL! — Colossal Yeet Slam
      f.x = Math.max(90, Math.min(1190, enemy.x - f.facing * 82));
      f.y = enemy.y;
      this.state.groundEffects.push({ kind: 'shockwave', x: enemy.x, radius: 240, life: 0.48, maxLife: 0.48, color: '#ff3b3b' });
      this.spawnDust(enemy.x, enemy.y - 50, '#ff3b3b', 28);
      this.applyHit(f, enemy, Math.round(265 * dmgScale), 880, -510, true);
    }
  }

  updateFighter(f, enemy, dt) {
    if (f.hitFlash > 0) f.hitFlash -= dt;
    if (f.parryTimer > 0) f.parryTimer -= dt;
    if (f.specialCd > 0) f.specialCd -= dt;
    if (f.superCd > 0) f.superCd = Math.max(0, f.superCd - dt);
    if (f.superTimer > 0) f.superTimer = Math.max(0, f.superTimer - dt);
    if (f.tauntCd > 0) f.tauntCd -= dt;
    if (f.tauntTimer > 0) f.tauntTimer -= dt;
    if (f.slowTimer > 0) f.slowTimer -= dt;
    if (f.buffTimer > 0) {
      f.buffTimer -= dt;
      if (f.buffTimer <= 0) f.buffType = null;
    }
    if (f.comboResetTimer > 0) {
      f.comboResetTimer -= dt;
      if (f.comboResetTimer <= 0) f.comboStep = 0;
    }

    if (f.hurtTimer > 0) {
      f.hurtTimer -= dt;
      f.state = f.isDead ? 'ko' : 'hurt';
      if (f.hurtTimer <= 0) {
        enemy.comboCount = 0;
      }
    }

    if (f.attackTimer > 0) {
      f.attackTimer -= dt;
      const progress = 1 - f.attackTimer / f.attackDuration;
      if (!f.attackHitDone && progress >= 0.35 && progress <= 0.72) {
        this.checkMeleeHit(f, enemy);
        this.checkBarrelHit(f);
      }
      if (f.attackTimer <= 0 && !f.isDead) {
        f.state = 'idle';
      }
    }

    if (f.attackTimer <= 0 && f.hurtTimer <= 0 && !f.isDead) {
      f.facing = enemy.x >= f.x ? 1 : -1;
    }

    const prevY = f.y;
    f.vy += 1950 * dt;
    f.x += f.vx * dt;
    f.y += f.vy * dt;

    // Platform one-way landing (unless holding Down to drop through!)
    const wantsDrop = this.keys[f.slot === 0 ? 'KeyS' : 'ArrowDown'] || this.remoteHold[f.slot + 1]?.down;
    let landed = false;
    if (!wantsDrop && f.vy >= 0 && !f.isDead) {
      for (const pl of this.state.platforms) {
        if (f.x >= pl.x - 14 && f.x <= pl.x + pl.w + 14 && prevY <= pl.y + 8 && f.y >= pl.y) {
          f.y = pl.y;
          f.vy = 0;
          f.jumpsLeft = 2;
          landed = true;
          break;
        }
      }
    }

    if (!landed && f.y >= this.renderer.groundY) {
      f.y = this.renderer.groundY;
      f.vy = 0;
      f.jumpsLeft = 2;
      landed = true;
    }

    if (landed && (f.hurtTimer > 0 || f.attackTimer > 0 || f.isDead)) {
      f.vx *= 0.82;
    } else if (!landed) {
      f.vx *= 0.96;
    }

    if (Math.abs(f.vx) > 20 && landed) {
      f.walkCycle += dt * 15;
    }

    // Wall Bounce Physics when launched hard!
    if (f.x < 65) {
      f.x = 65;
      if (f.hurtTimer > 0 && Math.abs(f.vx) > 340) {
        f.vx = Math.abs(f.vx) * 0.65;
        f.vy = -260;
        window.GoK.audio.wallBounce();
        this.state.camera.shakeMag = 12;
        this.spawnFloatText(105, f.y - 100, 'WALL BOUNCE!', '#ff9f43', 26);
        this.spawnDust(65, f.y - 50, '#ffffff', 12);
      }
    } else if (f.x > 1215) {
      f.x = 1215;
      if (f.hurtTimer > 0 && Math.abs(f.vx) > 340) {
        f.vx = -Math.abs(f.vx) * 0.65;
        f.vy = -260;
        window.GoK.audio.wallBounce();
        this.state.camera.shakeMag = 12;
        this.spawnFloatText(1175, f.y - 100, 'WALL BOUNCE!', '#ff9f43', 26);
        this.spawnDust(1215, f.y - 50, '#ffffff', 12);
      }
    }
  }

  checkBarrelHit(attacker) {
    for (const b of this.state.barrels) {
      if (!b.active) continue;
      if (Math.abs(attacker.x - b.x) < 105 && attacker.y >= this.renderer.groundY - 40) {
        this.explodeBarrel(b, attacker);
      }
    }
  }

  explodeBarrel(barrel, triggerFighter) {
    barrel.active = false;
    window.GoK.audio.explosion();
    this.state.camera.shakeMag = 22;
    this.state.groundEffects.push({ kind: 'shockwave', x: barrel.x, radius: 220, life: 0.45, maxLife: 0.45, color: '#5cff72' });
    this.spawnDust(barrel.x, this.renderer.groundY - 30, '#5cff72', 26);
    this.spawnFloatText(barrel.x, this.renderer.groundY - 95, '💚 WILDFIRE BLAST!', '#5cff72', 30);

    for (const f of this.state.fighters) {
      if (!f.isDead && Math.abs(f.x - barrel.x) < 220) {
        this.applyHit(triggerFighter || f, f, 130, 560, -390, true, true);
      }
    }
  }

  checkMeleeHit(attacker, defender) {
    const reach = (attacker.attackType === 'heavy' ? 132 : 108) * attacker.def.scale;
    const dx = (defender.x - attacker.x) * attacker.facing;
    const dy = Math.abs(defender.y - attacker.y);
    if (dx > -22 && dx <= reach && dy < 95) {
      attacker.attackHitDone = true;
      const isHeavy = attacker.attackType === 'heavy';
      const baseDmg = isHeavy ? 118 : (attacker.comboStep === 3 ? 74 : 48);
      const dmg = Math.round(baseDmg * (attacker.def.stats.power / 80));
      const kbX = isHeavy || attacker.comboStep === 3 ? 520 : 185;
      const kbY = isHeavy ? -330 : -115;
      this.applyHit(attacker, defender, dmg, kbX, kbY, isHeavy);
    }
  }

  applyHit(attacker, defender, rawDmg, kbX, kbY, guardBreak, selfHazard = false) {
    if (defender.isDead) return;
    const dir = selfHazard ? (defender.x < 640 ? 1 : -1) : (defender.x >= attacker.x ? 1 : -1);

    if (!selfHazard && defender.blocking && defender.parryTimer > 0 && !guardBreak) {
      window.GoK.audio.parry();
      this.state.hitstop = 0.08;
      defender.fury = Math.min(100, defender.fury + 22);
      attacker.hurtTimer = 0.35;
      attacker.vx = -dir * 260;
      this.spawnDust(defender.x, defender.y - 60, '#ffe17d', 14);
      this.spawnFloatText(defender.x, defender.y - 140, 'PARRY OP!', '#ffe17d', 30);
      return;
    }

    if (!selfHazard && defender.blocking && !guardBreak) {
      const chip = Math.round(rawDmg * 0.25);
      defender.hp = Math.max(0, defender.hp - chip);
      defender.vx = dir * kbX * 0.45;
      attacker.fury = Math.min(100, attacker.fury + 6);
      defender.fury = Math.min(100, defender.fury + 8);
      window.GoK.audio.block();
      this.spawnDust(defender.x, defender.y - 60, '#7be3ff', 6);
      this.spawnFloatText(defender.x, defender.y - 115, `BLOCK -${chip}`, '#7be3ff', 20);
      if (defender.hp <= 0) this.triggerKO(attacker, defender);
      return;
    }

    const mult = (!selfHazard && attacker.buffType === 'chai' ? 1.85 : 1) * (!selfHazard && attacker.superTimer > 0 ? 1.38 : 1);
    const kbMult = !selfHazard && attacker.buffType === 'kursi' ? 1.35 : 1;
    const defFactor = 1 - (defender.def.stats.defense - 75) * 0.003;
    const dmg = Math.max(12, Math.round(rawDmg * mult * defFactor));

    defender.hp = Math.max(0, defender.hp - dmg);
    defender.hurtTimer = guardBreak ? 0.42 : 0.22;
    defender.attackTimer = 0;
    defender.hitFlash = 0.14;
    defender.vx = dir * kbX * kbMult;
    defender.vy = kbY;

    if (!selfHazard) {
      attacker.fury = Math.min(100, attacker.fury + (guardBreak ? 18 : 12));
      if (attacker.superCd > 0) attacker.superCd = Math.max(0, attacker.superCd - 0.65);
      attacker.comboCount += 1;
      if (attacker.slot === 0) {
        this.state.stats.dmgDealt += dmg;
        this.state.stats.maxCombo = Math.max(this.state.stats.maxCombo, attacker.comboCount);
      }
    }
    defender.fury = Math.min(100, defender.fury + 9);

    this.state.hitstop = guardBreak ? 0.085 : 0.042;
    this.state.camera.shakeMag = guardBreak ? 18 : 8;
    if (guardBreak) window.GoK.audio.hitHeavy();
    else window.GoK.audio.hitLight();
    this.onHaptic(defender.slot + 1, guardBreak ? 65 : 28);

    // Comic Impact Star + Particles
    this.state.impactStars.push({
      x: (attacker.x + defender.x) * 0.5,
      y: defender.y - 65,
      size: guardBreak ? 46 : 28,
      color: guardBreak ? '#ff4d4d' : '#ffe17d',
      life: 0.18,
      maxLife: 0.18,
    });

    this.spawnDust(defender.x, defender.y - 62, attacker.def.colors.aura, guardBreak ? 20 : 11);
    this.spawnFloatText(defender.x, defender.y - 125, `-${dmg}`, '#ffe17d', guardBreak ? 36 : 26);

    if (!selfHazard && (guardBreak || attacker.comboCount >= 3)) {
      const words = window.GoK.MEME_CALLOUTS;
      const word = words[Math.floor(Math.random() * words.length)];
      this.spawnFloatText(defender.x + (Math.random() - 0.5) * 50, defender.y - 168, word, '#ff6b2b', 29);
      if (attacker.comboCount >= 3 && Math.random() < 0.45) {
        const lines = window.GoK.TAUNTS[defender.def.id] || ['Arey bhai bhai!'];
        this.spawnSpeechBubble(defender, lines[Math.floor(Math.random() * lines.length)]);
      }
    }

    if (defender.hp <= 0) {
      this.triggerKO(selfHazard ? this.state.fighters[1 - defender.slot] : attacker, defender);
    }
  }

  triggerKO(winner, loser) {
    loser.isDead = true;
    loser.state = 'ko';
    loser.vy = -480;
    loser.vx = (loser.x >= winner.x ? 1 : -1) * 560;

    this.state.phase = 'ko';
    this.state.phaseTimer = 1.95;
    this.state.timeScale = 0.25;
    this.state.camera.shakeMag = 26;
    this.state.roundsWon[winner.slot] += 1;

    window.GoK.audio.ko();
    this.onHaptic(1, 90);
    this.onHaptic(2, 90);
    this.onBanner(winner.def.shortName, 'K.O.!', 1600);
  }

  resolveTimeOut() {
    const [f1, f2] = this.state.fighters;
    const winner = f1.hp >= f2.hp ? f1 : f2;
    const loser = winner === f1 ? f2 : f1;
    this.triggerKO(winner, loser);
  }

  advanceRoundOrEnd() {
    const s = this.state;
    if (s.roundsWon[0] >= 2 || s.roundsWon[1] >= 2) {
      s.phase = 'end';
      this.stop();
      const winnerSlot = s.roundsWon[0] >= 2 ? 0 : 1;
      this.onMatchEnd({
        winnerSlot,
        winnerDef: s.fighters[winnerSlot].def,
        stats: s.stats,
      });
    } else {
      s.round += 1;
      this.resetRound();
    }
  }

  resolvePushApart(f1, f2) {
    if (f1.isDead || f2.isDead) return;
    const minDist = 48;
    const dx = f2.x - f1.x;
    const dy = Math.abs(f2.y - f1.y);
    if (Math.abs(dx) < minDist && dy < 75) {
      const push = (minDist - Math.abs(dx)) * 0.5;
      const sign = dx >= 0 ? 1 : -1;
      f1.x -= sign * push;
      f2.x += sign * push;
    }
  }

  updateProjectiles(dt) {
    const s = this.state;
    for (let i = s.projectiles.length - 1; i >= 0; i--) {
      const p = s.projectiles[i];
      p.life -= dt;
      if (p.gravity) p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      if (p.bounce && p.y >= this.renderer.groundY - 12) {
        p.y = this.renderer.groundY - 12;
        p.vy = -340;
        this.spawnDust(p.x, this.renderer.groundY, '#5cff72', 6);
      }

      // Check hitting Wildfire barrels!
      for (const b of s.barrels) {
        if (b.active && Math.abs(p.x - b.x) < 35 && Math.abs(p.y - (b.y - 25)) < 45) {
          this.explodeBarrel(b, s.fighters[p.owner]);
        }
      }

      const target = s.fighters[1 - p.owner];
      const attacker = s.fighters[p.owner];
      if (!target.isDead && Math.abs(p.x - target.x) < p.radius + 26 && Math.abs(p.y - (target.y - 55)) < 68) {
        if (p.slow) target.slowTimer = 2.0;
        this.applyHit(attacker, target, p.dmg, 340, -210, false);
        s.projectiles.splice(i, 1);
        continue;
      }

      if (p.life <= 0 || p.x < -100 || p.x > 1380) {
        s.projectiles.splice(i, 1);
      }
    }
  }

  updateEffects(dt) {
    const s = this.state;
    for (let i = s.particles.length - 1; i >= 0; i--) {
      const pt = s.particles[i];
      pt.life -= dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vy += 450 * dt;
      if (pt.life <= 0) s.particles.splice(i, 1);
    }
    for (let i = s.groundEffects.length - 1; i >= 0; i--) {
      const fx = s.groundEffects[i];
      fx.life -= dt;
      if (fx.life <= 0) s.groundEffects.splice(i, 1);
    }
    for (let i = s.afterimages.length - 1; i >= 0; i--) {
      s.afterimages[i].alpha -= dt * 3.2;
      if (s.afterimages[i].alpha <= 0) s.afterimages.splice(i, 1);
    }
    for (let i = s.floatTexts.length - 1; i >= 0; i--) {
      const fl = s.floatTexts[i];
      fl.life -= dt;
      fl.y -= 55 * dt;
      if (fl.life <= 0) s.floatTexts.splice(i, 1);
    }
    for (let i = s.speechBubbles.length - 1; i >= 0; i--) {
      const sb = s.speechBubbles[i];
      sb.life -= dt;
      if (sb.life <= 0) s.speechBubbles.splice(i, 1);
    }
    for (let i = s.impactStars.length - 1; i >= 0; i--) {
      const st = s.impactStars[i];
      st.life -= dt;
      if (st.life <= 0) s.impactStars.splice(i, 1);
    }
  }

  updateCamera(dt) {
    const s = this.state;
    const [f1, f2] = s.fighters;
    const midX = (f1.x + f2.x) * 0.5;
    const dist = Math.abs(f1.x - f2.x);
    const targetZoom = Math.max(0.92, Math.min(1.16, 1.24 - dist / 1450));
    const clampedX = Math.max(540, Math.min(740, midX));

    s.camera.x += (clampedX - s.camera.x) * Math.min(1, dt * 7);
    s.camera.zoom += (targetZoom - s.camera.zoom) * Math.min(1, dt * 5);

    if (s.camera.shakeMag > 0.2) {
      s.camera.shakeX = (Math.random() - 0.5) * 2 * s.camera.shakeMag;
      s.camera.shakeY = (Math.random() - 0.5) * 2 * s.camera.shakeMag;
      s.camera.shakeMag *= Math.pow(0.05, dt);
    } else {
      s.camera.shakeX = 0;
      s.camera.shakeY = 0;
      s.camera.shakeMag = 0;
    }
  }

  spawnDust(x, y, color, count) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 70 + Math.random() * 260;
      this.state.particles.push({
        x, y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 90,
        size: 3 + Math.random() * 5,
        color,
        life: 0.32 + Math.random() * 0.25,
        maxLife: 0.55,
      });
    }
  }

  spawnFloatText(x, y, text, color, size) {
    this.state.floatTexts.push({
      x, y, text, color, size,
      life: 0.9,
      maxLife: 0.9,
    });
  }

  spawnSpeechBubble(fighter, text) {
    this.state.speechBubbles = this.state.speechBubbles.filter((b) => b.fighter !== fighter);
    this.state.speechBubbles.push({ fighter, text, life: 1.75 });
  }
}

window.GoK.CombatEngine = CombatEngine;
