#!/usr/bin/env node
// Rebuild README animations from the same Canvas runtime used by the desktop pet.
// Requires Chromium/Chrome/Edge and ffmpeg with the libwebp_anim encoder.
import { build } from 'esbuild';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findBrowserBinary, launchChrome } from './headless-chrome.mjs';

const execFileAsync = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const names = [
  'hero-yier-typing', 'hero-character-switch', 'demo-entrance-exit',
  'demo-idle-fishing-phone', 'demo-idle-drinks', 'demo-eat-snacks',
  'demo-sleep-settings', 'demo-rest-mouse', 'demo-music', 'demo-team',
];
// Fishing and phone use their full runtime timelines, including both returns.
const durations = [6000, 9440, 5700, 12480, 7200, 7200, 5200, 6000, 4800, 8500];
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null;
if (process.argv.includes('--only') && !only) throw new Error('--only requires a card name');
if (only && !names.includes(only)) throw new Error('Unknown card: ' + only);
const work = await fs.mkdtemp(path.join(os.tmpdir(), 'yierbubu-readme-'));
let server, chrome, ws;
try {
  const bundle = await build({
    entryPoints: [path.join(root, 'scripts/readme-demo-scene.ts')],
    bundle: true, write: false, format: 'iife', globalName: 'ReadmeScene',
    target: 'esnext', logLevel: 'warning',
  });
  const javascript = bundle.outputFiles[0].contents;
  server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (req.method === 'GET' && url.pathname === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<!doctype html><meta charset="utf-8"><canvas id="scene"></canvas><script src="/scene.js"></script>');
      } else if (req.method === 'GET' && url.pathname === '/scene.js') {
        res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' });
        res.end(javascript);
      } else {
        const match = /^\/frame\/(\d{1,2})\/(\d{4})$/.exec(url.pathname);
        if (req.method !== 'POST' || !match || +match[1] >= names.length || +match[2] > 400) {
          res.writeHead(404); res.end(); return;
        }
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        await fs.writeFile(path.join(work, names[+match[1]] + '-' + match[2] + '.png'), Buffer.concat(chunks));
        res.writeHead(200); res.end('ok');
      }
    } catch (error) {
      res.writeHead(500); res.end(String(error));
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  chrome = await launchChrome(findBrowserBinary(), ['--force-device-scale-factor=1']);
  const targets = await (await fetch('http://127.0.0.1:' + chrome.port + '/json/list')).json();
  ws = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  let id = 0;
  const pending = new Map();
  const events = new Map();
  ws.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(JSON.stringify(message.error)));
      else resolve(message.result);
    } else if (events.has(message.method)) {
      events.get(message.method)(message.params);
      events.delete(message.method);
    }
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const messageId = ++id;
    pending.set(messageId, { resolve, reject });
    ws.send(JSON.stringify({ id: messageId, method, params }));
  });
  await send('Page.enable');
  const loaded = new Promise(resolve => events.set('Page.loadEventFired', resolve));
  await send('Page.navigate', { url: 'http://127.0.0.1:' + server.address().port + '/' });
  await loaded;
  async function evaluate(expression) {
    const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  }
  await evaluate('(async () => { await ReadmeScene.initialize(); window.renderer = ReadmeScene.createRenderer(document.querySelector("canvas")); })()');
  for (let index = 0; index < names.length; index++) {
    const name = names[index];
    if (only && name !== only) continue;
    // Sample fishing faster than its 90 ms keyframes to retain in-between poses.
    const fps = name === 'demo-idle-fishing-phone' ? 25 : 10;
    const count = Math.round(durations[index] / 1000 * fps);
    console.log('Rendering ' + name + ' (' + count + ' frames)');
    await evaluate(`(async () => {
      const canvas = document.querySelector('canvas');
      for (let frame = 0; frame < ${count}; frame++) {
        renderer.render(${index}, frame / ${count} * ${durations[index]}, ${durations[index]});
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        const response = await fetch('/frame/${index}/' + String(frame).padStart(4, '0'), { method: 'POST', body: blob });
        if (!response.ok) throw new Error('Frame upload failed');
      }
    })()`);
    await execFileAsync(process.env.FFMPEG_BIN || 'ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y', '-framerate', String(fps),
      '-i', path.join(work, name + '-%04d.png'), '-c:v', 'libwebp_anim',
      '-preset', 'drawing', '-quality', '82', '-loop', '0', path.join(work, name + '.webp'),
    ], { maxBuffer: 4 * 1024 * 1024 });
    const data = await fs.readFile(path.join(work, name + '.webp'));
    if (data.toString('ascii', 0, 4) !== 'RIFF' || !data.includes(Buffer.from('ANMF'))) {
      throw new Error('Encoder did not produce an animated WebP: ' + name);
    }
  }
  // Publish only after every requested animation has encoded successfully.
  const destination = path.join(root, 'docs/demos');
  await fs.mkdir(destination, { recursive: true });
  for (const name of names.filter(name => !only || name === only)) {
    await fs.copyFile(path.join(work, name + '.webp'), path.join(destination, name + '.webp'));
  }
  console.log('Published README animations.');
} finally {
  if (ws?.readyState === WebSocket.OPEN) ws.close();
  await chrome?.close();
  if (server) await new Promise(resolve => server.close(resolve));
  await fs.rm(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
