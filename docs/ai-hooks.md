# 本地编程工具提醒

本地命令 Hook 只报告状态。授权和回答问题仍在原编程工具中完成。支持事件的客户端、版本和运行环境可能不同，参见 [Codex Hooks](https://developers.openai.com/codex/hooks/) 和 [Claude Code Hooks](https://code.claude.com/docs/en/hooks)。远端执行的任务不会自动连接这台电脑。

## 手动接入

1. 使用包含 AI 联动设置的桌面版，在「设置 → 交互」选择要接收的工具。默认均关闭。没有此开关的版本仅有后端时，请先等界面支持或使用下文的隔离测试。
2. 准备 Node.js 22 或更新版本，将 [ai-hook.mjs](../scripts/ai-hook.mjs) 保存在可信、固定的路径。脚本没有第三方依赖。可先检查源码再运行。
3. 下面的命令只打印 JSON。请按工具选择一条运行，将输出中每个事件的处理组**追加**到已有的 `hooks` 数组中。不要覆盖原文件，不要重复注册。生成的命令包含 Node 和脚本的绝对路径，移动或升级后需重新检查。

```sh
node scripts/ai-hook.mjs --config codex
node scripts/ai-hook.mjs --config claude
```

| 工具 | 用户级配置 | 生效检查 |
| --- | --- | --- |
| Codex | `$CODEX_HOME/hooks.json`，通常为 `~/.codex/hooks.json` | 在支持本地命令 Hook 的客户端用 `/hooks` 审核并信任新增命令 |
| Claude Code | `~/.claude/settings.json` | 重新打开会话，在 `/hooks` 检查配置 |

仅保留当前客户端支持的事件。若只想收到一次授权提醒，可仅保留 `PermissionRequest`。停用时先关闭桌宠中的对应开关，再按脚本路径移除自己添加的处理组。桌宠不会自动改写任何工具配置。

### 只在一个 Codex 项目试用

也可以把上面的 Codex 配置放在受信任项目的 `.codex/hooks.json`，避免影响其他项目。已有同一组用户级 Hook 时不要重复注册。生成的配置含本机绝对路径，请勿提交到共享仓库。

1. 在该目录打开 Codex CLI，进入 `/hooks`，按事件[逐项审核](https://developers.openai.com/codex/hooks/#review-and-trust-hooks)。新生成的配置带有「YIERBUBU · 同步桌宠状态」提示。旧配置可能显示为未命名，无需为了名称重新配置。请核对来源是本项目、命令指向自己检查过的 `ai-hook.mjs` 并以 `codex` 结尾，再信任。更改命令或提示后可能需要重新审核。
2. 在桌面端打开同一本地项目，发起一次已知无副作用的测试。将鼠标移到桌宠上查看活动摘要，核对「提交任务」和「发起测试」。部分桌面会话直接从工具调用开始，此时只有工具活动。普通结束后活跃计数应减少，不应报告验收通过。
3. 若没有反馈，先核对桌面端所用项目、配置目录和 Hook 信任状态，再新开会话重试。能列出命令不代表本次会话执行过它。

## Codex 运行提示

开启 Codex 后，桌宠在有活跃会话时显示会话数。已收到工具开始事件、尚未收到对应结束事件时显示「工作中」，其余活跃时间显示「思考中」。这是根据 Hook 事件推断的状态。客户端漏发事件时显示可能滞后。悬停可查看最近的活动，开启「只显示动作」可以隐藏气泡。

开启角色动作后，自动思考和工作动作会间歇重复。键鼠输入优先，等待确认时暂停循环，手动指定的菜单动作只在对应事件到达时播放一次。希望最后一个会话结束时庆祝，可将「本轮结束」设为「庆祝」；默认使用「自动 · 提醒」（与等待确认一致）。

更新本地 `ai-hook.mjs` 后，若 Codex 的 `PostToolUse` 提供了明确的失败状态或非零退出码，会额外显示「执行出错」。这只表示单次调用出错，任务仍可继续。脚本不分析命令输出，也不会把输出发送给桌宠。

## 信号与边界

| 事件 | 行为 |
| --- | --- |
| UserPromptSubmit | 开始一轮，按工具和匿名会话分别计数 |
| PreToolUse | 按工具名和直接调用的测试命令区分准备编辑、执行命令、运行测试。仅表示发起操作，可能仍需授权。各类活动在同一会话内 10 秒最多触发一次 |
| PermissionRequest | 有可配对的 tool_use_id 才计入待处理。缺失时仅短暂提醒，相同会话 5 秒内合并 |
| PostToolUse | 清除对应的待处理项。缺少前置活动时可补报编辑。Codex 还支持补报命令和测试，只提示一次，不表示通过 |
| PostToolUseFailure、PermissionDenied（Claude Code） | 结束对应的单次等待，单条命令失败不算整轮失败 |
| Stop / StopFailure（后者限 Claude Code） | 分别报告本轮结束 / 本轮失败。Stop 不代表测试通过 |
| Interrupt、SessionEnd | 静默清理，不播放失败提示 |

- Codex 的提交若明确带有 `transcript_path: null`，可能来自临时会话。为避免单独一条提交留下虚假的活跃任务，先不报告任务开始，等到工具活动或待确认时再提示。使用 `--ephemeral` 的纯文本任务因此可能没有开始提示。旧版本省略此字段时仍照常提示。脚本只判断是否为空，不读取会话文件。
- Codex 未发来同轮提交时，带有会话、轮次和工具调用标识的前置活动或待确认可以开启新一轮，不覆盖其他活跃轮次。若只收到能匹配到具体调用的工具结束事件，可补播相应动作，不增加活跃数。重复投递、已提示的调用及已结束轮次不重播。每个会话最多保留 32 个先前轮次的临时匿名标识。
- 升级旧配置时只需补充新生成的 `PreToolUse` 组，并按客户端要求重新审核。测试命令按开头的程序名和子命令保守识别，例如 `npm test`、`node --test`、`cargo test`、`python -m pytest`。组合命令、自定义脚本可能归入普通命令。脚本不执行输入的命令。
- 工具和角色动作默认关闭。Hook 只上报事件，不指定角色、画面或动作。开始任务、编辑、执行命令、运行测试、待确认、本轮结束、验收通过和失败可以分别设置。普通 Stop 默认播放提醒动作（与待确认一致）。
- 本地偏好中的 `aiThink`、`aiType`、`aiRaise`、`aiCelebrate`、`aiCrazy` 是自动选择的标识。桌宠优先使用已接入的专属动作，缺少时复用已有短动作。手选的菜单动作和「不播放」保持不变，不会被自动选择覆盖。
- 两种工具的授权事件都可能缺少请求 ID。没有可靠的恢复事件时，不能推断审批结果。中断、丢包或强退后可手动清除，连续 30 分钟没有消息会静默移除。只保留至多 64 个会话，每个会话最多 32 项待确认。
- 开启「合并多会话提醒」后，SubagentStart / SubagentStop 只更新能匹配主会话和轮次的子任务计数。收到子任务停止时不会把主会话标记为完成。
- 开启 Claude Code 提醒后，即使关闭多会话提醒，子任务请求授权时也会提醒。[Claude Code 的 PermissionRequest](https://code.claude.com/docs/en/hooks#permissionrequest-input) 通常不带 `tool_use_id`，此时只短暂提醒，不用 `agent_id` 代替调用 ID。若客户端提供调用 ID，匹配的工具结束事件只清除该项等待。子任务编辑不会触发主会话的编辑动作。
- 脚本在本地读取 Hook 标准输入，超过 1 MiB 的输入直接忽略。只转发工具类别、临时匿名标识、事件类别和时间，不转发或记录路径、提示词、命令、工具结果、代码与原始事件。脚本不读取会话历史，不输出审批决定。
- 仅开启时绑定随机的 `127.0.0.1` UDP 端口。`~/.yierbubu/ai-v1.json` 保存临时端口、随机令牌和启用的工具，正常退出或全部关闭时移除。请勿分享此文件。同一系统用户下能读取该文件的程序可以发送提示。消息只用于展示，不执行操作。UDP 为尽力送达，不用作审批依据。
- 不轮询进程或扫描文件。桌宠未运行时脚本静默退出。想彻底停止 Node 进程启动开销需从工具移除对应的 Hook。

## 可选的结果来源

普通 Hook 中，`Stop`、单条命令退出、某个子任务完成都不能证明整项任务已通过验收。

- **Codex CLI 整轮失败**。使用 [`codex exec --json`](https://developers.openai.com/codex/noninteractive/) 时，可在 Bash 或 Zsh 将实时输出分一份给下方脚本。仅在同一次调用依次收到 `thread.started`、`turn.started` 和最终的 `turn.failed` 时提示失败。跳过超过 1 MiB 的行，不保存内容。普通 `turn.completed` 不触发验收通过。这个选项不会自动启用，也不适用于桌面端。
- **Claude Code 非交互模式**。如果客户端在 API 错误时只发 `SessionEnd`，可选用下方 `--claude-json`。脚本只接受同一次调用中与 `system/init` 会话匹配、标有 `is_error: true` 且 `api_error_status` 为 400–599 的最终 `result`。只看结构化字段，忽略错误正文、缺少状态码的中断和单条工具错误。若已收到 `StopFailure`，只用 Hook 即可，避免重复。两种命令行方式都跳过超过 1 MiB 的行。
- **独立验收结果**。仅让已有的验收流程在最终判定后运行对应的 `--report` 命令。传入工具、结果、每次验收唯一且不含敏感信息的短 ID。桌宠信任本机调用方的结论，不运行验收命令。每个工具和 ID 只认首次结果，共保留最近 64 条用于去重。验收报告不改变会话与审批计数。

```sh
# 保留终端输出，管道中任一环节失败时返回非零
set -o pipefail
codex exec --json "你的任务" | tee >(node scripts/ai-hook.mjs --codex-json)

# Claude Code 仅在非交互客户端缺少 StopFailure 时使用
claude -p "你的任务" --verbose --output-format stream-json | tee >(node scripts/ai-hook.mjs --claude-json)

# 在验收脚本通过或失败的分支中二选一。也可将 codex 替换为 claude
node scripts/ai-hook.mjs --report codex passed "$CHECK_RUN_ID"
node scripts/ai-hook.mjs --report codex failed "$CHECK_RUN_ID"
```

## 隔离测试

```sh
cargo test --locked --manifest-path src-tauri/Cargo.toml ai::
cargo test --locked --manifest-path src-tauri/Cargo.toml command_hook_round_trip -- --ignored
```

第二条会创建临时用户目录、启动真实的本机接收端，向两个工具的脚本入口送入模拟 JSON。它不修改真实配置，也不发起模型请求。
