# 内置角色的 AI 动作接口

内置角色可以逐个接入动作。当前已接入全部 5 个单人动作（`aiThink` / `aiType` / `aiRaise` / `aiCelebrate` / `aiCrazy`），未注册的槽位（如双人协作动作）会回退到对应默认处理；双人请求无人接收时，原事件仍可按用户的单人设置处理。不会触发随机待机或模拟系统输入。

| 标识 | 默认使用场景 | 未接入时 |
| --- | --- | --- |
| `aiThink` | 开始任务 | 喝热茶 |
| `aiType` | 编辑、命令、测试 | 喝珍珠奶茶 |
| `aiRaise` | 等待确认 | 吹口哨 |
| `aiCelebrate` | 明确验收通过 | 喝可乐 |
| `aiCrazy` | 整轮失败或验收未通过 | 揉脸 |
| `teamCode` | 会话重叠或子任务加入 | 交回原事件 |
| `teamReview` | 协作中首次测试 | 交回原事件 |
| `teamHighFive` | 协作正常收尾 | 按本轮结束设置处理，默认不播放 |

## 接入一个动作

在 [src/aiVectorActions.ts](../src/aiVectorActions.ts) 中为 `builtinAiAnimations` 添加对应条目，并由 [内置运行时](../src/characters/builtin/runtime.ts) 调用 `registerAiAnimations` 注册到 [src/aiMotion.ts](../src/aiMotion.ts)（保持 `aiMotion.ts` 不直接依赖 Canvas/DOM 全局对象，以便 Node 测试直接加载）。键名与已保存的设置保持一致。下面以接入绘制函数为例。

```ts
aiType: {
  durationMs: 2460,
  nextFrameIn: ms => Math.min(1000 / 60, 2460 - ms), // 可选：自定义下一帧等待毫秒数
  description: '正在专注敲键',
  draw(ctx, pose, character, workstation, worn, frame) {
    return drawAiType(ctx, pose.elapsedMs, character, workstation, worn, frame);
  },
},
```

只替换主角、保留椅子和工位的矢量动作可用 `vectorAction(durationMs, nextFrameIn, description, drawBear)` 生成条目，时间轴两端自动回到坐姿。

- `durationMs` 是包含入场和收尾的总时长。播放器提供毫秒时间 `pose.elapsedMs` 和动作标识 `pose.kind`，不需要另启定时器；若动作包含帧节拍或 60fps 过渡段，可通过可选的 `nextFrameIn(elapsedMs)` 返回距下一帧的毫秒数。
- [内置运行时](../src/characters/builtin/runtime.ts) 传入画布、主角、工位、配饰与当前帧。绘制函数负责这一帧的完整画面，返回主角的 `HeadHitArea` 供交互命中。无可交互区域时返回 `null`。没有画面时请留空对应条目。
- 玩家点播、实际输入、配饰过渡、听歌、低功耗和减少动态效果优先。回退动作同样受配饰限制，例如戴耳机时不会自动摘下耳机揉脸。手动选择的菜单动作和「不播放」不走自动选择。
- 只有成功开始双人动作后，播放器才取消 `pet-ai-team-action` 的默认处理，通知协作逻辑跳过单人动作。审批可中断协作，明确结果先检查可播放性。取消、失败或静默过期不会触发正常收尾。

## 验证

运行 `npm run build`、`node scripts/check-character-actions.mjs` 和 `node scripts/check-desktop-ui.mjs`。接入具体动作后，在桌面测试中将对应回退断言更新为新画面和交互断言，保留空注册表和部分注册的用例。
