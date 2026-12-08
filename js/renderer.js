window.GoK = window.GoK || {};

class GameRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.width = 1280;
    this.height = 720;
    this.groundY = 585;
    this.ambientParticles = [];
    this.stars = [];
    this.fogWisps = [];
    this.textures = {};
    // Cached static backdrop (see getArenaLayer) - this is the single biggest
    // performance win on phones.
    this.arenaLayer = null;
    this.arenaLayerId = null;
    this.arenaLayerScale = 0;
    this._flameSpecs = [];
    this._captureFlames = false;
    this._fogSprites = {};
    this.pixelScale = 1;
    this.lowPower = false;
    // Set when the device profile (small phone screen) demands the light
    // renderer - the adaptive watchdog is not allowed to lift it again.
    this.lowPowerForced = false;
    this.initAmbient(95);
    this.initStars(80);
    this.initFog(14);
    this.buildTextures();
  }

  initAmbient(count) {
    this.ambientParticles = [];
    for (let i = 0; i < count; i++) {
      const depth = 0.35 + Math.random() * 0.95;
      this.ambientParticles.push({
        x: Math.random() * this.width,
        y: Math.random() * this.height,
        vx: (Math.random() - 0.5) * 42 * depth,
        vy: (20 + Math.random() * 55) * depth,
        size: (1.0 + Math.random() * 2.4) * depth,
        alpha: 0.18 + Math.random() * 0.55,
        phase: Math.random() * Math.PI * 2,
        depth,
      });
    }
  }

  initStars(count) {
    this.stars = [];
    for (let i = 0; i < count; i++) {
      this.stars.push({
        x: -200 + Math.random() * 1680,
        y: -40 + Math.random() * 340,
        r: 0.6 + Math.random() * 1.5,
        twinkle: Math.random() * Math.PI * 2,
      });
    }
  }

  initFog(count) {
    this.fogWisps = [];
    for (let i = 0; i < count; i++) {
      this.fogWisps.push({
        x: -200 + Math.random() * 1680,
        y: this.groundY - 12 - Math.random() * 55,
        rx: 130 + Math.random() * 190,
        ry: 22 + Math.random() * 26,
        speed: 12 + Math.random() * 22,
        alpha: 0.08 + Math.random() * 0.12,
      });
    }
  }

  buildTextures() {
    if (typeof document === 'undefined') return;
    // Stone masonry texture tile (for castle walls & stone floors)
    const stone = document.createElement('canvas');
    stone.width = 256;
    stone.height = 256;
    const sctx = stone.getContext('2d');
    sctx.fillStyle = 'rgba(0,0,0,0)';
    sctx.fillRect(0, 0, 256, 256);

    // Subtle mineral grain
    for (let i = 0; i < 900; i++) {
      const gx = Math.random() * 256;
      const gy = Math.random() * 256;
      const shade = Math.random() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.09)';
      sctx.fillStyle = shade;
      sctx.fillRect(gx, gy, 2 + Math.random() * 4, 1 + Math.random() * 3);
    }
    // Ashlar block mortar lines
    sctx.strokeStyle = 'rgba(0,0,0,0.22)';
    sctx.lineWidth = 1.5;
    for (let row = 0; row < 8; row++) {
      const y = row * 32;
      sctx.beginPath();
      sctx.moveTo(0, y);
      sctx.lineTo(256, y);
      sctx.stroke();
      const offset = (row % 2) * 32;
      for (let col = 0; col < 4; col++) {
        const x = (col * 64 + offset) % 256;
        sctx.beginPath();
        sctx.moveTo(x, y);
        sctx.lineTo(x, y + 32);
        sctx.stroke();
      }
    }
    this.textures.stonePattern = this.ctx.createPattern(stone, 'repeat');

    // Cracked organic rock/ice noise tile
    const grit = document.createElement('canvas');
    grit.width = 200;
    grit.height = 200;
    const gctx = grit.getContext('2d');
    for (let i = 0; i < 1200; i++) {
      const gx = Math.random() * 200;
      const gy = Math.random() * 200;
      gctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.1)';
      gctx.fillRect(gx, gy, 1.5 + Math.random() * 3, 1.5 + Math.random() * 3);
    }
    // Micro cracks
    gctx.strokeStyle = 'rgba(0,0,0,0.18)';
    gctx.lineWidth = 1;
    for (let c = 0; c < 14; c++) {
      let cx = Math.random() * 200;
      let cy = Math.random() * 200;
      gctx.beginPath();
      gctx.moveTo(cx, cy);
      for (let s = 0; s < 4; s++) {
        cx += (Math.random() - 0.5) * 28;
        cy += (Math.random() - 0.5) * 22;
        gctx.lineTo(cx, cy);
      }
      gctx.stroke();
    }
    this.textures.gritPattern = this.ctx.createPattern(grit, 'repeat');
  }

  // Resizes the backing store to the device pixel density and keeps the
  // renderer working in its fixed 1280x720 design space.
  setCanvasSize(w, h) {
    if (this.canvas.width === w && this.canvas.height === h) return;
    const oldScale = this.pixelScale;
    this.canvas.width = w;
    this.canvas.height = h;
    this.pixelScale = w / this.width;
    // Patterns are tied to this context, so rebuild them when it changed.
    if (Math.abs(this.pixelScale - oldScale) > 0.001) this.buildTextures();
    // The cached backdrop has to be re-baked at the new resolution.
    this.arenaLayer = null;
    this.arenaLayerId = null;
  }

  getArenaRimColor(arenaId) {
    if (arenaId === 'redkeep') return 'rgba(255, 185, 95, 0.72)';
    if (arenaId === 'winterfell') return 'rgba(180, 220, 255, 0.65)';
    if (arenaId === 'dragonstone') return 'rgba(255, 115, 45, 0.78)';
    return 'rgba(120, 230, 255, 0.75)';
  }

  drawFlame(ctx, x, y, scale, time, seed = 0, green = false) {
    // While the backdrop is baked we only remember where the torches are so
    // they can be animated live on top of the cached layer.
    if (this._captureFlames) {
      this._flameSpecs.push({ x, y, scale, seed, green });
      return;
    }
    const flick = Math.sin(time * 16 + seed) * 3.5 * scale;
    const h = (28 + Math.sin(time * 11 + seed * 2) * 6) * scale;
    ctx.save();
    ctx.translate(x, y);

    // Subtle rising smoke above torch
    ctx.fillStyle = 'rgba(18, 16, 18, 0.22)';
    for (let s = 0; s < 3; s++) {
      const sy = -h - 10 * scale - ((time * 24 + seed * 7 + s * 14) % 34) * scale;
      const sx = Math.sin(time * 3 + s + seed) * 5 * scale;
      ctx.beginPath();
      ctx.arc(sx, sy, (6 + s * 2.5) * scale, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.globalCompositeOperation = 'lighter';
    const glow = ctx.createRadialGradient(0, -h * 0.4, 2, 0, -h * 0.4, 46 * scale);
    if (green) {
      glow.addColorStop(0, 'rgba(130, 255, 160, 0.52)');
      glow.addColorStop(0.5, 'rgba(34, 211, 90, 0.18)');
      glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    } else {
      glow.addColorStop(0, 'rgba(255, 180, 75, 0.55)');
      glow.addColorStop(0.5, 'rgba(255, 75, 15, 0.18)');
      glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    }
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, -h * 0.4, 46 * scale, 0, Math.PI * 2);
    ctx.fill();

    // Outer flame tongue
    ctx.fillStyle = green ? 'rgba(40, 230, 100, 0.85)' : 'rgba(255, 90, 18, 0.86)';
    ctx.beginPath();
    ctx.moveTo(-9 * scale, 0);
    ctx.quadraticCurveTo(-11 * scale, -h * 0.55, flick, -h);
    ctx.quadraticCurveTo(11 * scale, -h * 0.55, 9 * scale, 0);
    ctx.closePath();
    ctx.fill();

    // Inner incandescent core
    ctx.fillStyle = green ? 'rgba(225, 255, 230, 0.96)' : 'rgba(255, 244, 185, 0.96)';
    ctx.beginPath();
    ctx.moveTo(-4.5 * scale, 0);
    ctx.quadraticCurveTo(-4.5 * scale, -h * 0.4, flick * 0.5, -h * 0.65);
    ctx.quadraticCurveTo(4.5 * scale, -h * 0.4, 4.5 * scale, 0);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  render(state) {
    const ctx = this.ctx;
    ctx.save();
    // Everything is drawn in the fixed 1280x720 design space; the canvas
    // backing store is what carries the device resolution.
    ctx.setTransform(this.pixelScale, 0, 0, this.pixelScale, 0, 0);

    const cam = state.camera;
    ctx.translate(this.width / 2 + cam.shakeX, this.height / 2 + cam.shakeY);
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-cam.x, -cam.y);

    // 1. Arena Background & Textured Perspective Floor
    this.drawArena(state.arena, state.time, cam.x);

    // Dramatic slow-mo / ultimate backdrop dim
    if (state.timeScale < 0.85) {
      ctx.save();
      ctx.fillStyle = `rgba(4, 6, 12, ${(1 - state.timeScale) * 0.68})`;
      ctx.fillRect(-300, -150, 1900, 1000);
      ctx.restore();
    }

    // 1b. Floating Platforms & Active Barrels
    this.drawPlatforms(state.platforms, state.arena, state.time);
    this.drawBarrels(state.barrels, state.time);

    // 1c. Hazard Warning Beam
    if (state.hazardWarning) {
      this.drawHazardWarning(state.hazardWarning, state.time);
    }

    // 2. Arena Ground Effects
    for (const fx of state.groundEffects) {
      this.drawGroundEffect(fx, state.time);
    }

    // 2b. Power-Up Pickups
    for (const pk of state.pickups) {
      this.drawPickup(pk, state.time);
    }

    // 3. Fighter Floor Reflections (subtle mirror sheen on polished stone / ice)
    if (state.arena.id === 'redkeep' || state.arena.id === 'hardhome') {
      for (const f of state.fighters) {
        this.drawFighterFloorReflection(f, state.time, state.arena.id);
      }
    }

    // 4. Fighter Afterimages
    for (const ghost of state.afterimages) {
      ctx.save();
      ctx.globalAlpha = ghost.alpha * 0.36;
      this.drawFighterBody(ctx, ghost.fighter, ghost.x, ghost.y, ghost.facing, ghost.pose, state.time, true, null);
      ctx.restore();
    }

    // 5. Fighters
    const rimColor = this.getArenaRimColor(state.arena.id);
    const fighters = [...state.fighters].sort((a, b) => (a.attackTimer > 0 ? 1 : -1));
    for (const f of fighters) {
      this.drawFighter(f, state.time, rimColor);
    }

    // 6. Projectiles & Summons
    for (const p of state.projectiles) {
      this.drawProjectile(p, state.time);
    }

    // 7. Combat Sparks, Particles & Impact Bursts
    for (const pt of state.particles) {
      this.drawParticle(pt);
    }
    for (const st of state.impactStars) {
      this.drawImpactStar(st);
    }

    // 8. Foreground Silhouette Framing (gives true 3D camera depth)
    this.drawForegroundFraming(state.arena, cam.x);

    // 9. Callouts & Speech Bubbles
    for (const fl of state.floatTexts) {
      this.drawFloatText(fl);
    }
    for (const sb of state.speechBubbles) {
      this.drawSpeechBubble(sb);
    }

    ctx.restore();

    // 10. Dramatic Speed-Lines during Super Slow-Mo
    if (state.timeScale < 0.7) {
      this.drawSpeedLines(state.time, 1 - state.timeScale);
    }

    // 11. Screen Flash & Cinematic Vignette
    if (state.screenFlash > 0) {
      ctx.save();
      ctx.fillStyle = `rgba(255, 245, 220, ${Math.min(0.55, state.screenFlash)})`;
      ctx.fillRect(0, 0, this.width, this.height);
      ctx.restore();
    }

    const vig = ctx.createRadialGradient(
      this.width / 2, this.height / 2, this.width * 0.35,
      this.width / 2, this.height / 2, this.width * 0.78
    );
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(3,5,10,0.58)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, this.width, this.height);
  }

  drawFighterFloorReflection(f, time, arenaId) {
    if (f.y < this.groundY - 120) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(f.x, this.groundY + 4);
    ctx.scale(1, -0.32);
    ctx.globalAlpha = arenaId === 'hardhome' ? 0.16 : 0.1;
    const pose = {
      state: f.state,
      attackType: f.attackType,
      attackProgress: f.attackDuration > 0 ? 1 - f.attackTimer / f.attackDuration : 0,
      walkCycle: f.walkCycle,
      hitFlash: 0,
      blocking: f.blocking,
      parryGlow: false,
      vx: f.vx,
      vy: f.vy,
    };
    this.drawFighterBody(ctx, f.def, 0, 0, f.facing, pose, time, true, null);
    ctx.restore();
  }

  drawForegroundFraming(arena, camX) {
    const ctx = this.ctx;
    const pNear = (camX - 640) * 0.42;
    ctx.save();
    // Darkened foreground stone/ice framing arches at far left/right
    ctx.fillStyle = 'rgba(5, 6, 10, 0.78)';
    const lx = -65 - pNear;
    const rx = 1345 - pNear;
    if (arena.id === 'redkeep' || arena.id === 'dragonstone') {
      ctx.fillRect(lx - 60, -100, 95, 920);
      ctx.fillRect(rx - 35, -100, 95, 920);
    } else if (arena.id === 'hardhome') {
      ctx.beginPath();
      ctx.moveTo(lx - 70, 760);
      ctx.lineTo(lx + 45, 760);
      ctx.lineTo(lx + 10, 420);
      ctx.lineTo(lx - 70, 340);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(rx + 70, 760);
      ctx.lineTo(rx - 45, 760);
      ctx.lineTo(rx - 10, 420);
      ctx.lineTo(rx + 70, 340);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  drawSpeedLines(time, intensity) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(this.width / 2, this.height / 2);
    ctx.globalAlpha = Math.min(0.32, intensity * 0.48);
    ctx.strokeStyle = '#ffe9b0';
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * Math.PI * 2 + Math.sin(time * 24 + i) * 0.03;
      const r1 = 300 + ((i * 41) % 130);
      const r2 = 760;
      ctx.lineWidth = 1.2 + (i % 3) * 0.8;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r1, Math.sin(a) * r1);
      ctx.lineTo(Math.cos(a) * r2, Math.sin(a) * r2);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawArena(arena, time, camX) {
    const ctx = this.ctx;
    const pMid = (camX - 640) * 0.18;

    // The backdrop never changes, so it is baked once into an offscreen
    // canvas and blitted. Rebuilding it every frame meant ~5 million pixels
    // of gradients and blend modes per frame, which is what made phones lag.
    const layer = this.getArenaLayer(arena);
    ctx.drawImage(layer, -260, -40, 1800, 800);

    // Torches stay live so they keep flickering.
    for (let i = 0; i < this._flameSpecs.length; i++) {
      const s = this._flameSpecs[i];
      this.drawFlame(ctx, s.x, s.y, s.scale, time, s.seed, s.green);
    }

    // Drifting Volumetric Ground Fog / Smoke Layer
    this.drawGroundFog(ctx, arena, time, pMid);

    // Ambient snow / embers
    this.drawAmbient(arena, time);
  }

  // Bakes the static parts of an arena (sky, walls, floor, decals) into an
  // offscreen canvas. Torch positions are captured on the way so they can
  // still be animated live.
  getArenaLayer(arena) {
    const ps = Math.min(Math.max(this.pixelScale, 0.5), 1.5);
    if (this.arenaLayer && this.arenaLayerId === arena.id && this.arenaLayerScale === ps) {
      return this.arenaLayer;
    }

    const c = document.createElement('canvas');
    c.width = Math.round(1800 * ps);
    c.height = Math.round(800 * ps);
    const cx = c.getContext('2d');
    // world (-260,-40) maps to layer (0,0)
    cx.setTransform(ps, 0, 0, ps, 260 * ps, 40 * ps);

    this._captureFlames = true;
    this._flameSpecs = [];
    this.drawArenaStatic(cx, arena, 0, 0);
    this._captureFlames = false;

    this.arenaLayer = c;
    this.arenaLayerId = arena.id;
    this.arenaLayerScale = ps;
    return c;
  }

  drawArenaStatic(ctx, arena, pFar, pMid) {
    const w = 1800;
    const left = -260;

    // Multi-Stop Atmospheric Sky
    const sky = ctx.createLinearGradient(0, -100, 0, this.groundY);
    sky.addColorStop(0, arena.skyTop);
    sky.addColorStop(0.62, arena.skyBottom);
    sky.addColorStop(1, arena.floorColor);
    ctx.fillStyle = sky;
    ctx.fillRect(left, -150, w, this.groundY + 150);

    if (arena.id === 'redkeep') {
      this.drawRedKeepArena(ctx, 0, pFar, pMid);
    } else if (arena.id === 'winterfell') {
      this.drawWinterfellArena(ctx, 0, pFar, pMid);
    } else if (arena.id === 'dragonstone') {
      this.drawDragonstoneArena(ctx, 0, pFar, pMid);
    } else if (arena.id === 'hardhome') {
      this.drawHardhomeArena(ctx, 0, pFar, pMid);
    }

    // Textured 2.5D Perspective Floor
    const floorGrad = ctx.createLinearGradient(0, this.groundY, 0, this.height + 100);
    floorGrad.addColorStop(0, arena.floorColor);
    floorGrad.addColorStop(0.28, '#14151c');
    floorGrad.addColorStop(1, '#040508');
    ctx.fillStyle = floorGrad;
    ctx.fillRect(left, this.groundY, w, 280);

    // Apply procedural stone/grit texture on floor
    if (this.textures.gritPattern) {
      ctx.save();
      ctx.globalAlpha = 0.65;
      ctx.fillStyle = this.textures.gritPattern;
      ctx.fillRect(left, this.groundY, w, 280);
      ctx.restore();
    }

    // Central stage illumination pool
    const floorLight = ctx.createRadialGradient(640 - pMid * 0.4, this.groundY + 26, 20, 640, this.groundY + 42, 580);
    floorLight.addColorStop(0, arena.id === 'hardhome' ? 'rgba(120, 225, 255, 0.2)' : arena.id === 'dragonstone' ? 'rgba(255, 105, 35, 0.22)' : 'rgba(245, 185, 70, 0.16)');
    floorLight.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = floorLight;
    ctx.fillRect(left, this.groundY, w, 240);

    // Perspective stone tile joints
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 2;
    for (let x = -140; x <= 1420; x += 105) {
      ctx.beginPath();
      ctx.moveTo(x, this.groundY);
      ctx.lineTo((x - 640) * 1.52 + 640, this.height + 90);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    for (let x = -138; x <= 1422; x += 105) {
      ctx.beginPath();
      ctx.moveTo(x, this.groundY);
      ctx.lineTo((x - 640) * 1.52 + 642, this.height + 90);
      ctx.stroke();
    }
    const rows = [14, 34, 62, 100, 150];
    for (const dy of rows) {
      ctx.strokeStyle = `rgba(0,0,0,${0.4 - dy * 0.0015})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(left, this.groundY + dy);
      ctx.lineTo(left + w, this.groundY + dy);
      ctx.stroke();
    }

    // Beveled Stone Arena Curb
    ctx.fillStyle = '#08090d';
    ctx.fillRect(left, this.groundY - 2, w, 8);
    const edgeGrad = ctx.createLinearGradient(0, this.groundY - 1, 0, this.groundY + 5);
    edgeGrad.addColorStop(0, 'rgba(255,245,215,0.75)');
    edgeGrad.addColorStop(0.4, arena.floorEdge);
    edgeGrad.addColorStop(1, 'rgba(0,0,0,0.75)');
    ctx.fillStyle = edgeGrad;
    ctx.fillRect(left, this.groundY, w, 4);
  }

  // One soft blob per arena, tinted once, instead of building a fresh
  // radial gradient for every wisp on every frame.
  getFogSprite(arenaId) {
    if (this._fogSprites[arenaId]) return this._fogSprites[arenaId];
    const tint =
      arenaId === 'dragonstone' ? '255, 110, 45' :
      arenaId === 'hardhome' ? '155, 225, 255' :
      arenaId === 'winterfell' ? '190, 215, 240' : '215, 165, 110';
    const s = 256;
    const c = document.createElement('canvas');
    c.width = s;
    c.height = s;
    const x = c.getContext('2d');
    const g = x.createRadialGradient(s / 2, s / 2, 4, s / 2, s / 2, s / 2);
    g.addColorStop(0, `rgba(${tint}, 1)`);
    g.addColorStop(0.45, `rgba(${tint}, 0.4)`);
    g.addColorStop(1, `rgba(${tint}, 0)`);
    x.fillStyle = g;
    x.fillRect(0, 0, s, s);
    this._fogSprites[arenaId] = c;
    return c;
  }

  drawGroundFog(ctx, arena, time, pMid) {
    const sprite = this.getFogSprite(arena.id);
    const step = this.lowPower ? 2 : 1;
    for (let i = 0; i < this.fogWisps.length; i += step) {
      const wisp = this.fogWisps[i];
      const wx = ((wisp.x + time * wisp.speed) % 1760) - 240 - pMid * 0.35;
      ctx.globalAlpha = wisp.alpha;
      ctx.drawImage(sprite, wx - wisp.rx, wisp.y - wisp.ry, wisp.rx * 2, wisp.ry * 2);
    }
    ctx.globalAlpha = 1;
  }

  drawRedKeepArena(ctx, time, pFar, pMid) {
    // Stone Cathedral Wall with procedural masonry texture
    ctx.fillStyle = '#1b0d11';
    ctx.fillRect(-260, 0, 1800, this.groundY);
    if (this.textures.stonePattern) {
      ctx.save();
      ctx.translate(-pFar, 0);
      ctx.fillStyle = this.textures.stonePattern;
      ctx.fillRect(-300, 0, 1900, this.groundY);
      ctx.restore();
    }

    // Overhead warm chandelier/dome lighting
    const ceilGlow = ctx.createRadialGradient(640 - pFar, 40, 30, 640 - pFar, 180, 740);
    ceilGlow.addColorStop(0, 'rgba(255, 175, 85, 0.25)');
    ceilGlow.addColorStop(1, 'rgba(15, 6, 9, 0.3)');
    ctx.fillStyle = ceilGlow;
    ctx.fillRect(-260, -100, 1800, this.groundY + 100);

    // Gothic Lancet Stained-Glass Windows + Volumetric Sunbeams
    for (let i = 0; i < 4; i++) {
      const ax = 190 + i * 300 - pFar;
      ctx.fillStyle = '#231015';
      ctx.beginPath();
      ctx.moveTo(ax - 56, 105);
      ctx.arc(ax, 105, 56, Math.PI, 0);
      ctx.lineTo(ax + 56, 420);
      ctx.lineTo(ax - 56, 420);
      ctx.closePath();
      ctx.fill();

      const glass = ctx.createLinearGradient(ax, 50, ax, 420);
      glass.addColorStop(0, 'rgba(255, 225, 140, 0.45)');
      glass.addColorStop(0.5, 'rgba(235, 115, 50, 0.25)');
      glass.addColorStop(1, 'rgba(110, 30, 35, 0.14)');
      ctx.fillStyle = glass;
      ctx.beginPath();
      ctx.moveTo(ax - 44, 108);
      ctx.arc(ax, 108, 44, Math.PI, 0);
      ctx.lineTo(ax + 44, 412);
      ctx.lineTo(ax - 44, 412);
      ctx.closePath();
      ctx.fill();

      // Iron tracery mullions
      ctx.strokeStyle = 'rgba(22, 10, 14, 0.9)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(ax, 108, 22, 0, Math.PI * 2);
      ctx.moveTo(ax, 64);
      ctx.lineTo(ax, 412);
      ctx.moveTo(ax - 44, 210);
      ctx.lineTo(ax + 44, 210);
      ctx.moveTo(ax - 44, 310);
      ctx.lineTo(ax + 44, 310);
      ctx.stroke();

      // Volumetric Dust-Beam
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const beam = ctx.createLinearGradient(ax, 85, ax + 150, this.groundY);
      beam.addColorStop(0, 'rgba(255, 195, 110, 0.13)');
      beam.addColorStop(1, 'rgba(255, 140, 60, 0)');
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(ax - 42, 115);
      ctx.lineTo(ax + 42, 115);
      ctx.lineTo(ax + 205, this.groundY);
      ctx.lineTo(ax - 5, this.groundY);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Silk Banners with Cloth Folds
    const bannerXs = [40, 340, 940, 1240];
    for (let i = 0; i < bannerXs.length; i++) {
      const bx = bannerXs[i] - pMid;
      const sway = Math.sin(time * 1.9 + i) * 3.5;
      ctx.save();
      ctx.fillStyle = '#9c7129';
      ctx.fillRect(bx - 30, 66, 60, 6);
      const bGrad = ctx.createLinearGradient(bx - 24, 72, bx + 24, 72);
      bGrad.addColorStop(0, '#4f090f');
      bGrad.addColorStop(0.35, '#8c1620');
      bGrad.addColorStop(0.65, '#590b12');
      bGrad.addColorStop(1, '#3b060a');
      ctx.fillStyle = bGrad;
      ctx.beginPath();
      ctx.moveTo(bx - 24, 72);
      ctx.lineTo(bx + 24, 72);
      ctx.lineTo(bx + 22 + sway, 265);
      ctx.lineTo(bx + sway, 298);
      ctx.lineTo(bx - 22 + sway, 265);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#d49d3b';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }

    // Textured Stone Columns + Wall Braziers
    const colXs = [-10, 485, 795, 1290];
    for (let i = 0; i < colXs.length; i++) {
      const cx = colXs[i] - pMid;
      const colGrad = ctx.createLinearGradient(cx - 34, 0, cx + 34, 0);
      colGrad.addColorStop(0, '#120a0d');
      colGrad.addColorStop(0.32, '#3d262b');
      colGrad.addColorStop(0.68, '#26171b');
      colGrad.addColorStop(1, '#0c0709');
      ctx.fillStyle = colGrad;
      ctx.fillRect(cx - 34, 0, 68, this.groundY);
      if (this.textures.stonePattern) {
        ctx.save();
        ctx.globalAlpha = 0.5;
        ctx.fillStyle = this.textures.stonePattern;
        ctx.fillRect(cx - 34, 0, 68, this.groundY);
        ctx.restore();
      }
      ctx.fillStyle = '#2a1a1e';
      ctx.fillRect(cx - 42, this.groundY - 28, 84, 28);
      ctx.fillStyle = '#5c4130';
      ctx.fillRect(cx - 42, this.groundY - 30, 84, 3);

      if (i === 1 || i === 2) {
        const by = 290;
        ctx.fillStyle = '#241e1d';
        ctx.beginPath();
        ctx.moveTo(cx - 17, by);
        ctx.lineTo(cx + 17, by);
        ctx.lineTo(cx + 9, by + 16);
        ctx.lineTo(cx - 9, by + 16);
        ctx.closePath();
        ctx.fill();
        this.drawFlame(ctx, cx, by + 2, 1.2, time, i * 3.1, false);
      }
    }

    // Forged IRON THRONE (Lohe Ki Kursi)
    const tx = 640 - pMid;
    const ty = this.groundY;
    ctx.save();
    const tHalo = ctx.createRadialGradient(tx, ty - 140, 20, tx, ty - 140, 230);
    tHalo.addColorStop(0, 'rgba(255, 175, 70, 0.22)');
    tHalo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = tHalo;
    ctx.beginPath();
    ctx.arc(tx, ty - 140, 230, 0, Math.PI * 2);
    ctx.fill();

    for (let s = -12; s <= 12; s++) {
      const angle = s * 0.062;
      const len = 185 + (12 - Math.abs(s)) * 10 + Math.sin(s * 2.4) * 9;
      ctx.save();
      ctx.translate(tx, ty - 74);
      ctx.rotate(angle);
      const bladeGrad = ctx.createLinearGradient(-6, 0, 6, 0);
      bladeGrad.addColorStop(0, '#100f14');
      bladeGrad.addColorStop(0.42, '#5a5663');
      bladeGrad.addColorStop(0.54, '#a6a0b0');
      bladeGrad.addColorStop(1, '#0f0d12');
      ctx.fillStyle = bladeGrad;
      ctx.beginPath();
      ctx.moveTo(-6, 0);
      ctx.lineTo(-3.5, -len * 0.85);
      ctx.lineTo(0, -len);
      ctx.lineTo(3.5, -len * 0.85);
      ctx.lineTo(6, 0);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#403125';
      ctx.fillRect(-9, -22, 18, 3.5);
      ctx.restore();
    }

    for (let step = 0; step < 3; step++) {
      const sw = 246 - step * 36;
      const sy = ty - (step + 1) * 20;
      const sGrad = ctx.createLinearGradient(tx - sw / 2, sy, tx + sw / 2, sy);
      sGrad.addColorStop(0, '#170f12');
      sGrad.addColorStop(0.5, '#3b2429');
      sGrad.addColorStop(1, '#170f12');
      ctx.fillStyle = sGrad;
      ctx.fillRect(tx - sw / 2, sy, sw, 20);
      ctx.fillStyle = '#b88232';
      ctx.fillRect(tx - sw / 2, sy, sw, 2);
    }
    ctx.fillStyle = '#6e1017';
    ctx.fillRect(tx - 36, ty - 60, 72, 60);
    ctx.fillStyle = '#d49d3b';
    ctx.fillRect(tx - 36, ty - 60, 2.5, 60);
    ctx.fillRect(tx + 33.5, ty - 60, 2.5, 60);

    ctx.fillStyle = '#201b21';
    ctx.fillRect(tx - 46, ty - 95, 92, 35);
    ctx.fillStyle = '#4d4554';
    ctx.fillRect(tx - 54, ty - 102, 16, 42);
    ctx.fillRect(tx + 38, ty - 102, 16, 42);
    ctx.restore();
  }

  drawWinterfellArena(ctx, time, pFar, pMid) {
    // Twinkling stars + realistic shaded moon
    for (const st of this.stars) {
      const a = 0.22 + Math.abs(Math.sin(time * 1.5 + st.twinkle)) * 0.65;
      ctx.fillStyle = `rgba(210, 235, 255, ${a})`;
      ctx.beginPath();
      ctx.arc(st.x - pFar * 0.25, st.y, st.r, 0, Math.PI * 2);
      ctx.fill();
    }
    const moonX = 980 - pFar * 0.35;
    const moonY = 122;
    const moonGlow = ctx.createRadialGradient(moonX, moonY, 18, moonX, moonY, 165);
    moonGlow.addColorStop(0, 'rgba(220, 240, 255, 0.5)');
    moonGlow.addColorStop(0.35, 'rgba(130, 180, 230, 0.18)');
    moonGlow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = moonGlow;
    ctx.beginPath();
    ctx.arc(moonX, moonY, 165, 0, Math.PI * 2);
    ctx.fill();
    const moonDisc = ctx.createRadialGradient(moonX - 10, moonY - 10, 6, moonX, moonY, 40);
    moonDisc.addColorStop(0, '#f4f9ff');
    moonDisc.addColorStop(1, '#b6cde6');
    ctx.fillStyle = moonDisc;
    ctx.beginPath();
    ctx.arc(moonX, moonY, 40, 0, Math.PI * 2);
    ctx.fill();

    // Multi-layered Atmospheric Mountain Range
    const farM = ctx.createLinearGradient(0, 190, 0, this.groundY);
    farM.addColorStop(0, '#3e5e7d');
    farM.addColorStop(1, '#17283a');
    ctx.fillStyle = farM;
    ctx.beginPath();
    ctx.moveTo(-260, this.groundY);
    ctx.lineTo(70 - pFar, 245);
    ctx.lineTo(290 - pFar, 355);
    ctx.lineTo(540 - pFar, 205);
    ctx.lineTo(810 - pFar, 340);
    ctx.lineTo(1080 - pFar, 198);
    ctx.lineTo(1400 - pFar, 325);
    ctx.lineTo(1560, this.groundY);
    ctx.closePath();
    ctx.fill();

    // Mountain Snow Ridges
    ctx.fillStyle = 'rgba(225, 242, 255, 0.38)';
    for (const [px, py, pw] of [[70 - pFar, 245, 76], [540 - pFar, 205, 96], [1080 - pFar, 198, 90]]) {
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px - pw * 0.65, py + pw * 0.55);
      ctx.lineTo(px - pw * 0.15, py + pw * 0.38);
      ctx.lineTo(px + pw * 0.2, py + pw * 0.5);
      ctx.lineTo(px + pw * 0.72, py + pw * 0.55);
      ctx.closePath();
      ctx.fill();
    }

    // Layered Pine Forest Ridge
    ctx.fillStyle = '#0d1824';
    for (let x = -220; x < 1520; x += 44) {
      const h = 70 + ((x * 19) % 58);
      const tx = x - pMid * 0.6;
      ctx.beginPath();
      ctx.moveTo(tx - 22, this.groundY);
      ctx.lineTo(tx, this.groundY - h);
      ctx.lineTo(tx + 22, this.groundY);
      ctx.closePath();
      ctx.fill();
    }

    // Stone Castle Watchtowers
    for (const bx of [85 - pMid, 1185 - pMid]) {
      ctx.fillStyle = '#182534';
      ctx.fillRect(bx - 42, 315, 84, this.groundY - 315);
      if (this.textures.stonePattern) {
        ctx.save();
        ctx.fillStyle = this.textures.stonePattern;
        ctx.fillRect(bx - 42, 315, 84, this.groundY - 315);
        ctx.restore();
      }
      for (let c = -36; c <= 24; c += 20) ctx.fillRect(bx + c, 299, 12, 16);
      this.drawFlame(ctx, bx, 388, 0.7, time, bx, false);
    }

    // Sacred WEIRWOOD TREE with organic branches & textured bark
    const wx = 640 - pMid;
    ctx.save();
    const barkGrad = ctx.createLinearGradient(wx - 58, 280, wx + 58, 280);
    barkGrad.addColorStop(0, '#8ea1b5');
    barkGrad.addColorStop(0.45, '#e8f0f7');
    barkGrad.addColorStop(1, '#687b91');
    ctx.fillStyle = barkGrad;
    ctx.beginPath();
    ctx.moveTo(wx - 78, this.groundY);
    ctx.quadraticCurveTo(wx - 36, 505, wx - 38, 275);
    ctx.lineTo(wx + 38, 275);
    ctx.quadraticCurveTo(wx + 36, 505, wx + 78, this.groundY);
    ctx.closePath();
    ctx.fill();

    // Bark vertical fissures
    ctx.strokeStyle = 'rgba(50, 70, 92, 0.42)';
    ctx.lineWidth = 2;
    for (const ox of [-20, -4, 15]) {
      ctx.beginPath();
      ctx.moveTo(wx + ox, 310);
      ctx.quadraticCurveTo(wx + ox * 1.2, 450, wx + ox * 1.65, this.groundY - 10);
      ctx.stroke();
    }

    // Carved Sad Face + Crimson Sap Tears
    ctx.fillStyle = '#99151b';
    ctx.beginPath();
    ctx.ellipse(wx - 13, 412, 5.5, 3.2, -0.15, 0, Math.PI * 2);
    ctx.ellipse(wx + 13, 412, 5.5, 3.2, 0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(165, 22, 28, 0.72)';
    ctx.fillRect(wx - 14, 415, 2.5, 25);
    ctx.fillRect(wx + 11.5, 415, 2.5, 28);
    ctx.beginPath();
    ctx.arc(wx, 442, 10, Math.PI * 1.05, -0.05);
    ctx.strokeStyle = '#99151b';
    ctx.lineWidth = 3;
    ctx.stroke();

    const puffs = [
      [-95, 272, 76, '#660c12'],
      [95, 272, 76, '#660c12'],
      [-45, 236, 82, '#8c1219'],
      [48, 236, 82, '#8c1219'],
      [0, 210, 94, '#ab1820'],
      [-40, 294, 62, '#bd2028'],
      [45, 294, 62, '#bd2028'],
      [0, 260, 74, '#cf2930'],
    ];
    for (const [px, py, pr, col] of puffs) {
      const sway = Math.sin(time * 1.3 + px * 0.05) * 2.5;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(wx + px + sway, py, pr, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  drawDragonstoneArena(ctx, time, pFar, pMid) {
    // Volcanic Caldera Silhouettes
    ctx.fillStyle = '#180908';
    ctx.beginPath();
    ctx.moveTo(-260, this.groundY);
    ctx.lineTo(120 - pFar, 305);
    ctx.lineTo(280 - pFar, 365);
    ctx.lineTo(640 - pFar, 225);
    ctx.lineTo(940 - pFar, 355);
    ctx.lineTo(1180 - pFar, 285);
    ctx.lineTo(1560, this.groundY);
    ctx.closePath();
    ctx.fill();

    // Glowing Lava Horizon & Molten River
    const lavaGlow = ctx.createLinearGradient(0, 310, 0, this.groundY);
    lavaGlow.addColorStop(0, 'rgba(255, 80, 15, 0)');
    lavaGlow.addColorStop(0.55, 'rgba(255, 70, 15, 0.25)');
    lavaGlow.addColorStop(1, 'rgba(255, 130, 30, 0.65)');
    ctx.fillStyle = lavaGlow;
    ctx.fillRect(-260, 310, 1800, this.groundY - 310);

    const pulse = 0.78 + Math.sin(time * 3.8) * 0.18;
    ctx.fillStyle = `rgba(255, 185, 55, ${pulse})`;
    ctx.fillRect(-260, this.groundY - 12, 1800, 12);
    ctx.fillStyle = '#ff5412';
    ctx.fillRect(-260, this.groundY - 7, 1800, 7);

    // Soaring Detailed Dragon in Sky
    const dx = ((time * 105) % 1760) - 220;
    const dy = 136 + Math.sin(time * 2.4) * 18;
    const flap = Math.sin(time * 7.5);
    ctx.save();
    ctx.translate(dx, dy);
    ctx.fillStyle = '#120808';
    ctx.beginPath();
    ctx.moveTo(-64, 6 + flap * 4);
    ctx.quadraticCurveTo(-24, 12, 0, 8);
    ctx.quadraticCurveTo(22, 6, 44, -7);
    ctx.lineTo(56, -10);
    ctx.lineTo(44, -1);
    ctx.quadraticCurveTo(18, 14, -18, 14);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#1e0b0d';
    ctx.beginPath();
    ctx.moveTo(-4, 2);
    ctx.quadraticCurveTo(-28, -42 - flap * 26, -78, -14 - flap * 18);
    ctx.lineTo(-42, 4);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#2d0f12';
    ctx.beginPath();
    ctx.moveTo(8, 2);
    ctx.quadraticCurveTo(24, -44 - flap * 26, 76, -12 - flap * 18);
    ctx.lineTo(36, 6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ff8c24';
    ctx.fillRect(47, -9, 3.5, 2.5);
    ctx.restore();

    // Jagged Obsidian Rock Spires with Magma Veins & Grit Texture
    const pillars = [[110, 215, 50], [380, 255, 42], [900, 245, 44], [1170, 205, 54]];
    for (let i = 0; i < pillars.length; i++) {
      const [px, topY, halfW] = pillars[i];
      const rx = px - pMid;
      const pGrad = ctx.createLinearGradient(rx - halfW, topY, rx + halfW, this.groundY);
      pGrad.addColorStop(0, '#2c1716');
      pGrad.addColorStop(0.5, '#170d0e');
      pGrad.addColorStop(1, '#3d160b');
      ctx.fillStyle = pGrad;
      ctx.beginPath();
      ctx.moveTo(rx - halfW, this.groundY);
      ctx.lineTo(rx - halfW * 0.45, topY + 35);
      ctx.lineTo(rx + halfW * 0.1, topY);
      ctx.lineTo(rx + halfW * 0.6, topY + 55);
      ctx.lineTo(rx + halfW, this.groundY);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = 'rgba(255, 115, 30, 0.55)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(rx - 4, this.groundY - 12);
      ctx.lineTo(rx + 6, topY + 130);
      ctx.lineTo(rx - 3, topY + 75);
      ctx.stroke();

      if (i === 0 || i === 3) {
        this.drawFlame(ctx, rx, this.groundY - 12, 1.35, time, i * 2.5, false);
      }
    }
  }

  drawHardhomeArena(ctx, time, pFar, pMid) {
    for (const st of this.stars) {
      const a = 0.25 + Math.abs(Math.sin(time * 1.8 + st.twinkle)) * 0.65;
      ctx.fillStyle = `rgba(180, 240, 255, ${a})`;
      ctx.beginPath();
      ctx.arc(st.x - pFar * 0.25, st.y, st.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Shimmering Multi-Ribbon Aurora Borealis
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 3; i++) {
      const baseY = 100 + i * 38;
      const auGrad = ctx.createLinearGradient(0, baseY - 70, 0, baseY + 60);
      auGrad.addColorStop(0, 'rgba(0,0,0,0)');
      auGrad.addColorStop(0.5, i % 2 === 0 ? 'rgba(65, 220, 255, 0.22)' : 'rgba(90, 255, 200, 0.16)');
      auGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = auGrad;
      ctx.beginPath();
      ctx.moveTo(-260, baseY + 60);
      for (let x = -260; x <= 1560; x += 65) {
        const y = baseY + Math.sin(x * 0.007 + time * 1.2 + i * 1.4) * 30;
        ctx.lineTo(x, y - 60);
      }
      ctx.lineTo(1560, baseY + 65);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Towering Faceted Glacial Ice Wall
    const iceWallGrad = ctx.createLinearGradient(0, 140, 0, this.groundY);
    iceWallGrad.addColorStop(0, '#62ccf2');
    iceWallGrad.addColorStop(0.35, '#245e87');
    iceWallGrad.addColorStop(1, '#0c2033');
    ctx.fillStyle = iceWallGrad;
    ctx.beginPath();
    ctx.moveTo(-260, this.groundY);
    ctx.lineTo(60 - pFar, 175);
    ctx.lineTo(290 - pFar, 225);
    ctx.lineTo(520 - pFar, 155);
    ctx.lineTo(790 - pFar, 215);
    ctx.lineTo(1060 - pFar, 160);
    ctx.lineTo(1360 - pFar, 210);
    ctx.lineTo(1560, this.groundY);
    ctx.closePath();
    ctx.fill();

    const facets = [120, 340, 560, 840, 1080];
    for (let i = 0; i < facets.length; i++) {
      const fx = facets[i] - pFar;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(185, 242, 255, 0.14)' : 'rgba(8, 22, 38, 0.28)';
      ctx.beginPath();
      ctx.moveTo(fx - 45, this.groundY);
      ctx.lineTo(fx, 195 + (i % 2) * 35);
      ctx.lineTo(fx + 55, this.groundY);
      ctx.closePath();
      ctx.fill();
    }

    // Foreground Ice Spires
    const spires = [65, 240, 1040, 1215];
    for (let i = 0; i < spires.length; i++) {
      const sx = spires[i] - pMid;
      const sh = i === 0 || i === 3 ? 175 : 120;
      const spGrad = ctx.createLinearGradient(sx - 28, this.groundY - sh, sx + 28, this.groundY);
      spGrad.addColorStop(0, '#a6ecff');
      spGrad.addColorStop(0.45, '#3383b0');
      spGrad.addColorStop(1, '#102b42');
      ctx.fillStyle = spGrad;
      ctx.beginPath();
      ctx.moveTo(sx - 28, this.groundY);
      ctx.lineTo(sx - 6, this.groundY - sh);
      ctx.lineTo(sx + 26, this.groundY);
      ctx.closePath();
      ctx.fill();
    }
  }

  drawPlatforms(platforms, arena, time) {
    if (!platforms) return;
    const ctx = this.ctx;
    for (let i = 0; i < platforms.length; i++) {
      const pl = platforms[i];
      ctx.save();
      const hover = Math.sin(time * 2.2 + i * 2) * 1.5;
      const py = pl.y + hover;

      const glowCol = arena.accent || '#f5b942';
      const underGlow = ctx.createRadialGradient(pl.x + pl.w / 2, py + 18, 10, pl.x + pl.w / 2, py + 18, pl.w * 0.55);
      underGlow.addColorStop(0, glowCol + '38');
      underGlow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = underGlow;
      ctx.fillRect(pl.x - 10, py + 4, pl.w + 20, 44);

      const slabGrad = ctx.createLinearGradient(pl.x, py, pl.x, py + 20);
      slabGrad.addColorStop(0, arena.floorColor);
      slabGrad.addColorStop(1, '#08090d');
      ctx.fillStyle = slabGrad;
      ctx.beginPath();
      ctx.roundRect(pl.x, py, pl.w, 20, 5);
      ctx.fill();
      if (this.textures.gritPattern) {
        ctx.save();
        ctx.clip();
        ctx.fillStyle = this.textures.gritPattern;
        ctx.fillRect(pl.x, py, pl.w, 20);
        ctx.restore();
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = arena.floorEdge;
      ctx.fillRect(pl.x + 2, py, pl.w - 4, 4);
      ctx.restore();
    }
  }

  drawBarrels(barrels, time) {
    if (!barrels) return;
    for (const b of barrels) {
      if (!b.active) continue;
      const pulse = 0.65 + Math.sin(time * 6) * 0.25;
      this.drawBarrel(b.x, b.y, pulse);
    }
  }

  drawBarrel(x, groundY, pulse) {
    const ctx = this.ctx;
    ctx.save();
    const glow = ctx.createRadialGradient(x, groundY - 24, 4, x, groundY - 24, 44);
    glow.addColorStop(0, `rgba(65, 255, 120, ${0.4 * pulse})`);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, groundY - 24, 44, 0, Math.PI * 2);
    ctx.fill();

    const bGrad = ctx.createLinearGradient(x - 19, groundY - 48, x + 19, groundY);
    bGrad.addColorStop(0, '#181e17');
    bGrad.addColorStop(0.35, '#465440');
    bGrad.addColorStop(0.75, '#2b3328');
    bGrad.addColorStop(1, '#101410');
    ctx.fillStyle = bGrad;
    ctx.beginPath();
    ctx.roundRect(x - 19, groundY - 48, 38, 48, 5);
    ctx.fill();
    ctx.strokeStyle = '#0a0d0a';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#5f686e';
    ctx.fillRect(x - 19, groundY - 39, 38, 4);
    ctx.fillRect(x - 19, groundY - 14, 38, 4);

    ctx.fillStyle = `rgba(92, 255, 114, ${0.85 * pulse})`;
    ctx.fillRect(x - 11, groundY - 31, 22, 5);
    ctx.fillRect(x - 11, groundY - 22, 22, 4);
    ctx.restore();
  }

  drawHazardWarning(hw, time) {
    const ctx = this.ctx;
    ctx.save();
    const isFire = hw.kind === 'dragon';
    const flash = 0.55 + Math.sin(time * 22) * 0.35;
    const beamGrad = ctx.createLinearGradient(hw.x, 0, hw.x, this.groundY);
    beamGrad.addColorStop(0, 'rgba(0,0,0,0)');
    beamGrad.addColorStop(0.6, isFire ? `rgba(255, 70, 20, ${0.18 * flash})` : `rgba(72, 201, 255, ${0.18 * flash})`);
    beamGrad.addColorStop(1, isFire ? `rgba(255, 95, 25, ${0.42 * flash})` : `rgba(72, 201, 255, ${0.42 * flash})`);
    ctx.fillStyle = beamGrad;
    ctx.fillRect(hw.x - 85, 0, 170, this.groundY);

    ctx.strokeStyle = isFire ? '#ff5500' : '#48c9ff';
    ctx.setLineDash([12, 8]);
    ctx.lineWidth = 2.5;
    ctx.strokeRect(hw.x - 85, 16, 170, this.groundY - 16);
    ctx.setLineDash([]);

    ctx.font = '900 28px Impact, "Arial Narrow", sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#120806';
    const label = isFire ? '🔥 DANGER!' : '❄️ DANGER!';
    ctx.strokeText(label, hw.x, 152);
    ctx.fillStyle = '#fff';
    ctx.fillText(label, hw.x, 152);
    ctx.restore();
  }

  drawPickup(pk, time) {
    const ctx = this.ctx;
    const bob = Math.sin(time * 5) * 6;
    const map = {
      wine: { icon: '🍷', color: '#ff5c8a', label: '+HP' },
      chai: { icon: '⚡', color: '#ffe17d', label: '2X DMG' },
      wildfire_bomb: { icon: '💣', color: '#5cff72', label: 'BOOM!' },
      kursi: { icon: '🪑', color: '#f5b942', label: 'KURSI' },
    };
    const info = map[pk.kind] || map.chai;
    ctx.save();
    ctx.translate(pk.x, pk.y + bob);

    const glow = ctx.createRadialGradient(0, 0, 4, 0, 0, 38);
    glow.addColorStop(0, info.color + '88');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, 38, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.rotate(time * 2.4);
    ctx.strokeStyle = info.color;
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.arc(0, 0, 26, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = 'rgba(12, 14, 22, 0.88)';
    ctx.beginPath();
    ctx.arc(0, 0, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = info.color;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.font = '21px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(info.icon, 0, 1);

    ctx.font = '900 13px Impact, "Arial Narrow", sans-serif';
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#0a0b10';
    ctx.strokeText(info.label, 0, -32);
    ctx.fillStyle = '#fff';
    ctx.fillText(info.label, 0, -32);
    ctx.restore();
  }

  // Realistic directional metallic spark & shockwave burst (replaces flat comic star)
  drawImpactStar(st) {
    const ctx = this.ctx;
    const ratio = st.life / st.maxLife;
    ctx.save();
    ctx.translate(st.x, st.y);
    ctx.globalAlpha = ratio;
    ctx.globalCompositeOperation = 'lighter';

    // Core heat flash
    const g = ctx.createRadialGradient(0, 0, 1, 0, 0, st.size * 1.45);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.35, st.color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, st.size * 1.45, 0, Math.PI * 2);
    ctx.fill();

    // Expanding shock ring
    const ringR = st.size * (1.7 - ratio * 1.1);
    ctx.strokeStyle = st.color;
    ctx.lineWidth = 2.5 * ratio;
    ctx.beginPath();
    ctx.arc(0, 0, ringR, 0, Math.PI * 2);
    ctx.stroke();

    // Crisp velocity spark rays
    ctx.strokeStyle = '#fff6d6';
    ctx.lineWidth = 2;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + st.size * 0.1;
      const r1 = st.size * 0.25;
      const r2 = st.size * (0.9 + (1 - ratio) * 0.9);
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r1, Math.sin(a) * r1);
      ctx.lineTo(Math.cos(a) * r2, Math.sin(a) * r2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Sleek dark-fantasy semi-transparent nameplate callout
  drawSpeechBubble(sb) {
    const ctx = this.ctx;
    const f = sb.fighter;
    const x = Math.max(130, Math.min(1150, f.x));
    const y = f.y - 182 * f.def.scale;
    ctx.save();
    ctx.font = '700 11px "Segoe UI", system-ui, sans-serif';
    const w = Math.max(100, ctx.measureText(sb.text).width + 20);

    ctx.fillStyle = 'rgba(12, 14, 22, 0.68)';
    ctx.strokeStyle = 'rgba(245, 185, 66, 0.6)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y - 26, w, 25, 6);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f4ede0';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(sb.text, x, y - 13);
    ctx.restore();
  }

  drawAmbient(arena, time) {
    const ctx = this.ctx;
    const isRise = arena.particleType === 'embers' || arena.particleType === 'fire';
    const drawStep = this.lowPower ? 2 : 1;
    for (let pi = 0; pi < this.ambientParticles.length; pi++) {
      const p = this.ambientParticles[pi];
      p.y += (isRise ? -p.vy : p.vy) * 0.016;
      p.x += (p.vx + Math.sin(time * 2 + p.phase) * 18) * 0.016;
      if (arena.particleType === 'blizzard') p.x -= 4.5 * p.depth;

      if (p.y > this.height) p.y = -10;
      if (p.y < -10) p.y = this.height;
      if (p.x > this.width + 20) p.x = -20;
      if (p.x < -20) p.x = this.width + 20;

      // On a slow phone only half of the particles are actually painted.
      if (drawStep > 1 && pi % drawStep !== 0) continue;
      ctx.globalAlpha = p.alpha;
      if (isRise) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = p.depth > 0.85 ? '#ffd480' : '#ff6b1a';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
      } else if (arena.particleType === 'blizzard') {
        ctx.strokeStyle = '#d6f4ff';
        ctx.lineWidth = p.size * 0.6;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x + 12 * p.depth, p.y - 3);
        ctx.stroke();
      } else {
        ctx.fillStyle = '#e6f5ff';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  drawFighter(f, time, rimColor) {
    const ctx = this.ctx;

    // Ground Contact Shadow
    const heightFromGround = Math.max(0, this.groundY - f.y);
    const shadowScale = Math.max(0.35, 1 - heightFromGround / 450);
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.58)';
    ctx.beginPath();
    ctx.ellipse(f.x, this.groundY + 5, 42 * f.def.scale * shadowScale, 10 * shadowScale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.ellipse(f.x, this.groundY + 6, 56 * f.def.scale * shadowScale, 14 * shadowScale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    if (f.buffType && !f.isDead) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const buffCol = f.buffType === 'chai' ? 'rgba(255, 225, 125, 0.32)' : 'rgba(245, 185, 66, 0.35)';
      const bg = ctx.createRadialGradient(f.x, f.y - 68 * f.def.scale, 10, f.x, f.y - 68 * f.def.scale, 82 * f.def.scale);
      bg.addColorStop(0, buffCol);
      bg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.arc(f.x, f.y - 68 * f.def.scale, 82 * f.def.scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      if (f.buffType === 'kursi') {
        ctx.save();
        ctx.font = '26px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('👑', f.x, f.y - 168 * f.def.scale + Math.sin(time * 6) * 3);
        ctx.restore();
      }
    }

    if ((f.fury >= 100 || f.superTimer > 0) && !f.isDead) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const isSuper = f.superTimer > 0;
      const pulse = 0.78 + Math.sin(time * (isSuper ? 18 : 12)) * 0.22;
      const auraR = (isSuper ? 105 : 84) * f.def.scale;
      const auraGrad = ctx.createRadialGradient(f.x, f.y - 72 * f.def.scale, 12, f.x, f.y - 72 * f.def.scale, auraR);
      auraGrad.addColorStop(0, f.def.colors.aura + (isSuper ? '78' : '48'));
      auraGrad.addColorStop(0.6, f.def.colors.aura + (isSuper ? '38' : '22'));
      auraGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = auraGrad;
      ctx.beginPath();
      ctx.arc(f.x, f.y - 72 * f.def.scale, auraR, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = f.def.colors.aura;
      ctx.lineWidth = isSuper ? 3 : 2;
      ctx.globalAlpha = (isSuper ? 0.85 : 0.5) * pulse;
      ctx.beginPath();
      ctx.ellipse(f.x, f.y - 70 * f.def.scale, (isSuper ? 56 : 46) * f.def.scale, (isSuper ? 88 : 76) * f.def.scale, 0, 0, Math.PI * 2);
      ctx.stroke();

      if (isSuper) {
        // Rising flame/energy streaks during Super Power ON
        for (let k = -2; k <= 2; k++) {
          const lx = f.x + k * 18 * f.def.scale + Math.sin(time * 14 + k) * 6;
          const lh = 48 + Math.sin(time * 20 + k * 2) * 18;
          ctx.strokeStyle = '#fff5cc';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(lx, f.y - 6);
          ctx.lineTo(lx, f.y - 6 - lh * f.def.scale);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    const pose = {
      state: f.state,
      attackType: f.attackType,
      attackProgress: f.attackDuration > 0 ? 1 - f.attackTimer / f.attackDuration : 0,
      walkCycle: f.walkCycle,
      hitFlash: f.hitFlash,
      blocking: f.blocking,
      parryGlow: f.parryTimer > 0,
      vx: f.vx,
      vy: f.vy,
    };

    this.drawFighterBody(ctx, f.def, f.x, f.y, f.facing, pose, time, false, rimColor);

    // Hovering Dragon for Aagwali Rani
    if (f.def.id === 'dany' && !f.isDead) {
      const dx = f.x - f.facing * 48;
      const dy = f.y - 134 + Math.sin(time * 5) * 7;
      const wingY = -22 - Math.sin(time * 13) * 10;
      ctx.save();
      ctx.translate(dx, dy);
      ctx.scale(f.facing, 1);

      const dg = ctx.createRadialGradient(0, 0, 2, 0, 0, 26);
      dg.addColorStop(0, 'rgba(255, 110, 30, 0.32)');
      dg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = dg;
      ctx.beginPath();
      ctx.arc(0, 0, 26, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#1f181a';
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-10, 4);
      ctx.quadraticCurveTo(-22, 10 + Math.sin(time * 9) * 4, -30, 2);
      ctx.stroke();

      ctx.fillStyle = '#5c1419';
      ctx.beginPath();
      ctx.moveTo(0, -3);
      ctx.lineTo(-14, wingY - 4);
      ctx.lineTo(-6, 3);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#221c20';
      ctx.beginPath();
      ctx.ellipse(0, 1, 13, 8, -0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(8, -2);
      ctx.quadraticCurveTo(15, -12, 18, -11);
      ctx.lineTo(22, -7);
      ctx.lineTo(13, 2);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#d4a359';
      ctx.beginPath();
      ctx.moveTo(14, -12);
      ctx.lineTo(10, -18);
      ctx.lineTo(17, -13);
      ctx.fill();
      ctx.fillStyle = '#ff9224';
      ctx.fillRect(16, -10, 3, 2);

      ctx.fillStyle = '#991b24';
      ctx.beginPath();
      ctx.moveTo(-2, -1);
      ctx.lineTo(-20, wingY);
      ctx.lineTo(-9, 5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Runic Energy Block Shield
    if (f.blocking && !f.isDead) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const sx = f.x + f.facing * 22;
      const sy = f.y - 74 * f.def.scale;
      const rad = 58 * f.def.scale;
      ctx.strokeStyle = f.parryTimer > 0 ? '#ffe17d' : '#7be3ff';
      ctx.fillStyle = f.parryTimer > 0 ? 'rgba(255, 225, 125, 0.28)' : 'rgba(123, 227, 255, 0.14)';
      ctx.lineWidth = f.parryTimer > 0 ? 4 : 2.5;
      ctx.beginPath();
      ctx.arc(sx, sy, rad, -Math.PI * 0.44, Math.PI * 0.44, f.facing < 0);
      ctx.stroke();
      ctx.fill();
      ctx.restore();
    }
  }

  renderFighterPreview(previewCanvas, def, facing, time) {
    const ctx = previewCanvas.getContext('2d');
    const w = previewCanvas.width;
    const h = previewCanvas.height;
    ctx.clearRect(0, 0, w, h);

    const bg = ctx.createRadialGradient(w / 2, h * 0.48, 8, w / 2, h * 0.48, w * 0.56);
    bg.addColorStop(0, def.colors.aura + '38');
    bg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = 'rgba(0,0,0,0.48)';
    ctx.beginPath();
    ctx.ellipse(w / 2, h - 12, 34, 7, 0, 0, Math.PI * 2);
    ctx.fill();

    const pose = {
      state: 'idle',
      attackType: 'light',
      attackProgress: 0,
      walkCycle: 0,
      hitFlash: 0,
      blocking: false,
      parryGlow: false,
      vx: 0,
      vy: 0,
    };

    ctx.save();
    ctx.translate(w / 2, h - 14);
    const fitScale = 0.72 / Math.max(0.88, def.scale * 0.98);
    ctx.scale(fitScale, fitScale);
    this.drawFighterBody(ctx, def, 0, 0, facing, pose, time, false, 'rgba(255, 215, 140, 0.6)');
    ctx.restore();
  }

  // Helper: Draw tapered anatomical limb segment
  drawTaperedSegment(ctx, x1, y1, x2, y2, r1, r2, fillStyle, strokeStyle) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    ctx.fillStyle = fillStyle;
    ctx.beginPath();
    ctx.moveTo(x1 + nx * r1, y1 + ny * r1);
    ctx.lineTo(x2 + nx * r2, y2 + ny * r2);
    ctx.lineTo(x2 - nx * r2, y2 - ny * r2);
    ctx.lineTo(x1 - nx * r1, y1 - ny * r1);
    ctx.closePath();
    ctx.fill();
    if (strokeStyle) {
      ctx.strokeStyle = strokeStyle;
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }

  // 6 Distinct Bespoke Game of Thrones Warrior Silhouettes
  drawFighterBody(ctx, def, x, y, facing, pose, time, isGhost, rimColor) {
    const s = def.scale;
    const c = def.colors;
    const id = def.id;

    ctx.save();
    ctx.translate(x, y);
    ctx.scale(facing * s, s);

    if (pose.state === 'ko') {
      ctx.translate(0, -14);
      ctx.rotate(-Math.PI / 2);
    }

    const idleBob = pose.state === 'idle' ? Math.sin(time * 4.2) * 1.8 : 0;
    let tilt = id === 'arya' ? 0.08 : 0;
    if (pose.state === 'move') tilt += 0.1;
    if (pose.state === 'hurt') tilt = -0.22;
    if (pose.state === 'attack') tilt = Math.sin(pose.attackProgress * Math.PI) * 0.26;
    ctx.rotate(tilt);

    if (pose.hitFlash > 0 && !isGhost) {
      ctx.filter = 'brightness(2.2)';
    }

    const capeSway = Math.sin(time * 6.2) * 5 - Math.min(28, Math.abs(pose.vx) * 0.055);
    const stride = pose.state === 'move' ? Math.sin(pose.walkCycle) * 18 : 0;

    // ---------------- 1. DISTINCT BACK CLOAK / GOWN TRAIN ----------------
    if (id === 'jon') {
      // Heavy wide Night's Watch black fur cloak
      const cg = ctx.createLinearGradient(-12, -112, -40 + capeSway, -4);
      cg.addColorStop(0, '#1e2128');
      cg.addColorStop(1, '#07080a');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.moveTo(-14, -112 + idleBob);
      ctx.quadraticCurveTo(-50 + capeSway, -56, -42 + capeSway * 1.45, -3);
      ctx.lineTo(-10 + capeSway * 0.6, -7);
      ctx.lineTo(-2, -16);
      ctx.closePath();
      ctx.fill();
    } else if (id === 'dany') {
      // Flowing Targaryen silk royal train & capelet (crimson + midnight blue)
      const dg = ctx.createLinearGradient(-8, -104, -36 + capeSway, -2);
      dg.addColorStop(0, '#7d1620');
      dg.addColorStop(0.55, '#2b182e');
      dg.addColorStop(1, '#120b18');
      ctx.fillStyle = dg;
      ctx.beginPath();
      ctx.moveTo(-9, -104 + idleBob);
      ctx.quadraticCurveTo(-38 + capeSway, -46, -40 + capeSway * 1.5, -2);
      ctx.lineTo(-8, -4);
      ctx.closePath();
      ctx.fill();
    } else if (id === 'mountain') {
      // Towering white-gold Kingsguard battle cloak
      const mg = ctx.createLinearGradient(-16, -116, -44 + capeSway, -5);
      mg.addColorStop(0, '#e3dccb');
      mg.addColorStop(1, '#5e564a');
      ctx.fillStyle = mg;
      ctx.beginPath();
      ctx.moveTo(-18, -114 + idleBob);
      ctx.quadraticCurveTo(-50 + capeSway, -56, -38 + capeSway * 1.3, -5);
      ctx.lineTo(-8, -12);
      ctx.closePath();
      ctx.fill();
    } else if (id === 'tyrion') {
      // Short noble crimson half-cape
      ctx.fillStyle = '#5c0c14';
      ctx.beginPath();
      ctx.moveTo(-12, -104 + idleBob);
      ctx.quadraticCurveTo(-34 + capeSway, -66, -28 + capeSway * 1.2, -32);
      ctx.lineTo(-8, -38);
      ctx.closePath();
      ctx.fill();
    } else if (id === 'nightking') {
      // Tattered jagged frost-rimed dark cloak
      ctx.fillStyle = '#091826';
      ctx.beginPath();
      ctx.moveTo(-12, -110 + idleBob);
      ctx.quadraticCurveTo(-42 + capeSway, -55, -38 + capeSway * 1.5, -8);
      ctx.lineTo(-24 + capeSway, -18);
      ctx.lineTo(-16 + capeSway * 0.7, -5);
      ctx.lineTo(-4, -18);
      ctx.closePath();
      ctx.fill();
    }

    // ---------------- 2. DISTINCT LOWER BODY (GOWN vs TROUSERS vs PLATE) ----------------
    const drawAnatomicalLeg = (hipX, footX, isBack) => {
      const hipY = -58 + idleBob;
      const kneeX = (hipX + footX) * 0.52 + (id === 'arya' ? 7 : 4);
      const kneeY = -30;
      const ankleY = -8;
      const rMult = id === 'mountain' ? 1.32 : id === 'arya' ? 0.78 : id === 'nightking' ? 0.86 : 1.0;
      const thighCol =
        id === 'mountain' ? (isBack ? '#4f4b46' : '#807a73') :
        id === 'nightking' ? (isBack ? '#0d1d2b' : '#163147') :
        (isBack ? '#13151c' : '#222633');
      const shinCol =
        id === 'mountain' ? (isBack ? '#3d3a36' : '#69635d') :
        (isBack ? '#0f1117' : '#1b1f2b');

      this.drawTaperedSegment(ctx, hipX, hipY, kneeX, kneeY, 8.2 * rMult, 6 * rMult, thighCol, 'rgba(0,0,0,0.45)');
      this.drawTaperedSegment(ctx, kneeX, kneeY, footX, ankleY, 5.8 * rMult, 4.3 * rMult, shinCol, 'rgba(0,0,0,0.45)');

      if (id === 'mountain' || id === 'jon' || id === 'nightking') {
        ctx.fillStyle = isBack ? '#2c303a' : c.accent;
        ctx.beginPath();
        ctx.ellipse(kneeX + 1, kneeY, 5 * rMult, 4.2 * rMult, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = id === 'mountain' ? '#47433e' : isBack ? '#17110e' : '#2b1f19';
      ctx.beginPath();
      ctx.moveTo(footX - 5, ankleY - 3);
      ctx.lineTo(footX + 5, ankleY - 3);
      ctx.lineTo(footX + 14 * rMult, -2);
      ctx.lineTo(footX + 14 * rMult, 0);
      ctx.lineTo(footX - 6, 0);
      ctx.closePath();
      ctx.fill();
    };

    if (id === 'dany') {
      // Daenerys: Flowing split royal Targaryen skirt down to ankles + heels
      drawAnatomicalLeg(-5, -10 - stride * 0.7, true);
      drawAnatomicalLeg(6, 10 + stride * 0.7, false);
      const skirtGrad = ctx.createLinearGradient(-16, -62, 18, -4);
      skirtGrad.addColorStop(0, '#16384f');
      skirtGrad.addColorStop(0.6, '#102738');
      skirtGrad.addColorStop(1, '#091521');
      ctx.fillStyle = skirtGrad;
      ctx.beginPath();
      ctx.moveTo(-11, -64 + idleBob);
      ctx.lineTo(11, -64 + idleBob);
      ctx.quadraticCurveTo(22 + stride * 0.3, -30, 18 + stride * 0.5, -5);
      ctx.lineTo(2, -9);
      ctx.lineTo(-22 - stride * 0.4, -4);
      ctx.quadraticCurveTo(-20, -32, -11, -64 + idleBob);
      ctx.closePath();
      ctx.fill();
      // Gold dragon embroidery edge on dress
      ctx.strokeStyle = '#e8b34b';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    } else {
      const stanceW = id === 'arya' ? 16 : id === 'mountain' ? 16 : 12;
      drawAnatomicalLeg(-8, -stanceW - stride, true);
      drawAnatomicalLeg(7, stanceW + stride, false);
    }

    // ---------------- 3. DISTINCT TORSO BUILD & OUTFIT ----------------
    ctx.save();
    ctx.translate(0, idleBob);

    const shoulderW =
      id === 'mountain' ? 28 :
      id === 'dany' ? 15 :
      id === 'arya' ? 17 :
      id === 'tyrion' ? 21 :
      id === 'nightking' ? 20 : 22;
    const waistW =
      id === 'mountain' ? 20 :
      id === 'dany' ? 9.5 :
      id === 'arya' ? 11.5 :
      id === 'tyrion' ? 17 : 14;

    // Waist tunic / tassets (skipped for Dany who has full gown)
    if (id !== 'dany') {
      ctx.fillStyle = id === 'mountain' ? '#5e5850' : c.secondary;
      ctx.beginPath();
      ctx.moveTo(-waistW - 1, -62);
      ctx.lineTo(waistW + 1, -62);
      ctx.lineTo(waistW + 5, -39);
      ctx.lineTo(3, -44);
      ctx.lineTo(-waistW - 5, -37);
      ctx.closePath();
      ctx.fill();
    }

    // Sculpted Torso
    const torsoGrad = ctx.createLinearGradient(-shoulderW, -110, shoulderW, -56);
    torsoGrad.addColorStop(0, c.primary);
    torsoGrad.addColorStop(0.55, c.primary);
    torsoGrad.addColorStop(1, c.secondary);
    ctx.fillStyle = torsoGrad;
    ctx.beginPath();
    ctx.moveTo(-shoulderW, -108);
    ctx.lineTo(shoulderW, -108);
    ctx.lineTo(waistW, -58);
    ctx.lineTo(-waistW, -58);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    if (rimColor && !isGhost) {
      ctx.strokeStyle = rimColor;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(shoulderW - 1, -106);
      ctx.lineTo(waistW, -59);
      ctx.stroke();
    }

    // Bespoke GoT Outfit Chest Details
    if (id === 'jon') {
      // Stark leather brigandine studs + crossed chest straps + wide wolf fur mantle
      ctx.strokeStyle = '#4a3525';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-18, -106);
      ctx.lineTo(14, -62);
      ctx.moveTo(15, -106);
      ctx.lineTo(-14, -62);
      ctx.stroke();
      // Broad black-grey wolf fur pelt across shoulders
      ctx.fillStyle = '#292320';
      ctx.beginPath();
      ctx.ellipse(0, -109, 27, 10.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#695c54';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    } else if (id === 'dany') {
      // High Targaryen collar + diagonal gold three-headed dragon chain & crimson sash
      ctx.fillStyle = '#7d1620';
      ctx.beginPath();
      ctx.moveTo(-14, -106);
      ctx.lineTo(10, -60);
      ctx.lineTo(4, -58);
      ctx.lineTo(-15, -96);
      ctx.closePath();
      ctx.fill();
      // Gold dragon brooch + chain
      ctx.strokeStyle = '#f5c249';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-12, -98);
      ctx.quadraticCurveTo(0, -86, 12, -98);
      ctx.stroke();
      ctx.fillStyle = '#ffd15c';
      ctx.beginPath();
      ctx.arc(10, -96, 3.8, 0, Math.PI * 2);
      ctx.fill();
    } else if (id === 'tyrion') {
      // Crimson Lannister doublet buttons, gold trim & Hand of the King pin
      ctx.strokeStyle = '#f5be47';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(2, -108);
      ctx.lineTo(2, -62);
      ctx.stroke();
      // Gold Hand of the King brooch
      ctx.fillStyle = '#ffe073';
      ctx.beginPath();
      ctx.arc(-8, -94, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(-9.5, -90, 3, 7);
    } else if (id === 'arya') {
      // Asymmetric Stark leather shoulder mantle + buckled chest strap + Catspaw dagger at hip
      ctx.fillStyle = '#242726';
      ctx.beginPath();
      ctx.moveTo(-19, -110);
      ctx.lineTo(4, -108);
      ctx.lineTo(-8, -82);
      ctx.lineTo(-22, -88);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#5c4938';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-14, -104);
      ctx.lineTo(12, -64);
      ctx.stroke();
      // Catspaw dagger at hip
      ctx.fillStyle = '#c8d6e5';
      ctx.fillRect(-15, -60, 3, 14);
      ctx.fillStyle = '#d4a348';
      ctx.fillRect(-17, -62, 7, 3);
    } else if (id === 'mountain') {
      // Massive Kingsguard fluted gold-trimmed breastplate + chest sun crest
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.beginPath();
      ctx.moveTo(-22, -104);
      ctx.lineTo(22, -104);
      ctx.lineTo(14, -74);
      ctx.lineTo(-14, -74);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#e8b343';
      ctx.fillRect(-20, -96, 40, 4.5);
      ctx.beginPath();
      ctx.moveTo(0, -90);
      ctx.lineTo(9, -76);
      ctx.lineTo(0, -64);
      ctx.lineTo(-9, -76);
      ctx.closePath();
      ctx.fill();
    } else if (id === 'nightking') {
      // Angular obsidian-ice rib armor + glowing frost core
      ctx.strokeStyle = '#66d9ff';
      ctx.lineWidth = 2;
      for (let r = 0; r < 3; r++) {
        const ry = -98 + r * 11;
        ctx.beginPath();
        ctx.moveTo(-13 + r * 2, ry);
        ctx.lineTo(0, ry + 5);
        ctx.lineTo(13 - r * 2, ry);
        ctx.stroke();
      }
    }

    // Belt + Buckle
    ctx.fillStyle = '#181210';
    ctx.fillRect(-waistW - 1, -64, waistW * 2 + 2, 6.5);
    ctx.fillStyle = c.accent;
    ctx.fillRect(-waistW - 1, -62.5, waistW * 2 + 2, 2.5);
    ctx.fillStyle = '#fff0b3';
    ctx.fillRect(0, -65, 6.5, 7.5);

    // Back Arm
    const armThick = id === 'mountain' ? 7.5 : id === 'dany' || id === 'arya' ? 4.2 : 5.4;
    this.drawTaperedSegment(ctx, -shoulderW + 3, -103, -shoulderW - 6, -82, armThick, armThick * 0.82, c.secondary, 'rgba(0,0,0,0.4)');
    this.drawTaperedSegment(ctx, -shoulderW - 6, -82, -shoulderW + 2, -64, armThick * 0.82, armThick * 0.68, '#231f24', 'rgba(0,0,0,0.4)');

    // Neck
    ctx.fillStyle = c.skin;
    ctx.fillRect(id === 'mountain' ? -7 : -4.5, -118, id === 'mountain' ? 14 : 9, 12);

    // ---------------- 4. BESPOKE GoT HEAD, HAIR, SCARS & HELM ----------------
    ctx.save();
    ctx.translate(0, id === 'tyrion' ? -130 : -129);
    if (id === 'tyrion') ctx.scale(1.12, 1.12); // slightly larger noble head proportion

    // Back Hair Layers
    ctx.fillStyle = c.hair;
    if (id === 'dany') {
      // Long cascading silver-blonde Targaryen waves + braided tails
      ctx.beginPath();
      ctx.moveTo(-12, -14);
      ctx.quadraticCurveTo(-24, 2, -22, 34);
      ctx.lineTo(-4, 28);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(190,175,145,0.6)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-12, -4);
      ctx.quadraticCurveTo(-18, 12, -16, 26);
      ctx.stroke();
    } else if (id === 'jon') {
      // Tousled dark shoulder curls
      ctx.beginPath();
      ctx.ellipse(-6, -1, 14, 17, 0.22, 0, Math.PI * 2);
      ctx.fill();
    } else if (id === 'arya') {
      // Short layered wolf-cut hair
      ctx.beginPath();
      ctx.moveTo(-12, -14);
      ctx.lineTo(-18, 6);
      ctx.lineTo(-6, 8);
      ctx.closePath();
      ctx.fill();
    } else if (id === 'tyrion') {
      // Wavy golden curls behind ear
      ctx.beginPath();
      ctx.arc(-6, -2, 14, 0, Math.PI * 2);
      ctx.fill();
    }

    // Face / Cranium / Jawline (customized per character!)
    const skinGrad = ctx.createRadialGradient(4, -5, 2, 0, 0, 17);
    skinGrad.addColorStop(0, c.skin);
    skinGrad.addColorStop(1, id === 'nightking' ? '#367599' : '#9c6a4e');
    ctx.fillStyle = skinGrad;
    ctx.beginPath();
    if (id === 'dany' || id === 'arya') {
      // Refined softer feminine jawline
      ctx.moveTo(-9, -12);
      ctx.quadraticCurveTo(0, -17, 10, -10);
      ctx.lineTo(11, 0);
      ctx.lineTo(9, 8);
      ctx.lineTo(1, 12);
      ctx.lineTo(-8, 7);
      ctx.lineTo(-11, -2);
    } else if (id === 'nightking') {
      // Gaunt sunken skull-like cheekbones
      ctx.moveTo(-10, -14);
      ctx.quadraticCurveTo(0, -19, 11, -11);
      ctx.lineTo(12, -1);
      ctx.lineTo(9, 10);
      ctx.lineTo(2, 14);
      ctx.lineTo(-9, 9);
      ctx.lineTo(-12, -3);
    } else {
      ctx.moveTo(-10, -13);
      ctx.quadraticCurveTo(0, -18, 11, -11);
      ctx.lineTo(13, -1);
      ctx.lineTo(11, 8);
      ctx.lineTo(2, 13);
      ctx.lineTo(-9, 9);
      ctx.lineTo(-12, -2);
    }
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Top Hair / Greathelm / Ice Crown
    ctx.fillStyle = c.hair;
    if (id === 'mountain') {
      // Tall iconic Golden Kingsguard Greathelm + T-visor + Glowing Red Eyes + Huge Crimson Plume
      const hGrad = ctx.createLinearGradient(-15, -24, 15, 13);
      hGrad.addColorStop(0, '#8a6417');
      hGrad.addColorStop(0.5, '#f5cb62');
      hGrad.addColorStop(1, '#5c3f0a');
      ctx.fillStyle = hGrad;
      ctx.beginPath();
      ctx.moveTo(-14, -18);
      ctx.quadraticCurveTo(0, -28, 15, -16);
      ctx.lineTo(16, 13);
      ctx.lineTo(-13, 14);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#241604';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      // Visor T-slit + eerie glowing red eyes inside
      ctx.fillStyle = '#0d0707';
      ctx.fillRect(1, -6, 13, 4);
      ctx.fillRect(6, -6, 3.5, 13);
      ctx.fillStyle = '#ff3838';
      ctx.fillRect(6, -5, 4.5, 2.2);
      // Giant sweeping crimson horsehair crest
      ctx.fillStyle = '#b31920';
      ctx.beginPath();
      ctx.ellipse(-5, -28, 16, 6.5, -0.25, 0, Math.PI * 2);
      ctx.fill();
    } else if (id === 'nightking') {
      // 7-Spiked Jagged Ice Crown Horns
      for (let i = -3; i <= 3; i++) {
        const hornH = 30 - Math.abs(i) * 3.8;
        const hg = ctx.createLinearGradient(i * 4, -11, i * 4.8, -hornH);
        hg.addColorStop(0, '#2a7da6');
        hg.addColorStop(1, '#d4f8ff');
        ctx.fillStyle = hg;
        ctx.beginPath();
        ctx.moveTo(i * 4 - 2.6, -11);
        ctx.lineTo(i * 4.8, -hornH);
        ctx.lineTo(i * 4 + 2.6, -11);
        ctx.closePath();
        ctx.fill();
      }
    } else {
      ctx.beginPath();
      ctx.moveTo(-13, -3);
      ctx.quadraticCurveTo(-13, -19, 1, -18);
      ctx.quadraticCurveTo(13, -17, 12, -9);
      ctx.lineTo(2, -10);
      ctx.lineTo(-8, -3);
      ctx.closePath();
      ctx.fill();
      if (id === 'dany') {
        // Golden Dragon Circlet
        ctx.strokeStyle = '#f5c556';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-9, -12);
        ctx.lineTo(11, -10);
        ctx.stroke();
      }
    }

    // Signature Scars & Beards
    if (id === 'jon') {
      // Rugged Jon Snow beard + eye scar
      ctx.fillStyle = '#1b1614';
      ctx.beginPath();
      ctx.moveTo(-5, 3);
      ctx.lineTo(12, 3);
      ctx.lineTo(11, 9);
      ctx.lineTo(2, 13.5);
      ctx.lineTo(-8, 9);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#8c3b3b';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(6, -9);
      ctx.lineTo(8, 1);
      ctx.stroke();
    } else if (id === 'tyrion') {
      // Trimmed blond beard + Blackwater diagonal scar across nose/cheek
      ctx.fillStyle = '#a87d2d';
      ctx.beginPath();
      ctx.moveTo(-4, 4);
      ctx.lineTo(11, 4);
      ctx.lineTo(10, 9.5);
      ctx.lineTo(2, 13.5);
      ctx.lineTo(-7, 9);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#993d3d';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(3, -5);
      ctx.lineTo(11, 3);
      ctx.stroke();
    } else if (id === 'arya') {
      ctx.fillStyle = '#252928';
      ctx.beginPath();
      ctx.roundRect(-10, 5, 20, 8, 3);
      ctx.fill();
    }

    // Expressive Eyes (Mountain uses glowing red eyes inside visor above)
    if (id !== 'mountain') {
      ctx.fillStyle = 'rgba(0,0,0,0.26)';
      ctx.fillRect(2, -6.5, 9.5, 2.8);

      if (pose.state === 'ko') {
        ctx.strokeStyle = '#111';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(4, -5); ctx.lineTo(9, -1);
        ctx.moveTo(9, -5); ctx.lineTo(4, -1);
        ctx.stroke();
      } else {
        ctx.fillStyle = id === 'nightking' ? '#6bf7ff' : '#f2f5f7';
        ctx.fillRect(4.5, -4.5, 5.2, 2.3);
        if (id !== 'nightking') {
          ctx.fillStyle = id === 'dany' ? '#583882' : '#141212';
          ctx.fillRect(6.8, -4.5, 2.2, 2.3);
        }
        ctx.strokeStyle = '#14100e';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(3, -7);
        ctx.lineTo(11, pose.state === 'attack' ? -4.5 : -5.8);
        ctx.stroke();
      }
    }

    ctx.restore(); // end head

    // ---------------- 5. FRONT ARM, SHOULDER PAULDRON & WEAPON ----------------
    let armAngle = id === 'arya' ? -0.22 : 0.28;
    if (pose.state === 'attack') {
      const p = pose.attackProgress;
      armAngle = pose.attackType === 'heavy' ? -2.05 + p * 3.7 : -1.55 + p * 3.05;
    } else if (pose.blocking) {
      armAngle = -0.88;
    }

    ctx.save();
    ctx.translate(shoulderW * 0.52, -98);

    // Character-specific Pauldron (none for Dany's royal gown)
    if (id !== 'dany') {
      const pRad = id === 'mountain' ? 12 : id === 'nightking' ? 9 : 8;
      const pGrad = ctx.createRadialGradient(0, -2, 1, 0, -2, pRad);
      pGrad.addColorStop(0, c.accent);
      pGrad.addColorStop(1, c.secondary);
      ctx.fillStyle = pGrad;
      ctx.beginPath();
      ctx.arc(0, -1, pRad, Math.PI * 0.85, Math.PI * 2.15);
      ctx.fill();
      if (id === 'mountain' || id === 'nightking') {
        // Shoulder spikes!
        ctx.beginPath();
        ctx.moveTo(-4, -pRad + 2);
        ctx.lineTo(0, -pRad - 9);
        ctx.lineTo(4, -pRad + 2);
        ctx.fill();
      }
    }

    ctx.rotate(armAngle);

    const fArmThick = id === 'mountain' ? 7.5 : id === 'dany' || id === 'arya' ? 4.1 : 5.4;
    this.drawTaperedSegment(ctx, 0, 0, 15, 3, fArmThick, fArmThick * 0.84, c.primary, 'rgba(0,0,0,0.45)');
    this.drawTaperedSegment(ctx, 15, 3, 28, 7, fArmThick * 0.84, fArmThick * 0.7, id === 'dany' ? c.skin : c.secondary, 'rgba(0,0,0,0.45)');
    ctx.fillStyle = id === 'dany' ? c.skin : c.accent;
    ctx.beginPath();
    ctx.arc(28, 7, fArmThick * 0.78, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(28, 7);
    this.drawWeapon(ctx, def, pose, time);
    ctx.restore();

    ctx.restore(); // end torso idleBob

    // ---------------- 6. RAZOR WEAPON SLASH TRAIL ----------------
    if (pose.state === 'attack' && pose.attackProgress > 0.14 && pose.attackProgress < 0.88 && !isGhost) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const radius = pose.attackType === 'heavy' ? 96 : 74;
      const startA = -1.25;
      const endA = 0.88;

      ctx.strokeStyle = c.aura;
      ctx.lineWidth = pose.attackType === 'heavy' ? 18 : 11;
      ctx.lineCap = 'round';
      ctx.globalAlpha = 0.45;
      ctx.beginPath();
      ctx.arc(14, -88, radius, startA, endA);
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = pose.attackType === 'heavy' ? 4.5 : 3;
      ctx.globalAlpha = 0.9;
      ctx.beginPath();
      ctx.arc(14, -88, radius, startA + 0.18, endA - 0.04);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  drawWeapon(ctx, def, pose, time) {
    if (def.weapon === 'longclaw') {
      const bGrad = ctx.createLinearGradient(-3.5, 0, 3.5, 0);
      bGrad.addColorStop(0, '#7a90a3');
      bGrad.addColorStop(0.45, '#f2f7fb');
      bGrad.addColorStop(1, '#4c5c6b');
      ctx.fillStyle = bGrad;
      ctx.beginPath();
      ctx.moveTo(-3.2, 0);
      ctx.lineTo(-2.6, -68);
      ctx.lineTo(0, -78);
      ctx.lineTo(2.6, -68);
      ctx.lineTo(3.2, 0);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#e0aa42';
      ctx.fillRect(-10, -4, 20, 4.5);
      ctx.fillStyle = '#f5f8fa';
      ctx.beginPath();
      ctx.arc(0, 8.5, 4.8, 0, Math.PI * 2);
      ctx.fill();
    } else if (def.weapon === 'needle') {
      ctx.fillStyle = '#e6f4ff';
      ctx.beginPath();
      ctx.moveTo(-2, 0);
      ctx.lineTo(0, -78);
      ctx.lineTo(2, 0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#c49849';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, -2, 6.5, -0.4, Math.PI + 0.4);
      ctx.stroke();
    } else if (def.weapon === 'greatsword') {
      const gGrad = ctx.createLinearGradient(-6, 0, 6, 0);
      gGrad.addColorStop(0, '#6c7682');
      gGrad.addColorStop(0.45, '#f1f5f9');
      gGrad.addColorStop(1, '#414c5c');
      ctx.fillStyle = gGrad;
      ctx.beginPath();
      ctx.moveTo(-6, 0);
      ctx.lineTo(-5, -90);
      ctx.lineTo(0, -104);
      ctx.lineTo(5, -90);
      ctx.lineTo(6, 0);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#e6ac3c';
      ctx.fillRect(-15, -5.5, 30, 6);
    } else if (def.weapon === 'icespear') {
      ctx.save();
      ctx.fillStyle = '#255978';
      ctx.fillRect(-2.5, -80, 5, 96);
      const tipG = ctx.createLinearGradient(-7, -80, 7, -108);
      tipG.addColorStop(0, '#4bc6f7');
      tipG.addColorStop(1, '#e8fbff');
      ctx.fillStyle = tipG;
      ctx.beginPath();
      ctx.moveTo(-7, -78);
      ctx.lineTo(0, -108);
      ctx.lineTo(7, -78);
      ctx.lineTo(0, -68);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else if (def.weapon === 'wildfire') {
      ctx.save();
      const fg = ctx.createRadialGradient(4, -10, 2, 4, -10, 18);
      fg.addColorStop(0, '#d9ffe2');
      fg.addColorStop(0.55, '#35ff69');
      fg.addColorStop(1, 'rgba(30, 220, 80, 0)');
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.arc(4, -10, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#3dff6e';
      ctx.beginPath();
      ctx.arc(4, -10, 8.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#a88055';
      ctx.fillRect(1, -22, 6, 5);
      ctx.restore();
    } else if (def.weapon === 'dragonfire') {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const pulse = (pose.state === 'attack' ? 18 : 10) + Math.sin(time * 12) * 2;
      const g = ctx.createRadialGradient(4, -6, 2, 4, -6, pulse);
      g.addColorStop(0, '#fff9c4');
      g.addColorStop(0.45, '#ff7714');
      g.addColorStop(1, 'rgba(255,50,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(4, -6, pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  drawProjectile(p, time) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(p.x, p.y);

    if (p.kind === 'fireball') {
      ctx.globalCompositeOperation = 'lighter';
      const dir = p.vx >= 0 ? 1 : -1;
      const tailG = ctx.createLinearGradient(-dir * p.radius * 3, 0, 0, 0);
      tailG.addColorStop(0, 'rgba(255, 60, 0, 0)');
      tailG.addColorStop(1, 'rgba(255, 130, 20, 0.85)');
      ctx.fillStyle = tailG;
      ctx.beginPath();
      ctx.moveTo(0, -p.radius * 0.75);
      ctx.lineTo(-dir * p.radius * 3, 0);
      ctx.lineTo(0, p.radius * 0.75);
      ctx.closePath();
      ctx.fill();

      const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, p.radius * 1.5);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.3, '#ffe680');
      grad.addColorStop(0.65, '#ff6b00');
      grad.addColorStop(1, 'rgba(220, 38, 38, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, p.radius * 1.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (p.kind === 'wildfire') {
      const wg = ctx.createRadialGradient(0, 0, 2, 0, 0, p.radius * 1.8);
      wg.addColorStop(0, 'rgba(130, 255, 160, 0.75)');
      wg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = wg;
      ctx.beginPath();
      ctx.arc(0, 0, p.radius * 1.8, 0, Math.PI * 2);
      ctx.fill();

      ctx.rotate(time * 14);
      ctx.fillStyle = '#35ff69';
      ctx.beginPath();
      ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#e5ffeb';
      ctx.lineWidth = 2;
      ctx.stroke();
    } else if (p.kind === 'icespear') {
      const dir = p.vx >= 0 ? 1 : -1;
      ctx.scale(dir, 1);
      ctx.globalCompositeOperation = 'lighter';
      const sg = ctx.createLinearGradient(-34, 0, 42, 0);
      sg.addColorStop(0, 'rgba(72, 201, 255, 0)');
      sg.addColorStop(0.4, '#48c9ff');
      sg.addColorStop(1, '#ffffff');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.moveTo(-34, -4.5);
      ctx.lineTo(22, -4.5);
      ctx.lineTo(42, 0);
      ctx.lineTo(22, 4.5);
      ctx.lineTo(-34, 4.5);
      ctx.closePath();
      ctx.fill();
    } else if (p.kind === 'wolf') {
      const dir = p.vx >= 0 ? 1 : -1;
      ctx.scale(dir, 1);
      ctx.globalCompositeOperation = 'lighter';
      const wolfGlow = ctx.createRadialGradient(8, 0, 6, 0, 0, 56);
      wolfGlow.addColorStop(0, 'rgba(180, 235, 255, 0.42)');
      wolfGlow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = wolfGlow;
      ctx.beginPath();
      ctx.arc(0, 0, 56, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';

      // Sleek realistic leaping direwolf silhouette
      ctx.fillStyle = '#e3f0fa';
      ctx.beginPath();
      ctx.moveTo(-34, 0);
      ctx.quadraticCurveTo(-54, -14, -60, -2);
      ctx.quadraticCurveTo(-48, 8, -30, 8);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.ellipse(2, 0, 35, 14, -0.05, 0, Math.PI * 2);
      ctx.fill();

      // Front & back leaping paws
      ctx.lineWidth = 5;
      ctx.strokeStyle = '#d4e6f5';
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(22, 6); ctx.lineTo(42, 18);
      ctx.moveTo(-22, 6); ctx.lineTo(-42, 18);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(22, -8);
      ctx.lineTo(28, -26);
      ctx.lineTo(38, -9);
      ctx.lineTo(54, -1);
      ctx.lineTo(48, 5);
      ctx.lineTo(30, 9);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#ff2a2a';
      ctx.fillRect(36, -6, 5, 3);
    }

    ctx.restore();
  }

  drawGroundEffect(fx, time) {
    const ctx = this.ctx;
    ctx.save();
    if (fx.kind === 'firepillar') {
      ctx.globalCompositeOperation = 'lighter';
      const wobble = Math.sin(time * 28) * 12;
      const g = ctx.createLinearGradient(fx.x, this.groundY - 460, fx.x, this.groundY);
      g.addColorStop(0, 'rgba(255, 110, 0, 0)');
      g.addColorStop(0.4, 'rgba(255, 90, 10, 0.78)');
      g.addColorStop(0.85, 'rgba(255, 210, 90, 0.95)');
      g.addColorStop(1, '#ffffff');
      ctx.fillStyle = g;
      ctx.fillRect(fx.x - fx.radius + wobble * 0.25, this.groundY - 460, fx.radius * 2, 465);

      ctx.fillStyle = 'rgba(255, 250, 210, 0.65)';
      ctx.fillRect(fx.x - fx.radius * 0.42 - wobble * 0.2, this.groundY - 420, fx.radius * 0.84, 425);
    } else if (fx.kind === 'icespikes') {
      for (let i = -3; i <= 3; i++) {
        const sx = fx.x + i * 26;
        const h = (1 - Math.abs(i) * 0.13) * 155;
        const ig = ctx.createLinearGradient(sx - 12, this.groundY - h, sx + 12, this.groundY);
        ig.addColorStop(0, '#eefcff');
        ig.addColorStop(0.45, '#66d9ff');
        ig.addColorStop(1, '#1d678c');
        ctx.fillStyle = ig;
        ctx.beginPath();
        ctx.moveTo(sx - 13, this.groundY);
        ctx.lineTo(sx, this.groundY - h);
        ctx.lineTo(sx + 13, this.groundY);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.6)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    } else if (fx.kind === 'shockwave') {
      ctx.globalCompositeOperation = 'lighter';
      const alpha = Math.max(0, fx.life / fx.maxLife);
      ctx.strokeStyle = fx.color || '#ff8833';
      ctx.lineWidth = 6 * alpha + 2;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.ellipse(fx.x, this.groundY, fx.radius, 22, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(fx.x, this.groundY, fx.radius * 0.82, 15, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawParticle(pt) {
    const ctx = this.ctx;
    const ratio = Math.max(0, pt.life / pt.maxLife);
    ctx.save();
    ctx.globalAlpha = ratio;
    ctx.globalCompositeOperation = 'lighter';
    // Velocity-stretched spark streak for fast particles
    const speed = Math.hypot(pt.vx || 0, pt.vy || 0);
    if (speed > 90) {
      ctx.strokeStyle = pt.color;
      ctx.lineWidth = Math.max(1.2, pt.size * 0.7);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(pt.x, pt.y);
      ctx.lineTo(pt.x - pt.vx * 0.025, pt.y - pt.vy * 0.025);
      ctx.stroke();
    } else {
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size * (0.5 + ratio * 0.55), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  drawFloatText(fl) {
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha = Math.min(0.9, fl.life / (fl.maxLife * 0.45));
    ctx.font = `900 ${Math.round(fl.size * 0.7)}px Impact, "Arial Narrow", sans-serif`;
    ctx.textAlign = 'center';
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = 'rgba(10, 8, 8, 0.85)';
    ctx.strokeText(fl.text, fl.x, fl.y);
    ctx.fillStyle = fl.color;
    ctx.fillText(fl.text, fl.x, fl.y);
    ctx.restore();
  }
}

window.GoK.GameRenderer = GameRenderer;
