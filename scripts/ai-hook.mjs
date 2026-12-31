#!/usr/bin/env node
// A passive command hook: never write stdout, stderr, or a permission decision
// while observing a tool. --config only prints a snippet for manual review.
import { createHmac } from 'node:crypto';
import { createSocket } from 'node:dgram';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const events = {
  UserPromptSubmit: 'start',
  SubagentStart: 'join',
  SubagentStop: 'leave',
  PermissionRequest: 'attention',
  PreToolUse: 'activity',
  PostToolUse: 'resume',
  Stop: 'end',
  Interrupt: 'cancel',
  SessionEnd: 'cancel',
};
const config = process.argv[2] === '--config';
const report = process.argv[2] === '--report';
const codexJson = process.argv[2] === '--codex-json';
const claudeJson = process.argv[2] === '--claude-json';
const resultStream = codexJson || claudeJson;
const tool = codexJson ? 'codex' : claudeJson ? 'claude' : process.argv[config || report ? 3 : 2];
if (tool === 'claude') {
  events.PostToolUseFailure = 'resume';
  events.PermissionDenied = 'resume';
  events.StopFailure = 'failed';
}

function quote(path) {
  if (process.platform === 'win32') {
    if (/[%!"\r\n$`]/.test(path)) throw new Error('Choose a path without shell expansion characters.');
    return '"' + path + '"';
  }
  return "'" + path.replaceAll("'", "'\\''") + "'";
}

const editTools = ['apply_patch', 'Edit', 'MultiEdit', 'Write', 'NotebookEdit'];
const shellTools = ['Bash', 'PowerShell', 'exec_command', 'shell_command'];
// Only classify a leading test runner. Quoted examples, shell pipelines and
// compound commands are ordinary commands. Never evaluate or forward the input.
function activity(input) {
  if (editTools.includes(input.tool_name)) return 'editing';
  if (!shellTools.includes(input.tool_name)) return;
  const cmd = input.tool_input?.command ?? input.tool_input?.cmd;
  if (typeof cmd !== 'string' || cmd.length > 4096 || /[;&|\r\n`$<>]/.test(cmd)) return 'command';
  const words = cmd.trim().split(/\s+/);
  const program = words[0].split(/[\\/]/).at(-1).replace(/\.(exe|cmd|bat)$/i, '');
  const sub = words[1];
  const test = name => /^(?:test|tests)(?::[\w-]+)?$/.test(name);
  if (['npm', 'pnpm', 'yarn', 'bun'].includes(program) && test(sub === 'run' ? words[2] : sub)) return 'testing';
  if (['cargo', 'go', 'dotnet', 'swift', 'deno', 'mvn', 'gradle', 'gradlew', 'make'].includes(program)
    && sub === 'test') return 'testing';
  if (program === 'node' && sub === '--test') return 'testing';
  if (/^python(?:3(?:\.\d+)?)?$/.test(program) && sub === '-m' && ['pytest', 'unittest'].includes(words[2])) return 'testing';
  const runner = program === 'npx' ? sub : program;
  if (['pytest', 'jest', 'vitest'].includes(runner)
    || (runner === 'playwright' && words[program === 'npx' ? 2 : 1] === 'test')) return 'testing';
  return 'command';
}

function snippet() {
  const command = [quote(process.execPath), quote(fileURLToPath(import.meta.url)), tool].join(' ');
  const handler = { type: 'command', command, timeout: 2 };
  if (tool === 'codex') handler.statusMessage = 'YIERBUBU · 同步桌宠状态';
  const group = [{ hooks: [handler] }];
  const hooks = Object.fromEntries(Object.keys(events).map(name => [name, group]));
  hooks.PreToolUse = [{ ...group[0], matcher: '^(' + [...editTools, ...shellTools].join('|') + ')$' }];
  return { hooks };
}

// Optional JSONL from one CLI invocation. Only the final explicit error
// counts. A normal stop or a tool's exit code cannot attest task success.
async function failedTurn() {
  let thread;
  let started = false;
  let failed = false;
  let parts = [];
  let length = 0;
  const line = () => {
    if (!length || length > 1024 * 1024) return;
    let event;
    try { event = JSON.parse(Buffer.concat(parts).toString()); } catch { return; }
    if (claudeJson) {
      if (event?.type === 'system' && event.subtype === 'init') {
        thread = event.session_id;
        failed = false;
      } else if (event?.type === 'result') {
        // Some print-mode clients send SessionEnd without StopFailure.
        // Ignore interruptions, tool errors and unrelated sessions.
        failed = event.session_id === thread && event.is_error === true
          && Number.isInteger(event.api_error_status)
          && event.api_error_status >= 400 && event.api_error_status < 600;
      }
      return;
    }
    if (event?.type === 'thread.started') {
      thread = event.thread_id;
      started = failed = false;
    } else if (event?.type === 'turn.started') {
      started = true;
      failed = false;
    } else if (started && (event?.type === 'turn.completed' || event?.type === 'turn.failed')) {
      failed = event.type === 'turn.failed';
      started = false;
    }
  };
  for await (const chunk of process.stdin) {
    let pos = 0;
    while (pos < chunk.length) {
      const end = chunk.indexOf(10, pos);
      const segment = chunk.subarray(pos, end < 0 ? chunk.length : end);
      length += segment.length;
      if (length <= 1024 * 1024) parts.push(segment);
      if (end < 0) break;
      line();
      parts = [];
      length = 0;
      pos = end + 1;
    }
  }
  line();
  return failed ? thread : null;
}

async function observe() {
  const started = Date.now();
  const failedThread = resultStream ? await failedTurn() : null;
  if (resultStream && !failedThread) return;
  const at = Date.now();
  const channel = JSON.parse(readFileSync(join(homedir(), '.yierbubu', 'ai-v1.json'), 'utf8'));
  if (channel[tool] !== true) return;
  const { port, token } = channel;
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !/^[0-9a-f]{32}$/.test(token)) return;
  const opaque = value => typeof value === 'string' && value.length > 0 && value.length <= 512
    ? createHmac('sha256', token).update(value).digest('hex').slice(0, 32) : null;
  const send = (kind, session, request = null, turn = null, completed) => {
    const packet = JSON.stringify({ token, tool, session, request, turn, kind, at, completed });
    const socket = createSocket('udp4');
    socket.on('error', () => socket.close());
    socket.send(packet, port, '127.0.0.1', () => socket.close());
  };
  if (resultStream) {
    const thread = opaque(failedThread);
    if (thread) send('runfailed', opaque(thread + '-' + started));
    return;
  }
  if (report) {
    // Only an explicitly configured verification step can attest its outcome.
    const [, , , , outcome, runId] = process.argv;
    const run = opaque(runId);
    if (run && (outcome === 'passed' || outcome === 'failed') && process.argv.length === 6) {
      send(outcome === 'passed' ? 'passed' : 'checkfailed', run);
    }
    return;
  }
  const chunks = [];
  let bytes = 0;
  for await (const chunk of process.stdin) {
    bytes += chunk.length;
    if (bytes <= 1024 * 1024) chunks.push(chunk);
  }
  if (!bytes || bytes > 1024 * 1024) return;
  const input = JSON.parse(Buffer.concat(chunks).toString());
  const event = input.hook_event_name;
  if (!Object.hasOwn(events, event)) return;
  // A Codex submission explicitly without a transcript can be transient.
  // Wait for a correlated tool call before counting it as an active turn.
  if (tool === 'codex' && event === 'UserPromptSubmit' && input.transcript_path === null) return;
  const worker = event === 'SubagentStart' || event === 'SubagentStop';
  if (worker && (!channel.team || !input.agent_id)) return;
  // Claude subagents can need approval even when worker counts are off.
  // Only forward the request and its cleanup, never activity or turn endings.
  const fromSubagent = !worker && Boolean(input.agent_id);
  let kind = events[event];
  if (fromSubagent && (tool !== 'claude' || !['attention', 'resume'].includes(kind))) return;
  const session = opaque(input.session_id);
  if (!session) return;
  const request = opaque(worker ? input.agent_id : input.tool_use_id);
  if (event === 'PreToolUse') kind = activity(input);
  const turn = opaque(input.turn_id);
  // A dropped PreToolUse must not turn a completed test into a success signal.
  // Attach only the activity class, never the command or its output.
  const completed = event === 'PostToolUse' && tool === 'codex' && turn && request
    ? activity(input) : undefined;
  if (event === 'PostToolUse' && !fromSubagent && !completed && editTools.includes(input.tool_name)) kind = 'typing';
  if (!kind || (kind === 'resume' && !request)) return;
  send(kind, session, request, turn, completed);
  // 仅采用明确的结构化错误字段，不解析命令输出，也不把单次错误视为整轮失败。
  if (tool === 'codex' && event === 'PostToolUse' && request) {
    /** 仅读取本次调用的退出状态。 */
    const result = input.tool_response;
    const code = result?.exit_code ?? result?.exitCode;
    if (result?.success === false || result?.is_error === true || (Number.isInteger(code) && code !== 0)) {
      send('toolfailed', request);
    }
  }
}

if (tool === 'claude' || tool === 'codex') {
  if (config) console.log(JSON.stringify(snippet(), null, 2));
  else await observe().catch(() => {}); // Missing/closed desktop must never block the tool.
} else if (config) {
  console.error('Usage: node scripts/ai-hook.mjs --config codex|claude');
  process.exitCode = 1;
}
