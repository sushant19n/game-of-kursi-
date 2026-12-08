(function () {
  const { FIGHTERS, ARENAS, STORY_CHAPTERS, audio, GameRenderer, CombatEngine } = window.GoK;

  const canvas = document.getElementById('game-canvas');
  const renderer = new GameRenderer(canvas);

  // Screens & HUD elements
  const mainMenu = document.getElementById('main-menu');
  const selectScreen = document.getElementById('select-screen');
  const storyOverlay = document.getElementById('story-overlay');
  const resultOverlay = document.getElementById('result-overlay');
  const controlsOverlay = document.getElementById('controls-overlay');
  const phoneOverlay = document.getElementById('phone-overlay');
  const battleHud = document.getElementById('battle-hud');
  const touchControls = document.getElementById('mobile-touch-controls');
  const touchUltBtn = document.getElementById('t-btn-ult');
  const p1SuperBtn = document.getElementById('btn-p1-super');
  const p2SuperBtn = document.getElementById('btn-p2-super');
  const announcerBanner = document.getElementById('announcer-banner');
  const superCutin = document.getElementById('super-cutin');
  const muteBattleBtn = document.getElementById('battle-mute-btn');
  const pauseBattleBtn = document.getElementById('battle-pause-btn');

  // App State
  let gameMode = 'cpu'; // 'cpu' | '2p' | 'story'
  let selectedP1 = 'jon';
  let selectedP2 = 'dany';
  let selectedArena = 'redkeep';
  let selectedDiff = 'medium';
  let pickingSlot = 0; // for 2P toggle

  let storyIndex = 0;
  let dialogueIdx = 0;
  let storyPhase = 'pre'; // 'pre' | 'post' | 'choice'
  let storyPerk = null;

  let bannerTimeout = null;
  let cutinTimeout = null;
  let hostWs = null;
  let lastHudSend = 0;
  let touchMode = 'auto'; // 'auto' | 'on' | 'off'
  let touchLastDir = 1;
  let rotateHintDismissed = false;

  function isTouchEnabled() {
    if (touchMode === 'on') return true;
    if (touchMode === 'off') return false;
    return 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  }

  // The whole game lives in a fixed 1280x720 design space that is scaled to
  // fit whatever screen it lands on, so every phone shows the same layout and
  // nothing is ever cropped.
  function applyFit() {
    const shell = document.getElementById('game-shell');
    if (!shell) return;

    const vv = window.visualViewport;
    const vw = vv ? vv.width : window.innerWidth;
    const vh = vv ? vv.height : window.innerHeight;

    const fit = Math.max(0.12, Math.min(vw / 1280, vh / 720));
    shell.style.setProperty('--fit-scale', fit.toFixed(4));

    // The on-screen pad must stay finger sized, so it is enlarged in design
    // space to compensate for the downscale on a small screen.
    const padScale = Math.max(1, Math.min(0.92 / fit, 2.4));
    shell.style.setProperty('--touch-scale', padScale.toFixed(3));

    // Render at the device density, but never more pixels than the device can
    // afford - that is the difference between smooth and stuttering.
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let bw = Math.round(1280 * fit * dpr);
    let bh = Math.round(720 * fit * dpr);
    const maxPixels = isTouchEnabled() ? 1000000 : 2600000;
    if (bw * bh > maxPixels) {
      const k = Math.sqrt(maxPixels / (bw * bh));
      bw = Math.max(320, Math.round(bw * k));
      bh = Math.max(180, Math.round(bh * k));
    }
    renderer.setCanvasSize(bw, bh);
    // A small phone screen always uses the light renderer.
    renderer.lowPowerForced = isTouchEnabled() && fit < 0.85;
    renderer.lowPower = renderer.lowPowerForced;

    // Phones play best held sideways.
    const rotate = document.getElementById('rotate-hint');
    if (rotate) {
      rotate.classList.toggle('hidden', rotateHintDismissed || !(vh > vw && isTouchEnabled()));
    }
  }

  let fitTimer = null;
  function scheduleFit() {
    clearTimeout(fitTimer);
    fitTimer = setTimeout(applyFit, 120);
  }

  // The player can ignore the "rotate your phone" hint and play in portrait.
  const rotateSkipBtn = document.getElementById('rotate-hint-skip');
  if (rotateSkipBtn) {
    rotateSkipBtn.addEventListener('click', () => {
      rotateHintDismissed = true;
      const hint = document.getElementById('rotate-hint');
      if (hint) hint.classList.add('hidden');
    });
  }

  // ---------------- Install to home screen (PWA) ----------------
  // Lets anyone open the game from a phone home screen and play offline.
  let installPrompt = null;
  const installBtn = document.getElementById('btn-install');
  const installTip = document.getElementById('install-tip');

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installPrompt = e;
    if (installBtn) installBtn.classList.remove('hidden');
  });
  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    if (installBtn) installBtn.classList.add('hidden');
    if (installTip) installTip.classList.add('hidden');
  });
  if (installBtn) {
    installBtn.addEventListener('click', async () => {
      if (installPrompt) {
        installPrompt.prompt();
        try {
          await installPrompt.userChoice;
        } catch (_) {
          /* the browser closed the prompt */
        }
        installPrompt = null;
        installBtn.classList.add('hidden');
      } else if (installTip) {
        // iOS Safari has no install prompt, so show the manual steps.
        installTip.classList.remove('hidden');
      }
    });
  }

  // Offline + installable. Skipped inside the Capacitor app shell.
  if (!window.Capacitor && 'serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    });
  }

  function updateTouchVisibility(inBattle) {
    const touchOn = isTouchEnabled();
    touchControls.classList.toggle('hidden', !inBattle || !touchOn);
    // Keyboard hints are dead weight on a phone - keep the screen clean.
    document
      .getElementById('hud-controls-hint')
      .classList.toggle('hidden', !inBattle || touchOn);
    // Lets the CSS move MENU / SFX out of the touch pad's way.
    document
      .getElementById('game-shell')
      .classList.toggle('touch-active', inBattle && touchOn);
  }

  applyFit();
  window.addEventListener('resize', scheduleFit);
  window.addEventListener('orientationchange', () => setTimeout(applyFit, 220));
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', scheduleFit);
    window.visualViewport.addEventListener('scroll', scheduleFit);
  }

  // Engine
  const engine = new CombatEngine(
    renderer,
    updateHud,
    showBanner,
    showSuperCutin,
    handleMatchEnd,
    (slot, ms) => sendHostWs({ type: 'haptic', slot, ms })
  );

  // ---------------- Host WebSocket (Phone Controller) ----------------
  function sendHostWs(obj) {
    if (hostWs && hostWs.readyState === WebSocket.OPEN) {
      hostWs.send(JSON.stringify(obj));
    }
  }

  function connectHostWs() {
    if (!location.host || location.protocol === 'file:' || location.protocol === 'capacitor:') return;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    hostWs = new WebSocket(`${proto}//${location.host}`);
    hostWs.addEventListener('open', () => {
      sendHostWs({ type: 'register', role: 'host' });
    });
    hostWs.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'input') {
          engine.setRemoteInput(msg.slot, msg.key, msg.down);
        } else if (msg.type === 'action') {
          engine.triggerRemoteAction(msg.slot, msg.action, msg.dir);
        } else if (msg.type === 'status') {
          updatePhoneStatusUI(msg);
        }
      } catch (_) {}
    });
    hostWs.addEventListener('close', () => {
      setTimeout(connectHostWs, 1500);
    });
  }

  // Only talk to the phone controller when our own server is actually behind
  // this page. On GitHub Pages or inside the Capacitor app there is no relay,
  // so probing first avoids a pointless reconnect loop every 1.5 seconds.
  function probeHostServer() {
    if (!location.host || location.protocol === 'file:' || location.protocol === 'capacitor:') return;
    fetch('/api/host-info', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('no host server'))))
      .then(() => connectHostWs())
      .catch(() => {});
  }
  probeHostServer();

  function updatePhoneStatusUI(status) {
    const p1El = document.getElementById('slot-p1-status');
    const p2El = document.getElementById('slot-p2-status');
    const menuLine = document.getElementById('menu-phone-status');
    p1El.textContent = status.p1Connected ? 'P1 Phone: CONNECTED' : 'P1 Phone: Offline';
    p2El.textContent = status.p2Connected ? 'P2 Phone: CONNECTED' : 'P2 Phone: Offline';
    p1El.classList.toggle('online', !!status.p1Connected);
    p2El.classList.toggle('online', !!status.p2Connected);

    const active = [];
    if (status.p1Connected) active.push('P1 Phone Connected');
    if (status.p2Connected) active.push('P2 Phone Connected');
    menuLine.textContent = active.length ? `📱 ${active.join(' • ')}` : '';
  }

  // Idle menu canvas background animation & live character select previews
  let menuBgRaf = null;
  const p1PreviewCanvas = document.getElementById('p1-preview-canvas');
  const p2PreviewCanvas = document.getElementById('p2-preview-canvas');
  let menuFrame = 0;
  function renderMenuBackdrop() {
    if (engine.running) return;
    const t = performance.now() / 1000;
    const ctx = renderer.ctx;
    const activeArena = !selectScreen.classList.contains('hidden')
      ? ARENAS.find((a) => a.id === selectedArena) || ARENAS[0]
      : ARENAS[0];
    ctx.save();
    // The menu does not go through renderer.render(), so the device pixel
    // scale has to be applied here as well or the backdrop lands at 1:1.
    ctx.setTransform(renderer.pixelScale, 0, 0, renderer.pixelScale, 0, 0);
    renderer.drawArena(activeArena, t, 640 + Math.sin(t * 0.4) * 55);
    ctx.restore();

    // The two live fighter previews are the most expensive thing on this
    // screen, so they only refresh every third frame.
    menuFrame++;
    if (
      menuFrame % 3 === 0 &&
      !selectScreen.classList.contains('hidden') &&
      p1PreviewCanvas &&
      p2PreviewCanvas
    ) {
      const f1 = FIGHTERS.find((f) => f.id === selectedP1) || FIGHTERS[0];
      const f2 = FIGHTERS.find((f) => f.id === selectedP2) || FIGHTERS[1];
      renderer.renderFighterPreview(p1PreviewCanvas, f1, 1, t);
      renderer.renderFighterPreview(p2PreviewCanvas, f2, -1, t);
    }
    menuBgRaf = requestAnimationFrame(renderMenuBackdrop);
  }
  renderMenuBackdrop();

  // ---------------- HUD & Banners ----------------
  function updateHud(state) {
    const [f1, f2] = state.fighters;
    document.getElementById('p1-name').textContent = f1.def.shortName;
    document.getElementById('p2-name').textContent = f2.def.shortName;

    const p1Pct = Math.max(0, (f1.hp / f1.maxHp) * 100);
    const p2Pct = Math.max(0, (f2.hp / f2.maxHp) * 100);
    document.getElementById('p1-hp-fill').style.width = `${p1Pct}%`;
    document.getElementById('p1-hp-ghost').style.width = `${p1Pct}%`;
    document.getElementById('p2-hp-fill').style.width = `${p2Pct}%`;
    document.getElementById('p2-hp-ghost').style.width = `${p2Pct}%`;
    document.getElementById('p1-hp-text').textContent = `${f1.hp}`;
    document.getElementById('p2-hp-text').textContent = `${f2.hp}`;

    const p1Fury = Math.min(100, Math.round(f1.fury));
    const p2Fury = Math.min(100, Math.round(f2.fury));
    document.getElementById('p1-fury-fill').style.width = `${p1Fury}%`;
    document.getElementById('p2-fury-fill').style.width = `${p2Fury}%`;
    document.getElementById('p1-fury-label').textContent = p1Fury >= 100 ? 'SHAKTI READY! [SPACE]' : `SHAKTI ${p1Fury}%`;
    document.getElementById('p2-fury-label').textContent = p2Fury >= 100 ? 'SHAKTI READY!' : `SHAKTI ${p2Fury}%`;
    document.getElementById('p1-fury-fill').parentElement.classList.toggle('ready', p1Fury >= 100);
    document.getElementById('p2-fury-fill').parentElement.classList.toggle('ready', p2Fury >= 100);

    document.getElementById('round-label').textContent = `ROUND ${state.round}`;
    document.getElementById('match-timer').textContent = Math.ceil(state.timer);

    renderRoundDots('p1-rounds', state.roundsWon[0]);
    renderRoundDots('p2-rounds', state.roundsWon[1]);

    const c1 = document.getElementById('p1-combo');
    const c2 = document.getElementById('p2-combo');
    c1.classList.toggle('hidden', f1.comboCount < 2);
    if (f1.comboCount >= 2) c1.textContent = `${f1.comboCount} HIT COMBO!`;
    c2.classList.toggle('hidden', f2.comboCount < 2);
    if (f2.comboCount >= 2) c2.textContent = `${f2.comboCount} HIT COMBO!`;

    if (p1SuperBtn) {
      const active = f1.superTimer > 0;
      const onCd = !active && f1.superCd > 0;
      p1SuperBtn.classList.toggle('active', active);
      p1SuperBtn.classList.toggle('cooldown', onCd);
      p1SuperBtn.textContent = active
        ? `🔥 SUPER ON! ${f1.superTimer.toFixed(1)}s`
        : onCd
          ? `⏳ RECHARGING ${Math.ceil(f1.superCd)}s`
          : `⚡ SUPER POWER ON [E]`;
    }
    if (p2SuperBtn) {
      p2SuperBtn.classList.toggle('hidden', state.mode !== '2p');
      if (state.mode === '2p') {
        const active = f2.superTimer > 0;
        const onCd = !active && f2.superCd > 0;
        p2SuperBtn.classList.toggle('active', active);
        p2SuperBtn.classList.toggle('cooldown', onCd);
        p2SuperBtn.textContent = active
          ? `🔥 P2 SUPER ON! ${f2.superTimer.toFixed(1)}s`
          : onCd
            ? `⏳ P2 ${Math.ceil(f2.superCd)}s`
            : `⚡ P2 SUPER ON [O]`;
      }
    }

    if (touchUltBtn) {
      const ready = f1.superCd <= 0 || p1Fury >= 100;
      touchUltBtn.classList.toggle('ready', ready);
      touchUltBtn.textContent = f1.superTimer > 0
        ? `🔥 ${f1.superTimer.toFixed(1)}s`
        : f1.superCd <= 0
          ? '⚡ SUPER ON!'
          : `⏳ ${Math.ceil(f1.superCd)}s`;
    }

    const now = performance.now();
    if (now - lastHudSend > 90) {
      lastHudSend = now;
      sendHostWs({ type: 'hud', slot: 1, hpPct: p1Pct, fury: p1Fury });
      sendHostWs({ type: 'hud', slot: 2, hpPct: p2Pct, fury: p2Fury });
    }
  }

  function renderRoundDots(id, wins) {
    const el = document.getElementById(id);
    el.innerHTML = '';
    for (let i = 0; i < 2; i++) {
      const d = document.createElement('span');
      d.className = 'round-dot' + (i < wins ? ' won' : '');
      el.appendChild(d);
    }
  }

  function showBanner(sub, main, ms) {
    clearTimeout(bannerTimeout);
    document.getElementById('announcer-sub').textContent = sub;
    document.getElementById('announcer-main').textContent = main;
    announcerBanner.classList.remove('hidden');
    // retrigger pop animation
    announcerBanner.style.animation = 'none';
    announcerBanner.offsetHeight;
    announcerBanner.style.animation = '';
    bannerTimeout = setTimeout(() => announcerBanner.classList.add('hidden'), ms);
  }

  function showSuperCutin(title) {
    clearTimeout(cutinTimeout);
    document.getElementById('cutin-title').textContent = title;
    superCutin.classList.remove('hidden');
    cutinTimeout = setTimeout(() => superCutin.classList.add('hidden'), 480);
  }

  // ---------------- Menu & Navigation ----------------
  function hideAllOverlays() {
    [mainMenu, selectScreen, storyOverlay, resultOverlay, controlsOverlay, phoneOverlay].forEach((el) =>
      el.classList.add('hidden')
    );
  }

  function openMainMenu() {
    engine.stop();
    hideAllOverlays();
    battleHud.classList.add('hidden');
    updateTouchVisibility(false);
    muteBattleBtn.classList.add('hidden');
    pauseBattleBtn.classList.add('hidden');
    mainMenu.classList.remove('hidden');
    cancelAnimationFrame(menuBgRaf);
    renderMenuBackdrop();
  }

  document.getElementById('btn-story').addEventListener('click', () => {
    audio.uiClick();
    gameMode = 'story';
    storyIndex = 0;
    storyPerk = null;
    startStoryChapter();
  });

  document.getElementById('btn-vs-cpu').addEventListener('click', () => {
    audio.uiClick();
    gameMode = 'cpu';
    openSelectScreen();
  });

  document.getElementById('btn-vs-p2').addEventListener('click', () => {
    audio.uiClick();
    gameMode = '2p';
    openSelectScreen();
  });

  document.getElementById('btn-controls').addEventListener('click', () => {
    audio.uiClick();
    controlsOverlay.classList.remove('hidden');
  });

  document.getElementById('btn-phone-connect').addEventListener('click', async () => {
    audio.uiClick();
    phoneOverlay.classList.remove('hidden');
    const urlText = document.getElementById('phone-url-text');
    const qrImg = document.getElementById('phone-qr-img');
    try {
      const res = await fetch('/api/host-info');
      const info = await res.json();
      urlText.textContent = info.padUrl;
      qrImg.style.display = 'block';
      qrImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(info.padUrl)}`;
      qrImg.onerror = () => { qrImg.style.display = 'none'; };
    } catch (_) {
      urlText.textContent = `${location.origin}/pad`;
      qrImg.style.display = 'none';
    }
  });

  document.getElementById('btn-phone-close').addEventListener('click', () => {
    audio.uiClick();
    phoneOverlay.classList.add('hidden');
  });

  document.getElementById('btn-copy-pad-url').addEventListener('click', () => {
    const txt = document.getElementById('phone-url-text').textContent;
    if (navigator.clipboard) navigator.clipboard.writeText(txt).catch(() => {});
    const btn = document.getElementById('btn-copy-pad-url');
    btn.textContent = 'Copied!';
    setTimeout(() => { btn.textContent = 'Copy'; }, 1200);
  });

  document.getElementById('btn-controls-close').addEventListener('click', () => {
    audio.uiClick();
    controlsOverlay.classList.add('hidden');
  });

  function syncSoundButtons() {
    const label = audio.enabled ? 'Sound: ON' : 'Sound: OFF';
    document.getElementById('btn-sound-toggle').textContent = label;
    muteBattleBtn.textContent = audio.enabled ? 'SFX: ON' : 'SFX: OFF';
  }

  document.getElementById('btn-sound-toggle').addEventListener('click', () => {
    audio.toggle();
    syncSoundButtons();
  });

  document.getElementById('btn-touch-toggle').addEventListener('click', () => {
    audio.uiClick();
    touchMode = touchMode === 'auto' ? 'on' : touchMode === 'on' ? 'off' : 'auto';
    document.getElementById('btn-touch-toggle').textContent = `Touch Pad: ${touchMode.toUpperCase()}`;
  });

  // Bind Built-In On-Screen Touch Controls
  document.querySelectorAll('[data-thold]').forEach((btn) => {
    const key = btn.dataset.thold;
    const ptrs = new Set();
    const setDown = (down) => {
      btn.classList.toggle('pressed', down);
      if (down && key === 'left') touchLastDir = -1;
      if (down && key === 'right') touchLastDir = 1;
      if (down && navigator.vibrate) navigator.vibrate(10);
      engine.setRemoteInput(1, key, down);
    };
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      btn.setPointerCapture(e.pointerId);
      ptrs.add(e.pointerId);
      setDown(true);
    });
    const rel = (e) => {
      ptrs.delete(e.pointerId);
      if (ptrs.size === 0) setDown(false);
    };
    btn.addEventListener('pointerup', rel);
    btn.addEventListener('pointercancel', rel);
  });

  document.querySelectorAll('[data-ttap]').forEach((btn) => {
    const action = btn.dataset.ttap;
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      btn.classList.add('pressed');
      if (navigator.vibrate) navigator.vibrate(18);
      engine.triggerRemoteAction(1, action);
    });
    const end = () => btn.classList.remove('pressed');
    btn.addEventListener('pointerup', end);
    btn.addEventListener('pointercancel', end);
  });

  const tDashBtn = document.getElementById('t-btn-dash');
  tDashBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    tDashBtn.classList.add('pressed');
    if (navigator.vibrate) navigator.vibrate(18);
    engine.triggerRemoteAction(1, 'dash', touchLastDir);
  });
  tDashBtn.addEventListener('pointerup', () => tDashBtn.classList.remove('pressed'));
  tDashBtn.addEventListener('pointercancel', () => tDashBtn.classList.remove('pressed'));

  if (p1SuperBtn) {
    p1SuperBtn.addEventListener('click', (e) => {
      e.preventDefault();
      p1SuperBtn.blur();
      engine.triggerSuperPower(1);
    });
  }
  if (p2SuperBtn) {
    p2SuperBtn.addEventListener('click', (e) => {
      e.preventDefault();
      p2SuperBtn.blur();
      engine.triggerSuperPower(2);
    });
  }

  muteBattleBtn.addEventListener('click', () => {
    audio.toggle();
    syncSoundButtons();
  });

  pauseBattleBtn.addEventListener('click', () => {
    audio.uiClick();
    openMainMenu();
  });

  // ---------------- Select Screen ----------------
  function openSelectScreen() {
    hideAllOverlays();
    selectScreen.classList.remove('hidden');
    pickingSlot = 0;

    document.getElementById('select-title').textContent =
      gameMode === '2p' ? '2-PLAYER FIGHTER SELECT' : 'CHOOSE YOUR WARRIOR';
    document.getElementById('p2-preview-badge').textContent =
      gameMode === '2p' ? 'PLAYER 2' : 'CPU OPPONENT';
    document.getElementById('difficulty-picker').style.visibility =
      gameMode === '2p' ? 'hidden' : 'visible';

    renderRosterGrid();
    renderArenaPills();
    updatePreviewCards();
  }

  document.getElementById('btn-select-back').addEventListener('click', () => {
    audio.uiClick();
    openMainMenu();
  });

  document.querySelectorAll('.diff-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      audio.uiClick();
      selectedDiff = btn.dataset.diff;
      document.querySelectorAll('.diff-btn').forEach((b) => b.classList.toggle('active', b === btn));
    });
  });

  function renderRosterGrid() {
    const grid = document.getElementById('roster-grid');
    grid.innerHTML = '';
    FIGHTERS.forEach((f) => {
      const tile = document.createElement('div');
      tile.className = 'roster-tile';
      if (f.id === selectedP1) tile.classList.add('sel-p1');
      if (f.id === selectedP2) tile.classList.add('sel-p2');

      tile.innerHTML = `
        <div class="tile-tags">
          ${f.id === selectedP1 ? '<span class="tag-p1">P1</span>' : ''}
          ${f.id === selectedP2 ? `<span class="tag-p2">${gameMode === '2p' ? 'P2' : 'CPU'}</span>` : ''}
        </div>
        <div class="tile-icon">${f.icon}</div>
        <div class="tile-name">${f.shortName}</div>
        <div class="tile-sub">${f.title}</div>
      `;

      tile.addEventListener('click', () => {
        audio.uiClick();
        if (pickingSlot === 0) {
          selectedP1 = f.id;
          pickingSlot = 1;
        } else {
          selectedP2 = f.id;
          pickingSlot = 0;
        }
        renderRosterGrid();
        updatePreviewCards();
      });

      tile.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        audio.uiClick();
        selectedP2 = f.id;
        renderRosterGrid();
        updatePreviewCards();
      });

      grid.appendChild(tile);
    });
  }

  function renderArenaPills() {
    const wrap = document.getElementById('arena-pills');
    wrap.innerHTML = '';
    ARENAS.forEach((a) => {
      const pill = document.createElement('button');
      pill.className = 'arena-pill' + (a.id === selectedArena ? ' active' : '');
      pill.textContent = a.shortName;
      pill.addEventListener('click', () => {
        audio.uiClick();
        selectedArena = a.id;
        renderArenaPills();
      });
      wrap.appendChild(pill);
    });
  }

  function updatePreviewCards() {
    fillPreview('p1', FIGHTERS.find((f) => f.id === selectedP1));
    fillPreview('p2', FIGHTERS.find((f) => f.id === selectedP2));
  }

  function fillPreview(prefix, f) {
    document.getElementById(`${prefix}-sel-name`).textContent = f.name;
    document.getElementById(`${prefix}-sel-title`).textContent = f.title;
    document.getElementById(`${prefix}-sel-quote`).textContent = f.quote;
    document.getElementById(`${prefix}-sel-moves`).innerHTML = f.moveSummary;
    document.getElementById(`${prefix}-sel-stats`).innerHTML = `
      <div class="stat-row"><span>POWER</span><div class="stat-track"><div class="stat-val" style="width:${f.stats.power}%"></div></div></div>
      <div class="stat-row"><span>SPEED</span><div class="stat-track"><div class="stat-val" style="width:${f.stats.speed}%"></div></div></div>
      <div class="stat-row"><span>ARMOR</span><div class="stat-track"><div class="stat-val" style="width:${f.stats.defense}%"></div></div></div>
    `;
  }

  document.getElementById('btn-start-match').addEventListener('click', () => {
    audio.uiClick();
    launchBattle({
      p1Id: selectedP1,
      p2Id: selectedP2,
      arenaId: selectedArena,
      mode: gameMode,
      difficulty: selectedDiff,
      storyPerk: null,
    });
  });

  // ---------------- Battle Launch ----------------
  function launchBattle(cfg) {
    hideAllOverlays();
    cancelAnimationFrame(menuBgRaf);
    battleHud.classList.remove('hidden');
    updateTouchVisibility(true);
    muteBattleBtn.classList.remove('hidden');
    pauseBattleBtn.classList.remove('hidden');

    document.getElementById('p2-hint').innerHTML =
      cfg.mode === '2p'
        ? '<b>P2:</b> Arrows Move • Down Block • J/K/L Attack • <b>O Super Power</b> • Enter Ult'
        : `<b>CPU (${cfg.difficulty.toUpperCase()}):</b> Best of 3 Rounds`;

    engine.startMatch(cfg);
  }

  // ---------------- Story Mode ----------------
  function startStoryChapter() {
    const ch = STORY_CHAPTERS[storyIndex];
    dialogueIdx = 0;
    storyPhase = 'pre';
    hideAllOverlays();
    storyOverlay.classList.remove('hidden');
    document.getElementById('story-chapter-tag').textContent = ch.tag;
    document.getElementById('story-heading').textContent = ch.heading;
    document.getElementById('story-choices').classList.add('hidden');
    document.getElementById('story-actions').classList.remove('hidden');
    renderDialogueLine(ch.dialogue[0]);
  }

  function renderDialogueLine(line) {
    document.getElementById('story-avatar').textContent = line.icon;
    document.getElementById('story-speaker').textContent = line.speaker;
    document.getElementById('story-text').textContent = line.text;
  }

  document.getElementById('btn-story-next').addEventListener('click', () => {
    audio.uiClick();
    const ch = STORY_CHAPTERS[storyIndex];
    const lines = storyPhase === 'pre' ? ch.dialogue : ch.postWinDialogue || [];
    dialogueIdx += 1;

    if (dialogueIdx < lines.length) {
      renderDialogueLine(lines[dialogueIdx]);
    } else if (storyPhase === 'pre') {
      launchBattle({
        p1Id: ch.playerId,
        p2Id: ch.enemyId,
        arenaId: ch.arenaId,
        mode: 'story',
        difficulty: ch.difficulty,
        storyPerk,
      });
    } else {
      // Finished postWinDialogue
      proceedToNextChapter();
    }
  });

  document.getElementById('btn-story-skip').addEventListener('click', () => {
    audio.uiClick();
    const ch = STORY_CHAPTERS[storyIndex];
    if (storyPhase === 'pre') {
      launchBattle({
        p1Id: ch.playerId,
        p2Id: ch.enemyId,
        arenaId: ch.arenaId,
        mode: 'story',
        difficulty: ch.difficulty,
        storyPerk,
      });
    } else {
      proceedToNextChapter();
    }
  });

  function showStoryChoice(ch) {
    storyPhase = 'choice';
    hideAllOverlays();
    storyOverlay.classList.remove('hidden');
    document.getElementById('story-chapter-tag').textContent = ch.tag + ' • CHOICE';
    document.getElementById('story-heading').textContent = 'Ab Aage Kya Karna Hai?';
    document.getElementById('story-avatar').textContent = '👑';
    document.getElementById('story-speaker').textContent = 'KURSI DECISION';
    document.getElementById('story-text').textContent = ch.choice.prompt;

    const wrap = document.getElementById('story-choices');
    wrap.innerHTML = '';
    wrap.classList.remove('hidden');
    document.getElementById('story-actions').classList.add('hidden');

    ch.choice.options.forEach((opt) => {
      const btn = document.createElement('button');
      btn.className = 'choice-btn';
      btn.textContent = opt.label;
      btn.addEventListener('click', () => {
        audio.uiClick();
        storyPerk = opt.perk;
        proceedToNextChapter();
      });
      wrap.appendChild(btn);
    });
  }

  function proceedToNextChapter() {
    storyIndex += 1;
    if (storyIndex < STORY_CHAPTERS.length) {
      startStoryChapter();
    } else {
      openMainMenu();
    }
  }

  // ---------------- Match End & Results ----------------
  function handleMatchEnd({ winnerSlot, winnerDef, stats }) {
    battleHud.classList.add('hidden');
    muteBattleBtn.classList.add('hidden');
    pauseBattleBtn.classList.add('hidden');

    const resultTag = document.getElementById('result-tag');
    const resultWinner = document.getElementById('result-winner');
    const resultMeme = document.getElementById('result-meme');
    const resultStats = document.getElementById('result-stats');
    const nextBtn = document.getElementById('btn-result-next');
    const rematchBtn = document.getElementById('btn-result-rematch');

    resultStats.innerHTML = `
      <span>Max Combo: <b>${stats.maxCombo}</b></span>
      <span>Damage Dealt: <b>${stats.dmgDealt}</b></span>
    `;

    if (gameMode === 'story') {
      const ch = STORY_CHAPTERS[storyIndex];
      const playerWon = winnerSlot === 0;

      if (ch.isFinale) {
        resultTag.textContent = 'STORY CAMPAIGN COMPLETE!';
        resultWinner.textContent = playerWon ? 'JON SNOW CLAIMS THE KURSI!' : 'TYRION TAKES THE KURSI!';
        resultMeme.textContent = playerWon ? ch.endingWin : ch.endingLose;
        nextBtn.classList.add('hidden');
        rematchBtn.classList.remove('hidden');
        resultOverlay.classList.remove('hidden');
        return;
      }

      if (playerWon) {
        if (ch.choice) {
          showStoryChoice(ch);
          return;
        }
        if (ch.postWinDialogue && ch.postWinDialogue.length > 0) {
          storyPhase = 'post';
          dialogueIdx = 0;
          hideAllOverlays();
          storyOverlay.classList.remove('hidden');
          document.getElementById('story-chapter-tag').textContent = ch.tag + ' • VICTORY';
          document.getElementById('story-choices').classList.add('hidden');
          document.getElementById('story-actions').classList.remove('hidden');
          renderDialogueLine(ch.postWinDialogue[0]);
          return;
        }
      }

      resultTag.textContent = playerWon ? 'CHAPTER CLEARED!' : 'HAAR GAYE BHAI!';
      resultWinner.textContent = `${winnerDef.shortName} WINS!`;
      resultMeme.textContent = playerWon ? winnerDef.winLine : 'Koi baat nahi, ek aur try maar!';
      nextBtn.classList.toggle('hidden', !playerWon);
      rematchBtn.classList.remove('hidden');
      resultOverlay.classList.remove('hidden');
    } else {
      resultTag.textContent = 'MATCH OVER';
      resultWinner.textContent = `${winnerDef.shortName} WINS!`;
      resultMeme.textContent = winnerDef.winLine;
      nextBtn.classList.add('hidden');
      rematchBtn.classList.remove('hidden');
      resultOverlay.classList.remove('hidden');
    }
  }

  document.getElementById('btn-result-next').addEventListener('click', () => {
    audio.uiClick();
    proceedToNextChapter();
  });

  document.getElementById('btn-result-rematch').addEventListener('click', () => {
    audio.uiClick();
    if (gameMode === 'story') {
      const ch = STORY_CHAPTERS[storyIndex];
      launchBattle({
        p1Id: ch.playerId,
        p2Id: ch.enemyId,
        arenaId: ch.arenaId,
        mode: 'story',
        difficulty: ch.difficulty,
        storyPerk,
      });
    } else {
      launchBattle({
        p1Id: selectedP1,
        p2Id: selectedP2,
        arenaId: selectedArena,
        mode: gameMode,
        difficulty: selectedDiff,
        storyPerk: null,
      });
    }
  });

  document.getElementById('btn-result-menu').addEventListener('click', () => {
    audio.uiClick();
    openMainMenu();
  });
})();
