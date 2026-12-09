import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createReadStream, existsSync, mkdirSync, rmSync, chmodSync, openSync, readSync, closeSync, statSync } from 'node:fs';
import { WebSocketServer } from 'ws';
import { Client } from 'ssh2';

const ROOT = path.dirname(path.resolve(process.argv[1] || '.'));
const DIST = path.join(ROOT, 'dist');
const APP_PREFIX = '/app/fn-webssh';
const DEV = process.env.NODE_ENV !== 'production';
const PORT = Number(process.env.PORT || 3080);
const SOCKET_PATH = process.env.FNNAS_GATEWAY_SOCKET || (process.env.TRIM_APPDEST ? path.join(process.env.TRIM_APPDEST, 'app.sock') : '');
const memoryLogs = [];
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.map': 'application/json',
};

function appLog(level, event, details = {}) {
  const line = `${new Date().toISOString()} ${level.toUpperCase()} ${event} ${JSON.stringify(details)}`;
  memoryLogs.push(line);
  if (memoryLogs.length > 80) memoryLogs.shift();
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

function localSshTargets() {
  const targets = ['127.0.0.1'];
  for (const addresses of Object.values(os.networkInterfaces())) {
    for (const address of addresses || []) {
      if (address.family !== 'IPv4' || address.internal || address.address.startsWith('169.254.')) continue;
      if (!targets.includes(address.address)) targets.push(address.address);
      if (targets.length >= 5) return targets;
    }
  }
  return targets;
}

function probeSshTarget(host, timeoutMs = 900) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port: 22 });
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({ host, ...result });
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish({ reachable: true, error: null }));
    socket.once('timeout', () => finish({ reachable: false, error: 'timeout' }));
    socket.once('error', (error) => finish({ reachable: false, error: error.code || error.message }));
  });
}

function recentRuntimeLog() {
  if (!process.env.TRIM_PKGVAR) return { path: null, lines: [...memoryLogs] };
  const logPath = path.join(process.env.TRIM_PKGVAR, 'info.log');
  try {
    const size = statSync(logPath).size;
    const length = Math.min(size, 32 * 1024);
    const buffer = Buffer.alloc(length);
    const descriptor = openSync(logPath, 'r');
    try { readSync(descriptor, buffer, 0, length, Math.max(0, size - length)); }
    finally { closeSync(descriptor); }
    return { path: logPath, lines: [...buffer.toString('utf8').split(/\r?\n/).filter(Boolean), ...memoryLogs].slice(-80) };
  } catch {
    return { path: logPath, lines: [...memoryLogs] };
  }
}

const server = http.createServer((req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  if (pathname === '/health' || pathname === `${APP_PREFIX}/health`) {
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ ok: true, app: 'fn-webssh' }));
    return;
  }
  if (pathname === `${APP_PREFIX}/diagnostics` || (DEV && pathname === '/diagnostics')) {
    const user = trimUser(req);
    if (!DEV && !user.isAdmin) {
      res.writeHead(403, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ error: '管理员身份未通过飞牛网关验证。' }));
      return;
    }
    const targets = localSshTargets();
    Promise.all(targets.map((target) => probeSshTarget(target))).then((sshChecks) => {
      if (res.destroyed) return;
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify({
        app: 'fn-webssh',
        mode: DEV ? 'development' : 'production',
        nodeVersion: process.version,
        uptimeSeconds: Math.floor(process.uptime()),
        listen: SOCKET_PATH ? 'gateway-unix-socket' : `127.0.0.1:${PORT}`,
        gateway: {
          authMode: DEV ? 'local preview bypass' : 'fnOS unified gateway',
          userIdPresent: Boolean(user.uid),
          adminHeader: user.isAdmin,
          canStartSsh: DEV || Boolean(user.uid && user.isAdmin),
        },
        localIpv4: targets,
        sshChecks,
        websocketOriginPolicy: 'Origin and Host hostnames must match; the gateway may strip the external port from Host.',
        runtimeLog: recentRuntimeLog(),
      }));
    }).catch((error) => {
      if (res.destroyed) return;
      res.writeHead(500, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ error: '诊断信息读取失败。', detail: error.message }));
    });
    return;
  }

  let relative;
  if (DEV) {
    if (pathname === '/') {
      res.writeHead(302, { location: `${APP_PREFIX}/` }).end();
      return;
    }
    if (pathname === APP_PREFIX || pathname.startsWith(`${APP_PREFIX}/`)) {
      relative = pathname.slice(APP_PREFIX.length).replace(/^\/+/, '') || 'index.html';
    } else {
      relative = pathname.replace(/^\/+/, '');
    }
  } else {
    if (pathname !== APP_PREFIX && !pathname.startsWith(`${APP_PREFIX}/`)) {
      res.writeHead(404).end('Not found');
      return;
    }
    relative = pathname.slice(APP_PREFIX.length).replace(/^\/+/, '') || 'index.html';
  }

  let filePath = path.resolve(DIST, relative);
  if (!filePath.startsWith(`${DIST}${path.sep}`) && filePath !== path.join(DIST, 'index.html')) {
    res.writeHead(400).end('Bad path');
    return;
  }
  if (!existsSync(filePath) || !path.extname(filePath)) filePath = path.join(DIST, 'index.html');
  const ext = path.extname(filePath);
  res.writeHead(200, {
    'content-type': MIME[ext] || 'application/octet-stream',
    'cache-control': ext === '.html' ? 'no-store' : 'public, max-age=3600',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
  });
  createReadStream(filePath).pipe(res);
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 32 * 1024, perMessageDeflate: false });
const activeByUser = new Map();
const failedAuthByUser = new Map();

function rejectUpgrade(socket, status) {
  socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);
  socket.destroy();
}

function trimUser(req) {
  return {
    uid: String(req.headers['x-trim-userid'] || ''),
    username: String(req.headers['x-trim-username'] || ''),
    isAdmin: String(req.headers['x-trim-isadmin'] || '').toLowerCase() === 'true',
  };
}

server.on('upgrade', (req, socket, head) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  const validPath = DEV ? (pathname === '/ws' || pathname === `${APP_PREFIX}/ws`) : pathname === `${APP_PREFIX}/ws`;
  if (!validPath) {
    appLog('warn', 'websocket_upgrade_rejected', { reason: 'invalid_path', pathname });
    return rejectUpgrade(socket, '404 Not Found');
  }

  const origin = req.headers.origin;
  const host = req.headers.host;
  let originUrl;
  let requestHostUrl;
  try {
    originUrl = new URL(origin);
    requestHostUrl = new URL(`http://${host}`);
  } catch { /* rejected below */ }
  const originHostname = originUrl?.hostname || '';
  const requestHostname = requestHostUrl?.hostname || '';
  const fetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  const forwardedHost = String(req.headers['x-forwarded-host'] || req.headers['x-original-host'] || '').split(',')[0].trim().toLowerCase();
  const originMatchesForwardedHost = Boolean(forwardedHost && originHostname.toLowerCase() === forwardedHost.split(':')[0]);
  const sameBrowserOrigin = fetchSite === 'same-origin';
  const gatewayRewroteHost = requestHostname === 'localhost' || requestHostname === '127.0.0.1' || requestHostname === '::1';
  const originMatchesRequestHost = originHostname && requestHostname
    && originHostname.toLowerCase() === requestHostname.toLowerCase();
  const hostAccepted = Boolean(originHostname && requestHostname && (
    (sameBrowserOrigin && (originMatchesRequestHost || originMatchesForwardedHost || gatewayRewroteHost))
    || (!fetchSite && originMatchesRequestHost)
  ));
  if (!hostAccepted) {
    appLog('warn', 'websocket_upgrade_rejected', {
      reason: 'origin_hostname_mismatch',
      originHostname,
      originPort: originUrl?.port || '(default)',
      requestHostname,
      requestPort: requestHostUrl?.port || '(default)',
      forwardedHost: forwardedHost || '(missing)',
      fetchSite: fetchSite || '(missing)',
    });
    return rejectUpgrade(socket, '403 Forbidden');
  }
  appLog('info', 'websocket_origin_accepted', {
    hostname: originHostname,
    originPort: originUrl.port || '(default)',
    requestPort: requestHostUrl.port || '(default)',
    forwardedHost: forwardedHost || '(missing)',
    fetchSite: fetchSite || '(missing)',
    gatewayRewroteHost,
  });

  const user = trimUser(req);
  if (!DEV && (!user.uid || !user.isAdmin)) {
    appLog('warn', 'websocket_upgrade_rejected', { reason: 'gateway_admin_required', userIdPresent: Boolean(user.uid), isAdmin: user.isAdmin });
    return rejectUpgrade(socket, '403 Forbidden');
  }
  if (DEV && !user.uid) {
    user.uid = 'development';
    user.username = '开发预览';
    user.isAdmin = true;
  }

  wss.handleUpgrade(req, socket, head, (ws) => {
    ws.fnosUser = user;
    wss.emit('connection', ws, req);
  });
});

wss.on('connection', (ws) => {
  const user = ws.fnosUser;
  appLog('info', 'websocket_connected', { development: DEV, isAdmin: user.isAdmin });
  let client;
  let channel;
  let sshUsername = '';
  let released = false;
  const count = activeByUser.get(user.uid) || 0;
  if (count >= 3) {
    ws.send(JSON.stringify({ type: 'error', message: '当前用户的 SSH 会话已达上限。', close: true }));
    ws.close(1008, 'session limit');
    return;
  }
  activeByUser.set(user.uid, count + 1);

  const release = () => {
    if (released) return;
    released = true;
    activeByUser.set(user.uid, Math.max(0, (activeByUser.get(user.uid) || 1) - 1));
  };
  const send = (payload) => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(payload));
  };
  const closeSsh = () => {
    if (channel) channel.close();
    if (client) client.end();
    release();
  };

  const authTimer = setTimeout(() => {
    send({ type: 'error', message: '连接超时，请检查 NAS 的 SSH 服务。', close: true });
    closeSsh();
    ws.close(1008, 'authentication timeout');
  }, 30000);

  ws.on('message', (raw) => {
    let message;
    try { message = JSON.parse(raw.toString()); } catch { return; }
    if (!client && message.type === 'connect') {
      const username = String(message.username || '');
      const password = String(message.password || '');
      if (!/^[a-zA-Z_][a-zA-Z0-9_.-]{0,31}$/.test(username) || password.length < 1 || password.length > 1024) {
        send({ type: 'error', message: '用户名或密码格式不正确。', close: true });
        clearTimeout(authTimer);
        ws.close(1008, 'invalid credentials');
        return;
      }
      const attempts = (failedAuthByUser.get(user.uid) || []).filter((time) => Date.now() - time < 60_000);
      if (attempts.length >= 5) {
        send({ type: 'error', message: '尝试次数过多，请一分钟后重试。', close: true });
        clearTimeout(authTimer);
        ws.close(1008, 'rate limited');
        return;
      }

      sshUsername = username;
      let failed = false;
      const fail = (messageText, credentialFailure = false) => {
        if (failed) return;
        failed = true;
        appLog('error', 'ssh_failed', { username, message: messageText, credentialFailure });
        if (credentialFailure) failedAuthByUser.set(user.uid, [...attempts, Date.now()]);
        send({ type: 'error', message: messageText, close: true });
        clearTimeout(authTimer);
        closeSsh();
        ws.close(1008, 'ssh authentication failed');
      };

      const targets = localSshTargets();
      appLog('info', 'ssh_connect_requested', { username, targets });
      const tryTarget = (index) => {
        if (failed || ws.readyState !== ws.OPEN) return;
        if (index >= targets.length) {
          return fail('无法连接 NAS 的 SSH 服务。请确认飞牛 SSH 已启用，并检查本机 IPv4 地址。');
        }
        const target = targets[index];
        const connection = new Client();
        client = connection;
        let ready = false;

        connection.on('ready', () => {
          ready = true;
          connection.shell({
            term: 'xterm-256color',
            cols: Math.max(20, Math.min(240, Number(message.cols) || 80)),
            rows: Math.max(5, Math.min(100, Number(message.rows) || 24)),
          }, (err, stream) => {
            if (err) return fail('SSH 登录成功，但无法打开交互终端。');
            channel = stream;
            clearTimeout(authTimer);
            failedAuthByUser.delete(user.uid);
            appLog('info', 'ssh_connected', { username: sshUsername, target });
            send({ type: 'connected', username: sshUsername, host: target });
            stream.on('data', (data) => send({ type: 'output', data: data.toString('utf8') }));
            stream.stderr.on('data', (data) => send({ type: 'output', data: data.toString('utf8') }));
            stream.on('close', () => {
              send({ type: 'closed' });
              closeSsh();
              if (ws.readyState === ws.OPEN) ws.close(1000, 'ssh stream closed');
            });
          });
        });
        connection.on('error', (err) => {
          if (ready || failed) return;
          connection.end();
          appLog('warn', 'ssh_target_failed', { target, code: err?.code || null, level: err?.level || null, message: err?.message || 'unknown error' });
          if (err?.level === 'client-authentication') {
            return fail('SSH 登录失败。请检查用户名和密码。', true);
          }
          tryTarget(index + 1);
        });
        connection.connect({
          host: target,
          port: 22,
          username,
          password,
          readyTimeout: 4000,
          keepaliveInterval: 10000,
          keepaliveCountMax: 3,
        });
      };
      tryTarget(0);
      return;
    }

    if (!client || !channel) return;
    if (message.type === 'input' && typeof message.data === 'string' && message.data.length <= 8192) {
      channel.write(message.data);
    } else if (message.type === 'resize') {
      const cols = Math.max(20, Math.min(240, Number(message.cols) || 80));
      const rows = Math.max(5, Math.min(100, Number(message.rows) || 24));
      channel.setWindow(rows, cols, 0, 0);
    }
  });

  ws.on('close', () => {
    clearTimeout(authTimer);
    closeSsh();
  });
  ws.on('error', () => {
    clearTimeout(authTimer);
    closeSsh();
  });
});

if (SOCKET_PATH) {
  mkdirSync(path.dirname(SOCKET_PATH), { recursive: true });
  try { rmSync(SOCKET_PATH, { force: true }); } catch { /* no stale socket */ }
  server.listen(SOCKET_PATH, () => {
    try { chmodSync(SOCKET_PATH, 0o660); } catch { /* package permissions vary by fnOS version */ }
    appLog('info', 'service_listening', { endpoint: 'gateway-unix-socket' });
  });
} else {
  const host = DEV ? '127.0.0.1' : '127.0.0.1';
  server.listen(PORT, host, () => appLog('info', 'service_listening', { endpoint: `${host}:${PORT}` }));
}

function shutdown() {
  for (const ws of wss.clients) ws.close(1001, 'application stopping');
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
