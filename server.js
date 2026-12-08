const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const PORT = 8765;
const ROOT = __dirname;
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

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
  // Prefer 192.168.x.x or 10.x.x.x over virtual adapters
  ips.sort((a, b) => {
    const score = (ip) =>
      ip.address.startsWith('192.168.') ? 0 : ip.address.startsWith('10.') ? 1 : 2;
    return score(a) - score(b);
  });
  return ips;
}

// ---------------- Lightweight RFC 6455 WebSocket Relay ----------------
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
    sendWsText(h, { type: 'status', p1Connected: p1 > 0, p2Connected: p2 > 0, p1Count: p1, p2Count: p2 });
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
        const msg = JSON.parse(out.toString('utf8'));
        onWsMessage(socket, msg);
      } catch (_) {}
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

  // Forward controller inputs to all host screens
  if (msg.type === 'input' || msg.type === 'action') {
    const info = controllers.get(socket);
    const slot = info ? info.slot : (msg.slot || 1);
    for (const h of hosts) {
      sendWsText(h, { ...msg, slot });
    }
    return;
  }

  // Forward HUD / haptics feedback from host to controllers
  if (msg.type === 'hud' || msg.type === 'haptic') {
    for (const [ctrlSocket, info] of controllers.entries()) {
      if (!msg.slot || msg.slot === info.slot) {
        sendWsText(ctrlSocket, msg);
      }
    }
  }
}

const server = http.createServer((req, res) => {
  const cleanUrl = (req.url || '/').split('?')[0];

  if (cleanUrl === '/api/host-info') {
    const ips = getLanIPs();
    const primaryIp = ips[0] ? ips[0].address : 'localhost';
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        port: PORT,
        primaryIp,
        ips,
        padUrl: `http://${primaryIp}:${PORT}/pad`,
      })
    );
    return;
  }

  let relPath = cleanUrl === '/' ? 'index.html' : cleanUrl.replace(/^\/+/, '');
  if (cleanUrl === '/pad' || cleanUrl === '/controller') {
    relPath = 'controller.html';
  }

  const filePath = path.join(ROOT, relPath);
  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  });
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

server.listen(PORT, '0.0.0.0', () => {
  const ips = getLanIPs();
  const primary = ips[0] ? ips[0].address : 'localhost';
  console.log(`Game of Kursi running at http://localhost:${PORT}`);
  console.log(`Phone Controller URL: http://${primary}:${PORT}/pad`);
});
