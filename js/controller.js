(function () {
  const connDot = document.getElementById('conn-dot');
  const connText = document.getElementById('conn-text');
  const miniHp = document.getElementById('mini-hp');
  const miniFury = document.getElementById('mini-fury');
  const ultBtn = document.getElementById('btn-ult');
  const btnP1 = document.getElementById('btn-p1');
  const btnP2 = document.getElementById('btn-p2');

  const urlSlot = new URLSearchParams(window.location.search).get('slot');
  let slot = urlSlot === '2' ? 2 : 1;
  let lastDir = 1;
  let ws = null;
  const heldState = { left: false, right: false, up: false, down: false };

  function vibrate(ms) {
    if (navigator.vibrate) navigator.vibrate(ms);
  }

  function updateSlotUI() {
    btnP1.classList.toggle('active-p1', slot === 1);
    btnP2.classList.toggle('active-p2', slot === 2);
  }
  updateSlotUI();

  function connect() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${proto}//${location.host}`);

    ws.addEventListener('open', () => {
      connDot.classList.add('ok');
      connText.textContent = `Connected (P${slot})`;
      send({ type: 'register', role: 'controller', slot });
    });

    ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'hud') {
          miniHp.style.width = `${Math.max(0, Math.min(100, msg.hpPct))}%`;
          miniFury.style.width = `${Math.max(0, Math.min(100, msg.fury))}%`;
          ultBtn.classList.toggle('ready', msg.fury >= 100);
          ultBtn.textContent = msg.fury >= 100 ? '🔥 SHAKTI READY! TAP!' : `SHAKTI ${Math.round(msg.fury)}%`;
        } else if (msg.type === 'haptic') {
          vibrate(msg.ms || 35);
        }
      } catch (_) {}
    });

    ws.addEventListener('close', () => {
      connDot.classList.remove('ok');
      connText.textContent = 'Reconnecting...';
      setTimeout(connect, 1200);
    });
  }

  function send(payload) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  btnP1.addEventListener('click', () => {
    slot = 1;
    updateSlotUI();
    send({ type: 'setSlot', slot: 1 });
    connText.textContent = 'Connected (P1)';
    vibrate(15);
  });

  btnP2.addEventListener('click', () => {
    slot = 2;
    updateSlotUI();
    send({ type: 'setSlot', slot: 2 });
    connText.textContent = 'Connected (P2)';
    vibrate(15);
  });

  document.getElementById('btn-fs').addEventListener('click', () => {
    const el = document.documentElement;
    if (!document.fullscreenElement && el.requestFullscreen) {
      el.requestFullscreen().catch(() => {});
      if (screen.orientation && screen.orientation.lock) {
        screen.orientation.lock('landscape').catch(() => {});
      }
    } else if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
  });

  // Hold Buttons (Left, Right, Jump, Block)
  document.querySelectorAll('[data-hold]').forEach((btn) => {
    const key = btn.dataset.hold;
    const activePointers = new Set();

    const setPressed = (down) => {
      if (heldState[key] === down) return;
      heldState[key] = down;
      btn.classList.toggle('pressed', down);
      if (down && key === 'left') lastDir = -1;
      if (down && key === 'right') lastDir = 1;
      if (down) vibrate(12);
      send({ type: 'input', key, down });
    };

    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      btn.setPointerCapture(e.pointerId);
      activePointers.add(e.pointerId);
      setPressed(true);
    });

    const release = (e) => {
      activePointers.delete(e.pointerId);
      if (activePointers.size === 0) setPressed(false);
    };
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
  });

  // Tap Buttons (Light, Heavy, Special, Ultimate)
  document.querySelectorAll('[data-tap]').forEach((btn) => {
    const action = btn.dataset.tap;
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      btn.classList.add('pressed');
      vibrate(action === 'heavy' || action === 'ult' ? 35 : 18);
      send({ type: 'action', action });
    });
    const end = () => btn.classList.remove('pressed');
    btn.addEventListener('pointerup', end);
    btn.addEventListener('pointercancel', end);
  });

  // Dedicated Dash Button
  const dashBtn = document.getElementById('btn-dash');
  dashBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    dashBtn.classList.add('pressed');
    vibrate(20);
    const dir = heldState.left ? -1 : heldState.right ? 1 : lastDir;
    send({ type: 'action', action: 'dash', dir });
  });
  dashBtn.addEventListener('pointerup', () => dashBtn.classList.remove('pressed'));
  dashBtn.addEventListener('pointercancel', () => dashBtn.classList.remove('pressed'));

  connect();
})();
