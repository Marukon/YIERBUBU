// Render the settings button and dialog using the production HTML, CSS and controls.
import { createServer } from 'vite';
import fs from 'node:fs/promises';
import path from 'node:path';
import { findBrowserBinary, launchChrome } from './headless-chrome.mjs';

const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
let chrome, ws;
try {
  await server.listen();
  chrome = await launchChrome(findBrowserBinary());
  const targets = await (await fetch(`http://127.0.0.1:${chrome.port}/json/list`)).json();
  ws = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let id = 0;
  const pending = new Map();
  const events = new Map();
  ws.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(JSON.stringify(message.error)));
      else resolve(message.result);
    } else if (events.has(message.method)) {
      events.get(message.method)(); events.delete(message.method);
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    pending.set(++id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async expression => {
    const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 520, height: 1000, deviceScaleFactor: 1, mobile: false });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.__TAURI__ = {
      window: { getCurrentWindow: () => ({ listen: async () => () => {} }) },
      core: { invoke: async cmd => {
        if (cmd === 'ai_status') return { preferences: {
          codex: true, claude: false, reactions: true, team: true, actionsOnly: false,
          actions: { start: 'aiThink', typing: 'aiType', command: 'aiType', testing: 'aiType',
            attention: 'aiRaise', end: 'none', passed: 'aiCelebrate', failed: 'aiCrazy' }
        } };
        throw new Error('Preview');
      } }
    };` });
  const loaded = new Promise(resolve => events.set('Page.loadEventFired', resolve));
  await send('Page.navigate', { url: `http://127.0.0.1:${server.httpServer.address().port}/settings.html` });
  await loaded;
  await evaluate(`(async () => {
    await (await import('/src/aiSettings.ts')).loadAiSettings();
    const section = document.querySelector('#ai-settings-section');
    const wrapper = document.createElement('section');
    wrapper.append(document.querySelector('#interaction-title').cloneNode(true), section);
    const main = document.querySelector('main');
    main.replaceChildren(wrapper);
    await document.fonts.ready;
  })()`);
  const output = path.resolve('docs/previews');
  await fs.mkdir(output, { recursive: true });
  for (const open of [false, true]) {
    const bounds = await evaluate(`(() => {
      if (${open}) document.querySelector('#ai-settings-open').click();
      const r = document.querySelector(${open} ? '#ai-settings-dialog' : 'main').getBoundingClientRect();
      if (!${open}) return { x: 0, y: 0, width: 520, height: Math.ceil(r.height), scale: 1 };
      return { x: Math.floor(r.x - 8), y: Math.floor(r.y - 8), width: Math.ceil(r.width + 16), height: Math.ceil(r.height + 16), scale: 1 };
    })()`);
    const shot = await send('Page.captureScreenshot', { format: 'png', clip: bounds, captureBeyondViewport: true });
    await fs.writeFile(path.join(output, `ai-settings-${open ? 'dialog' : 'button'}.png`), Buffer.from(shot.data, 'base64'));
  }
  console.log('Rendered AI settings previews in docs/previews.');
} finally {
  ws?.close();
  await chrome?.close();
  await server.close();
}
