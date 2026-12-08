/* ============================================================================
 * Game of Kursi - Single Executable Application launcher
 *
 * The whole web bundle is embedded inside this .exe as SEA assets, and the
 * phone-controller WebSocket relay is served from this same process. Double
 * clicking the .exe starts a local server and opens the game in the default
 * browser. Nothing else needs to be installed on the machine.
 * ========================================================================== */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');

/* Asset table is injected here at build time:  "/index.html" -> "www/index.html" */
/*__ASSET_MANIFEST__*/

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

// --- SEA asset access (falls back to disk so the launcher stays testable) ---
let sea = null;
try {
  sea = require('node:sea');
} catch (_) {
  sea = null;
}

const FALLBACK_ROOT = path.join(__dirname, '..', 'www');

function toBuffer(raw) {
  if (!raw) return null;
  // Node >= 22 hands back an ArrayBuffer, older builds return a Buffer.
  if (raw instanceof ArrayBuffer) return Buffer.from(new Uint8Array(raw));
  if (ArrayBuffer.isView(raw)) return Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength);
  return Buffer.from(raw);
}

function readAsset(urlPath) {
  const key = ASSETS[urlPath];
  if (!key) return null;
  if (sea) {
    try {
      const buf = toBuffer(sea.getAsset(key));
      if (buf) return buf;
    } catch (_) {
      /* not running as a SEA - fall through to disk */
    }
  }
  try {
    return fs.readFileSync(path.join(FALLBACK_ROOT, urlPath.replace(/^\/+/, '')));
  } catch (_) {
    return null;
  }
}

// ---------------------------- LAN address -----------------------------------
function getLanIPs() {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        ips.push({ name, address: net.address });
      }
    }
  }
  ips.sort((a, b) => {
    const score = (ip) =>
      ip.address.startsWith('192.168.') ? 0 : ip.address.startsWith('10.') ? 1 : 2;
    return score(a) - score(b);
  });
  return ips;
}

// ------------------ Lightweight RFC 6455 WebSocket relay -------------------
const WS_MAGIC = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const hosts = new Set();
const controllers = new Map(); // socket -> { slot: 1 | 2 }

function sendWsText(socket, obj) {
  if (socket.destroyed || !socket.writable) return;
  const payload = Buffer.from(JSON.stringify(obj), 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.from([0x81, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    return;
  }
  socket.write(Buffer.concat([header, payload]));
}

function sendPong(socket, data) {
  if (socket.destroyed || !socket.writable) return;
  const len = data.length;
  const header = Buffer.from([0x8a, len]);
  socket.write(Buffer.concat([header, data]));
}

function broadcastControllerStatus() {
  let p1 = 0;
  let p2 = 0;
  for (const info of controllers.values()) {
    if (info.slot === 1) p1++;
    if (info.slot === 2) p2++;
  }
  for (const h of hosts) {
    sendWsText(h, {
      type: 'status',
      p1Connected: p1 > 0,
      p2Connected: p2 > 0,
      p1Count: p1,
      p2Count: p2,
    });
  }
}

function handleWsData(socket, chunk, state) {
  state.buf = Buffer.concat([state.buf, chunk]);
  while (state.buf.length >= 2) {
    const b0 = state.buf[0];
    const b1 = state.buf[1];
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    let payloadLen = b1 & 0x7f;
    let offset = 2;

    if (payloadLen === 126) {
      if (state.buf.length < 4) return;
      payloadLen = state.buf.readUInt16BE(2);
      offset = 4;
    } else if (payloadLen === 127) {
      if (state.buf.length < 10) return;
      payloadLen = Number(state.buf.readBigUInt64BE(2));
      offset = 10;
    }

    const maskBytes = masked ? 4 : 0;
    if (state.buf.length < offset + maskBytes + payloadLen) return;

    const mask = masked ? state.buf.subarray(offset, offset + 4) : null;
    offset += maskBytes;
    const raw = state.buf.subarray(offset, offset + payloadLen);
    state.buf = state.buf.subarray(offset + payloadLen);

    if (opcode === 0x8) {
      socket.end();
      return;
    }
    if (opcode === 0x9) {
      sendPong(socket, raw);
      continue;
    }
    if (opcode === 0x1 || opcode === 0x0) {
      const out = Buffer.alloc(raw.length);
      for (let i = 0; i < raw.length; i++) {
        out[i] = mask ? raw[i] ^ mask[i % 4] : raw[i];
      }
      try {
        onWsMessage(socket, JSON.parse(out.toString('utf8')));
      } catch (_) {
        /* ignore malformed frame */
      }
    }
  }
}

function onWsMessage(socket, msg) {
  if (msg.type === 'register') {
    if (msg.role === 'host') {
      hosts.add(socket);
      controllers.delete(socket);
      broadcastControllerStatus();
    } else if (msg.role === 'controller') {
      hosts.delete(socket);
      controllers.set(socket, { slot: msg.slot === 2 ? 2 : 1 });
      broadcastControllerStatus();
    }
    return;
  }

  if (msg.type === 'setSlot' && controllers.has(socket)) {
    controllers.get(socket).slot = msg.slot === 2 ? 2 : 1;
    broadcastControllerStatus();
    return;
  }

  if (msg.type === 'input' || msg.type === 'action') {
    const info = controllers.get(socket);
    const slot = info ? info.slot : msg.slot || 1;
    for (const h of hosts) sendWsText(h, { ...msg, slot });
    return;
  }

  if (msg.type === 'hud' || msg.type === 'haptic') {
    for (const [ctrlSocket, info] of controllers.entries()) {
      if (!msg.slot || msg.slot === info.slot) sendWsText(ctrlSocket, msg);
    }
  }
}

// ------------------------------ HTTP server ---------------------------------
let activePort = 8765;

const server = http.createServer((req, res) => {
  const cleanUrl = (req.url || '/').split('?')[0];

  if (cleanUrl === '/api/host-info') {
    const ips = getLanIPs();
    const primaryIp = ips[0] ? ips[0].address : 'localhost';
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        port: activePort,
        primaryIp,
        ips,
        padUrl: `http://${primaryIp}:${activePort}/pad`,
      })
    );
    return;
  }

  let urlPath = cleanUrl === '/' ? '/index.html' : cleanUrl;
  if (cleanUrl === '/pad' || cleanUrl === '/controller') urlPath = '/controller.html';

  const data = readAsset(urlPath);
  if (!data) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 Not Found');
    return;
  }

  const ext = path.extname(urlPath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  res.end(data);
});

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key) {
    socket.destroy();
    return;
  }
  const accept = crypto.createHash('sha1').update(key + WS_MAGIC).digest('base64');
  socket.write(
    [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`,
      '',
      '',
    ].join('\r\n')
  );

  const state = { buf: Buffer.alloc(0) };
  socket.on('data', (chunk) => handleWsData(socket, chunk, state));
  const cleanup = () => {
    const wasCtrl = controllers.delete(socket);
    hosts.delete(socket);
    if (wasCtrl) broadcastControllerStatus();
  };
  socket.on('close', cleanup);
  socket.on('error', cleanup);
});

// ------------------------------ Boot sequence -------------------------------
function openBrowser(url) {
  try {
    let cmd;
    let args;
    if (process.platform === 'win32') {
      cmd = 'cmd.exe';
      args = ['/c', 'start', '', url];
    } else if (process.platform === 'darwin') {
      cmd = 'open';
      args = [url];
    } else {
      cmd = 'xdg-open';
      args = [url];
    }
    spawn(cmd, args, { detached: true, stdio: 'ignore' }).unref();
  } catch (_) {
    /* browser launch is best-effort */
  }
}

function listen(port, attempt) {
  server.once('error', (err) => {
    if (err.code === 'EADDRINUSE' && attempt < 12) {
      listen(port + 1, attempt + 1);
    } else {
      console.error('Could not start the game server:', err.message);
      process.exit(1);
    }
  });
  server.listen(port, '0.0.0.0', () => {
    activePort = port;
    const ips = getLanIPs();
    const primary = ips[0] ? ips[0].address : 'localhost';
    const localUrl = `http://localhost:${port}/`;

    console.log('');
    console.log('  ============================================================');
    console.log('   GAME OF KURSI: SINGHASAN SHOWDOWN');
    console.log('  ============================================================');
    console.log(`   Game running at : ${localUrl}`);
    console.log(`   Phone controller : http://${primary}:${port}/pad`);
    console.log('  --------------------------------------------------------');
    console.log('   Keep this window OPEN while playing.');
    console.log('   Close this window (or press Ctrl+C) to quit the game.');
    console.log('  ============================================================');
    console.log('');

    openBrowser(localUrl);
  });
}

listen(8765, 0);

process.on('SIGINT', () => {
  console.log('\n  Game closed. Bye bhai!');
  process.exit(0);
});
process.on('SIGTERM', () => process.exit(0));
