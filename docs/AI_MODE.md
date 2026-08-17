# AI 接管模式

AI 接管是一个可选运行分支。关闭时，游戏使用可复现的本地人格引擎；开启且连接成功后，NPC 的夜间目标、结构化问询口吻和隔离建议票由模型生成。问询中的角色自称、目标姓名、数字与机械结论先由确定性引擎生成；模型只能改写表达，不能改写事实包。夜间技能结果、身份、生存状态与胜负仍由规则引擎结算。

## 安全边界

- 不要把模型 API Key 写入小游戏代码、`project.config.json` 或任何会打包到客户端的文件。
- 小游戏只请求自有 HTTPS 中转服务；密钥和供应商 SDK 留在服务端。
- 每个 NPC 单独发起请求。请求只包含该 NPC 的身份、同类信息（仅伪人）、私人核验、怀疑/信任数据和公开记录，不包含其他人的隐藏身份。
- 服务端仍应做鉴权、限流、内容审核、超时与 JSON Schema 校验。

## 客户端配置

编辑 `js/ai/ai-config.js`：

```js
export default {
  endpoint: 'https://your-domain.example.com/v1/game/respond',
  model: 'your-model-name',
  timeoutMs: 18000,
};
```

随后在微信公众平台把该域名加入 `request` 合法域名。未配置端点时，标题页开关显示“待配置”且不会进入开启状态；点击会显示接入说明，对局继续使用本地人格引擎。

当前开发配置指向 `http://127.0.0.1:8787/v1/game/respond`，用于连接仓库内置的 EdgeFN 中转。该地址只能在微信开发者工具中使用；真机和发布版本必须替换为部署后的 HTTPS 地址。

## EdgeFN 外部中转

仓库的 `server/edgefn-relay.mjs` 会把游戏专用协议转换为 OpenAI 兼容的 `/chat/completions` 请求。密钥只从服务端环境变量读取，不会发送给小游戏。

1. 复制 `.env.example` 为 `.env.local`。
2. 填写新生成的 `EDGEFN_API_KEY`；默认 Base URL 和模型分别为 `https://api.edgefn.net/v1`、`DeepSeek-V4-Flash`。
3. 启动中转：

```bash
npm run relay:edgefn
```

启动后必须保持该终端窗口运行；关闭终端就会停止本地中转。

4. 访问 `http://127.0.0.1:8787/health`，确认 `configured` 为 `true`。
5. 在微信开发者工具中勾选“不校验合法域名”，重新编译后开启标题页的 AI 接管。

`.env.local` 已被 Git 忽略。部署时应在服务器或函数平台的环境变量面板中设置同名变量，不要上传该文件。可选设置 `WECHAT_APP_ID` 后，中转只接受对应 `servicewechat.com` Referer；它只能减少普通滥用，正式公开服务仍应增加登录态校验、限流和用量监控。

中转提供两个接口：

- `POST /v1/game/respond`：小游戏 AI 协议入口
- `GET /health`：只返回服务状态、模型和是否已配置，不返回密钥

如果供应商限制并发或请求频率，游戏仍保持每个 NPC 独立推理，不会把多人的私人信息合并进同一个模型上下文。单个 NPC 请求失败时，问询继续显示规则引擎已经生成的本地事实包；已经成功的 AI 口吻、夜间选择和建议票会继续生效。当同一批请求全部失败时，客户端会明确报告中转错误，不再把整批离线回退伪装成 AI 结果。不要对限流错误自动重试，以免进一步消耗请求额度。

## 本地协议演练

仓库提供一个不调用真实模型的中转模拟器，用于在微信开发者工具中验证开关、结构化问询、加载态、夜间动作和建议票：

```bash
npm run mock:ai
```

如需改用纯协议模拟器，保持同一个本地地址并运行：

```bash
npm run mock:ai
```

不要让模拟器和 EdgeFN 中转同时占用 8787 端口。然后在开发者工具中勾选“不校验合法域名”。`localhost` 明文地址仅为本机开发特例，真机和发布版本仍强制使用 HTTPS。模拟器只验证客户端协议与交互，不代表真实模型效果。

## 中转接口

客户端发送 `POST application/json`，包含 `model`、`task`、`system`、`context` 与本次 `instruction`。当前主循环使用 `npc_night`、`npc_answer` 和 `npc_vote`。

问询口吻响应：

```json
{
  "targetId": "player",
  "type": "answer",
  "tone": "压着火",
  "text": "可直接展示的口语发言",
  "reasoning": "给玩家看的行为依据"
}
```

问询请求会携带 `groundingClaim`，其中包含 `topic`、`claimedRole`、面向玩家的 `fact` 和机器可比较的 `data`。模型必须在 `text` 中逐字保留 `fact`，只能在其前后增加停顿、口头习惯和人物反应。客户端会检查这一事实锚点；缺失时直接展示本地证词，不采用模型补写的事件。`fact` 和 `data` 始终保留规则引擎原值。

隔离建议票响应：

```json
{
  "targetId": "lin-kui",
  "reasoning": "为什么投给此人"
}
```

夜间响应使用同样的 `targetId` 与 `reasoning`，并增加 `kind`；可选值为 `hunt`、`inspect`、`protect`、`rescue`、`sedate` 或 `wait`。客户端会按 NPC 真实身份、存活目标、连续守护限制和剩余药品再次校验，非法动作会回退规则决策。

客户端也兼容 `{ "output": "<JSON string>" }`、`{ "result": "<JSON string>" }` 和 Chat Completions 风格的 `choices[0].message.content`。任何请求失败、超时或返回非法目标时，本轮会提示失联并回退本地人格引擎，保证单机流程可继续。
