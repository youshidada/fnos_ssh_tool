import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import './style.css';

const terminalNode = document.querySelector('#terminal');
const overlay = document.querySelector('#connect-overlay');
const form = document.querySelector('#connect-form');
const usernameInput = document.querySelector('#ssh-username');
const passwordInput = document.querySelector('#ssh-password');
const errorNode = document.querySelector('#form-error');
const button = document.querySelector('#connect-button');
const statusLabel = document.querySelector('#connection-label');
const pill = document.querySelector('#connection-pill');
const statusText = document.querySelector('#status-text');
const led = document.querySelector('#status-led');
const userLabel = document.querySelector('#user-label');
const sizeLabel = document.querySelector('#terminal-size');
const tabTitle = document.querySelector('#tab-title');
const hostValue = document.querySelector('#host-value');
const toastNode = document.querySelector('#toast');
const themeMenu = document.querySelector('#theme-menu');
const themeSelect = document.querySelector('#theme-select');
const diagnosticsPanel = document.querySelector('#diagnostics-panel');
const diagnosticsOutput = document.querySelector('#diagnostics-output');

const terminalThemes = {
  ocean: {
    background: '#0d121b', foreground: '#d7e0ed', cursor: '#9ac0ff', selectionBackground: 'rgba(112, 158, 231, .28)',
    black: '#151b26', brightBlack: '#5c687b', red: '#f07c83', brightRed: '#ff9b9e', green: '#7fd2a7', brightGreen: '#9ce6bd',
    yellow: '#e5c17b', brightYellow: '#f2d494', blue: '#78a9f7', brightBlue: '#a0c2ff', magenta: '#c59afa', brightMagenta: '#d6b7ff',
    cyan: '#7dcddd', brightCyan: '#a0e4ef', white: '#cbd5e4', brightWhite: '#eef3fb',
  },
  graphite: {
    background: '#17191d', foreground: '#d9dde3', cursor: '#c5ced9', selectionBackground: 'rgba(168, 181, 198, .25)',
    black: '#20242a', brightBlack: '#68717d', red: '#e88383', brightRed: '#f2a0a0', green: '#89c79b', brightGreen: '#a5dfb5',
    yellow: '#d4bd7b', brightYellow: '#e9d697', blue: '#8eaed6', brightBlue: '#aec9eb', magenta: '#bd9bc9', brightMagenta: '#d0b4da',
    cyan: '#82b9bd', brightCyan: '#a1d4d7', white: '#cbd0d8', brightWhite: '#f0f2f5',
  },
  sage: {
    background: '#182019', foreground: '#d7dfd0', cursor: '#bbd2a5', selectionBackground: 'rgba(172, 198, 146, .24)',
    black: '#202820', brightBlack: '#697561', red: '#d97d76', brightRed: '#ee9b8e', green: '#92bb84', brightGreen: '#b3d49d',
    yellow: '#c9b776', brightYellow: '#e1d195', blue: '#88a98b', brightBlue: '#a8c5a3', magenta: '#b895a7', brightMagenta: '#d2b3c1',
    cyan: '#85b4a2', brightCyan: '#a7d1bc', white: '#ccd4c7', brightWhite: '#edf1e8',
  },
  light: {
    background: '#fbfcfe', foreground: '#293548', cursor: '#386ec9', selectionBackground: 'rgba(79, 129, 205, .22)',
    black: '#263244', brightBlack: '#718096', red: '#c33e4b', brightRed: '#db5a65', green: '#31734f', brightGreen: '#438b61',
    yellow: '#89651a', brightYellow: '#a47b24', blue: '#315fa9', brightBlue: '#4779c7', magenta: '#80539a', brightMagenta: '#9a68b6',
    cyan: '#267989', brightCyan: '#3996a6', white: '#dce3ec', brightWhite: '#ffffff',
  },
  contrast: {
    background: '#050608', foreground: '#ffffff', cursor: '#ffe066', selectionBackground: 'rgba(255, 224, 102, .3)',
    black: '#08090b', brightBlack: '#858b96', red: '#ff7777', brightRed: '#ffa0a0', green: '#81f2ad', brightGreen: '#b0ffd0',
    yellow: '#ffe066', brightYellow: '#fff0a3', blue: '#77b7ff', brightBlue: '#a5d1ff', magenta: '#d6a1ff', brightMagenta: '#e3c1ff',
    cyan: '#7ce7ec', brightCyan: '#b0ffff', white: '#f3f5f8', brightWhite: '#ffffff',
  },
};

const terminal = new Terminal({
  cursorBlink: true,
  convertEol: true,
  scrollback: 5000,
  fontSize: 13,
  fontFamily: '"Cascadia Code", "SFMono-Regular", Consolas, monospace',
  theme: terminalThemes.ocean,
});
const fitAddon = new FitAddon();
terminal.loadAddon(fitAddon);
terminal.open(terminalNode);

let socket;
let toastTimer;
let connectedUser = '';
const diagnostics = {
  websocketUrl: null,
  websocketState: '未连接',
  lastError: null,
  closeCode: null,
  closeReason: null,
  lastEvent: null,
  backend: null,
  backendFetchError: null,
};

function showStatus(state, message) {
  const connected = state === 'connected';
  statusLabel.textContent = connected ? '已连接' : state === 'connecting' ? '正在连接' : '未连接';
  pill.classList.toggle('connected', connected);
  statusText.textContent = message;
  led.classList.toggle('connected', connected);
  userLabel.textContent = connected ? `SSH 用户 ${connectedUser}` : 'SSH 用户 —';
}

function toast(message) {
  toastNode.textContent = message;
  toastNode.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastNode.classList.remove('visible'), 2600);
}

function websocketUrl() {
  const url = new URL('ws', window.location.href.endsWith('/') ? window.location.href : `${window.location.href}/`);
  url.protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return url;
}

function diagnosticsUrl() {
  return new URL('diagnostics', window.location.href.endsWith('/') ? window.location.href : `${window.location.href}/`);
}

function renderDiagnostics() {
  const server = diagnostics.backend;
  const report = {
    time: new Date().toISOString(),
    page: { url: window.location.href, origin: window.location.origin, secureContext: window.isSecureContext },
    browserConnection: {
      websocketUrl: diagnostics.websocketUrl,
      state: diagnostics.websocketState,
      lastError: diagnostics.lastError,
      closeCode: diagnostics.closeCode,
      closeReason: diagnostics.closeReason,
      lastEvent: diagnostics.lastEvent,
    },
    backendRequest: diagnostics.backendFetchError ? { error: diagnostics.backendFetchError } : null,
    backend: server ? {
      mode: server.mode,
      nodeVersion: server.nodeVersion,
      uptimeSeconds: server.uptimeSeconds,
      listen: server.listen,
      gateway: server.gateway,
      localIpv4: server.localIpv4,
      sshPort22: server.sshChecks,
      logPath: server.runtimeLog?.path,
      recentLogs: server.runtimeLog?.lines,
    } : null,
  };
  diagnosticsOutput.textContent = JSON.stringify(report, null, 2);
}

async function refreshDiagnostics() {
  diagnostics.backendFetchError = null;
  try {
    const response = await fetch(diagnosticsUrl(), { cache: 'no-store', credentials: 'same-origin' });
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 300);
      throw new Error(`HTTP ${response.status}: ${detail || response.statusText}`);
    }
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      const detail = (await response.text()).slice(0, 200);
      throw new Error(`诊断接口返回 ${contentType || '未知内容类型'}：${detail}`);
    }
    diagnostics.backend = await response.json();
  } catch (error) {
    diagnostics.backend = null;
    diagnostics.backendFetchError = error?.message || '无法读取服务端诊断';
  }
  renderDiagnostics();
}

function showDiagnostics() {
  diagnosticsPanel.hidden = false;
  refreshDiagnostics();
}

function applyTheme(name, persist = true) {
  const theme = terminalThemes[name] ? name : 'ocean';
  document.documentElement.dataset.theme = theme;
  themeSelect.value = theme;
  terminal.options.theme = terminalThemes[theme];
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#edf1f6' : theme === 'sage' ? '#20271f' : '#0c1018');
  if (persist) {
    try { localStorage.setItem('fn-webssh-theme-v2', theme); } catch { /* theme still applies for this page */ }
  }
}

function disconnect(showOverlay = true) {
  if (socket && socket.readyState <= WebSocket.OPEN) socket.close(1000, 'user disconnected');
  socket = undefined;
  connectedUser = '';
  hostValue.textContent = 'NAS 本机 · SSH';
  showStatus('disconnected', '等待连接');
  if (showOverlay) overlay.classList.remove('hidden');
}

function connect(username, password) {
  let pendingCredentials = { username, password };
  errorNode.textContent = '';
  diagnostics.backend = null;
  diagnostics.backendFetchError = null;
  diagnostics.lastError = null;
  diagnostics.closeCode = null;
  diagnostics.closeReason = null;
  diagnostics.websocketUrl = websocketUrl().toString();
  diagnostics.websocketState = '正在握手';
  diagnostics.lastEvent = new Date().toISOString();
  renderDiagnostics();
  button.disabled = true;
  button.querySelector('span:first-child').textContent = '正在连接…';
  showStatus('connecting', '正在连接 NAS SSH');

  socket = new WebSocket(diagnostics.websocketUrl);
  socket.addEventListener('open', () => {
    diagnostics.websocketState = '已连接';
    diagnostics.lastEvent = `WebSocket 已连接 · ${new Date().toISOString()}`;
    renderDiagnostics();
    socket.send(JSON.stringify({ type: 'connect', ...pendingCredentials, cols: terminal.cols, rows: terminal.rows }));
    pendingCredentials = null;
    passwordInput.value = '';
  });
  socket.addEventListener('message', (event) => {
    let message;
    try { message = JSON.parse(event.data); } catch { return; }
    if (message.type === 'connected') {
      connectedUser = message.username;
      tabTitle.textContent = `${message.username}@fnOS`;
      hostValue.textContent = `${message.host || '127.0.0.1'}:22`;
      overlay.classList.add('hidden');
      terminal.clear();
      terminal.focus();
      fitAddon.fit();
      showStatus('connected', 'SSH 连接正常');
      sizeLabel.textContent = `${terminal.cols} × ${terminal.rows}`;
      return;
    }
    if (message.type === 'output') {
      terminal.write(message.data);
      return;
    }
    if (message.type === 'error') {
      const text = message.message || '连接失败';
      errorNode.textContent = text;
      diagnostics.lastError = text;
      diagnostics.lastEvent = `服务端错误 · ${new Date().toISOString()}`;
      showStatus('disconnected', text);
      showDiagnostics();
      if (message.close) disconnect(true);
      return;
    }
    if (message.type === 'closed') {
      terminal.write(`\r\n\x1b[90m[SSH 连接已关闭]\x1b[0m\r\n`);
      disconnect(true);
    }
  });
  socket.addEventListener('error', () => {
    pendingCredentials = null;
    passwordInput.value = '';
    const text = '浏览器无法建立 WebSocket。诊断区会显示页面地址、网关身份和服务端日志。';
    errorNode.textContent = text;
    diagnostics.websocketState = '握手失败';
    diagnostics.lastError = '浏览器 WebSocket error 事件未提供 HTTP 状态码。请查看服务端拒绝原因或网关状态。';
    diagnostics.lastEvent = `WebSocket error · ${new Date().toISOString()}`;
    showStatus('disconnected', '应用服务连接失败');
    showDiagnostics();
  });
  socket.addEventListener('close', (event) => {
    pendingCredentials = null;
    if (event.code === 1006) passwordInput.value = '';
    diagnostics.websocketState = '已关闭';
    diagnostics.closeCode = event.code;
    diagnostics.closeReason = event.reason || '(无关闭原因)';
    diagnostics.lastEvent = `WebSocket close · ${new Date().toISOString()}`;
    renderDiagnostics();
    button.disabled = false;
    button.querySelector('span:first-child').textContent = '连接终端';
    if (event.code === 1006) showDiagnostics();
    if (connectedUser) {
      connectedUser = '';
      showStatus('disconnected', '连接已断开');
      overlay.classList.remove('hidden');
    }
  });
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const username = usernameInput.value.trim();
  const password = passwordInput.value;
  if (!username || !password) {
    errorNode.textContent = '请输入 SSH 用户名和密码。';
    return;
  }
  connect(username, password);
});

terminal.onData((data) => {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'input', data }));
});

terminal.onResize(({ cols, rows }) => {
  sizeLabel.textContent = `${cols} × ${rows}`;
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'resize', cols, rows }));
});

window.addEventListener('resize', () => {
  requestAnimationFrame(() => {
    try { fitAddon.fit(); } catch { /* terminal may be temporarily hidden */ }
  });
});

document.querySelector('#font-larger').addEventListener('click', () => {
  terminal.options.fontSize = Math.min(22, terminal.options.fontSize + 1);
  fitAddon.fit();
});
document.querySelector('#font-smaller').addEventListener('click', () => {
  terminal.options.fontSize = Math.max(9, terminal.options.fontSize - 1);
  fitAddon.fit();
});
document.querySelector('#close-session').addEventListener('click', () => disconnect(true));
document.querySelector('#new-session').addEventListener('click', () => {
  disconnect(true);
  terminal.clear();
  usernameInput.focus();
});
document.querySelector('#settings-button').addEventListener('click', () => {
  themeMenu.classList.toggle('open');
  themeSelect.focus();
});
themeSelect.addEventListener('change', () => applyTheme(themeSelect.value));
document.addEventListener('pointerdown', (event) => {
  if (!event.target.closest('.settings-wrap')) themeMenu.classList.remove('open');
});
document.querySelector('#diagnostics-toggle').addEventListener('click', () => {
  if (!diagnosticsPanel.hidden) {
    diagnosticsPanel.hidden = true;
    return;
  }
  showDiagnostics();
});
document.querySelector('#refresh-diagnostics').addEventListener('click', refreshDiagnostics);
document.querySelector('#copy-diagnostics').addEventListener('click', async () => {
  const text = diagnosticsOutput.textContent;
  try {
    await navigator.clipboard.writeText(text);
    toast('诊断信息已复制');
  } catch {
    diagnosticsOutput.focus();
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(diagnosticsOutput);
    selection.removeAllRanges();
    selection.addRange(range);
    toast('已选中诊断信息，请复制');
  }
});

let savedTheme = 'light';
try { savedTheme = localStorage.getItem('fn-webssh-theme-v2') || 'light'; } catch { /* use default theme */ }
applyTheme(savedTheme, false);
showStatus('disconnected', '等待连接');
requestAnimationFrame(() => fitAddon.fit());
window.setTimeout(() => usernameInput.focus(), 150);
