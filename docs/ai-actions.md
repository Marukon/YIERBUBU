# 内置角色的 AI 动作接口

内置角色可以逐个接入动作。当前没有注册专属动画，所有单人请求复用现有菜单动作。双人请求无人接收时，原事件仍可按用户的单人设置处理。不会触发随机待机或模拟系统输入。

| 标识 | 默认使用场景 | 未接入时 |
| --- | --- | --- |
| `aiThink` | 开始任务 | 喝热茶 |
| `aiType` | 编辑、命令、测试 | 喝珍珠奶茶 |
| `aiRaise` | 等待确认 | 吹口哨 |
| `aiCelebrate` | 明确验收通过 | 喝可乐 |
| `aiFrustrated` | 整轮失败或验收未通过 | 揉脸 |
| `teamCode` | 会话重叠或子任务加入 | 交回原事件 |
| `teamReview` | 协作中首次测试 | 交回原事件 |
| `teamHighFive` | 协作正常收尾 | 按本轮结束设置处理，默认不播放 |

## 接入一个动作

在 [src/aiMotion.ts](../src/aiMotion.ts) 中为 `aiAnimations` 添加对应条目。键名与已保存的设置保持一致。下面以接入已有的绘制函数为例。

```ts
aiRaise: {
  durationMs: 1800,
  description: '正在举爪提醒',
  draw(ctx, pose, character, workstation, worn, frame) {
    return drawRaiseFrame(ctx, character, workstation, pose.elapsedMs, worn, frame.facing);
  },
},
```

- `durationMs` 是包含入场和收尾的总时长。播放器提供毫秒时间 `pose.elapsedMs` 和动作标识 `pose.kind`，不需要另启定时器。
- [内置运行时](../src/characters/builtin/runtime.ts) 传入画布、主角、工位、配饰与当前帧。绘制函数负责这一帧的完整画面，返回主角的 `HeadHitArea` 供交互命中。无可交互区域时返回 `null`。没有画面时请留空对应条目。
- 玩家点播、实际输入、配饰过渡、听歌、低功耗和减少动态效果优先。回退动作同样受配饰限制，例如戴耳机时不会自动摘下耳机揉脸。手动选择的菜单动作和「不播放」不走自动选择。
- 只有成功开始双人动作后，播放器才取消 `pet-ai-team-action` 的默认处理，通知协作逻辑跳过单人动作。审批可中断协作，明确结果先检查可播放性。取消、失败或静默过期不会触发正常收尾。

## 验证

运行 `npm run build`、`node scripts/check-character-actions.mjs` 和 `node scripts/check-desktop-ui.mjs`。接入具体动作后，在桌面测试中将对应回退断言更新为新画面和交互断言，保留空注册表和部分注册的用例。
