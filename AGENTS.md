# 《生者未明》项目说明

## 产品边界

本项目是微信小游戏平台的竖屏 Canvas 单人隐藏身份推理游戏。NPC 只能基于有限信息行动。

对外术语、美术和文案必须使用逃生/拟态主题，不得重新引入狼人杀角色名或营销语言。

## 任务路由

- 世界观、身份、胜负条件、单局循环和体验原则：阅读 `docs/GAME_DESIGN.md`；实现入口为 `js/game/content.js` 与 `js/game/engine.js`。
- NPC 信念、结构化问询、职能伪装、干扰、公平性、夜间选择和建议票：阅读 `docs/NPC_SYSTEM.md`；实现入口为 `js/game/engine.js` 与 `js/game/npc-brain.js`。
- AI 接管、私有上下文、中继协议、失败降级与部署：阅读 `docs/AI_MODE.md`；实现入口为 `js/ai/ai-client.js`、`js/ai/ai-config.js` 和 `server/edgefn-relay.mjs`。
- Canvas 界面与点击区域：`js/ui/canvas-ui.js`；微信音频生命周期：`js/audio/audio-manager.js`。
- 图片、肖像索引和程序化音频来源：阅读 `docs/ASSETS.md`。
- 引擎与 NPC 行为回归：`tests/engine.test.js`。

## 不可绕过的护栏

- `js/game/` 中的游戏逻辑不得导入微信 API，且必须能在没有 `wx` 的 Node 环境中测试；平台调用只放在 UI、音频和适配层。
- 确定性引擎是身份、技能结果、结构化证词、生存状态和胜负结算的唯一权威。模型只能改写 `groundingClaim` 的人物口吻或提供经过校验的动作选择，不得改写事实包中的人名、数字与机械结论。
- 每个 NPC 只能看到自己的私有知识和公共记录；请求保持彼此隔离，失败时按 `docs/AI_MODE.md` 局部回退，不得合并私有视野。
- 每轮默认只有三次问询；档案标记不消耗次数。被隔离或失去生命信号者必须公开真实身份，并回写其已有证词的来源状态。
- 所有随机行为使用带 Seed 的 `Random` 实例，保证问题对局可复现。
- 服务商密钥只能从服务端环境读取，不得写入小游戏代码、配置或发布包。
- 浏览器 Profile、截图、WAV 中间文件和 `project.private.config.json` 不得提交或发布。

## 运行与验证

```bash
npm test
npm run generate:audio
npm run mock:ai
```

项目本体在微信开发者工具中运行。行为变化至少运行 `npm test`；素材或 AI 中继变化再运行对应命令和手工验收。
