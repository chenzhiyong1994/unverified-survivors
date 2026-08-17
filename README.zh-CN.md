<div align="center">

[English](README.md) | **简体中文**

# 生者未明

**UNVERIFIED SURVIVORS**

七个生命信号，五次刷卡记录。灯亮之前，确认谁还是“人”。

一款原生 Canvas 实现的微信单机拟态推理游戏。<br>
*A deterministic, offline-first social deduction game for WeChat Mini Game.*

[![CI](https://github.com/chenzhiyong1994/unverified-survivors/actions/workflows/test.yml/badge.svg)](https://github.com/chenzhiyong1994/unverified-survivors/actions/workflows/test.yml)
![Version](https://img.shields.io/badge/version-0.4.0-c89b54)
![Platform](https://img.shields.io/badge/platform-微信小游戏-07C160)
![Canvas](https://img.shields.io/badge/render-原生_Canvas-0c5255)
[![MIT License](https://img.shields.io/badge/license-MIT-e6dfcf)](LICENSE)

</div>

![《生者未明》避难层封面：七名幸存者在暴雨中的地下防灾设施里等待核验](.github/assets/hero.png)

暴雨封住了地铁，也封住了 E-17 防灾避难层。你和六名陌生人等待出口解锁，但门禁与生命探测的数据彼此矛盾：这里多出了不该存在的生命信号。

《生者未明》把多人社交推理压缩成一局约 6–10 分钟的单人调查。你只能进行有限问询，在职能自报、昨夜行动、监听读数和人物关系之间交叉核对；NPC 也会基于各自掌握的信息形成怀疑、结盟、误判与隔离建议。最终授权在你手里——证据不够时，也可以选择暂缓。

## 游戏实机

<p align="center">
  <img src=".github/assets/gameplay-intro.jpg" width="31%" alt="标题页与雨夜封站背景介绍" />
  <img src=".github/assets/gameplay-inquiry.jpg" width="31%" alt="调查板上的结构化问询与人物档案" />
  <img src=".github/assets/gameplay-vote.jpg" width="31%" alt="NPC 建议之后由玩家决定是否隔离" />
</p>

<p align="center"><sub>标题档案 · 有限问询 · 隔离裁决（开发版实机截图）</sub></p>

## 它在尝试什么

| 设计问题 | 《生者未明》的选择 |
| --- | --- |
| 单人游戏如何保留社交推理感？ | 每名 NPC 独立维护怀疑、信任、压力、私人恩怨与可信度，只能依据自己的有限视野行动。 |
| 如何让谎言可以推理，而不是纯随机？ | 自报职能、昨夜行动和点名怀疑都会进入结构化档案；伪装跨轮保持一致，方便玩家复核矛盾。 |
| 如何避免“AI 说什么就是什么”？ | 身份、行动结果、证词事实、生存状态与结局都由确定性引擎裁决；可选模型只能改写口吻或提出经过校验的动作。 |
| 如何让失败仍然有价值？ | 隔离与生命信号中断会公开身份并回写证词来源；结局复盘揭示全员身份、拟态干扰与关键判断链。 |

## 一局如何进行

```text
身份核验 → 设施断电 → 秘密行动 / 拟态干扰 → 应急照明恢复
    ↑                                              ↓
结局复盘 ← 隔离或暂缓 ← NPC 建议票 ← 三次有限问询
```

- **七人局，随机身份**：2 名伪人混入辨识者、救护员、值夜员、监听员和幸存者之中，玩家也可能成为伪人。
- **有限但可比较的信息**：核验目标、监听席位、信号数量、保护与救护记录都以结构化事实呈现。
- **并非每条真话都可靠**：一名人类可能在不知情时受到拟态干扰，让能力报错或行动失效。
- **没有实时发言压力**：单局可随时停留思考，适合在手机上独自完成一场短推理。
- **可复现的疑难对局**：全部随机行为使用 Seed；发现奇怪局面时，可以用同一 Seed 重放和调试。

## 两种 NPC 运行方式

默认模式完全离线，不需要模型、网络或 API Key。仓库内的人格与规则系统会完成 NPC 判断、夜间行动和建议票。

可选的 **AI 接管模式** 会把每名 NPC 的最小私有上下文分别发给自有中转服务，用于补充人物口吻并选择候选动作。规则引擎仍是唯一事实来源：模型看不到不属于该 NPC 的秘密，也不能改写人名、数字和机械结论；非法返回会局部回退到离线决策。

详细边界、协议和部署方式见 [AI 接管模式](docs/AI_MODE.md)。

## 快速开始

### 在微信开发者工具中体验

1. 安装微信开发者工具，并选择导入“小游戏”项目。
2. 导入本仓库目录；开源配置使用 `touristappid`，可以直接以游客模式编译。
3. 点击编译，从标题页进入 E-17 避难层。
4. 第一次点击后背景音乐才会播放，这是移动端自动播放限制下的正常行为。

游戏本体没有构建步骤，也没有运行时 npm 依赖。

### 运行测试

需要 Node.js 20 或更高版本。

```bash
npm test
```

测试覆盖身份分配、有限问询、稳定伪装、监听读数、拟态干扰、伤势与危机、AI 事实边界，以及 40 个不同 Seed 的完整自动对局。

### 演练可选 AI 协议

不调用真实模型：

```bash
npm run mock:ai
```

连接 OpenAI 兼容的外部服务：

```powershell
Copy-Item .env.example .env.local
# 在 .env.local 中填写新建的服务端密钥
npm run relay:edgefn
```

任何真实密钥都只应存在于服务端环境变量中。真机与发布版本必须使用自有 HTTPS 中转，不能把模型密钥写进小游戏包。

## 项目结构

```text
├── audio/                     # 发布用原创音乐与音效
├── docs/                      # 玩法、NPC、AI 与素材说明
├── images/                    # 避难层背景和角色肖像板
├── js/
│   ├── ai/                    # 可选 AI 客户端与配置
│   ├── audio/                 # 微信音频生命周期
│   ├── game/                  # 内容、随机数、NPC 决策与状态机
│   └── ui/                    # Canvas 界面与素材加载
├── scripts/                   # 可复现的音频生成与协议模拟
├── server/                    # 外部模型服务端中转
└── tests/                     # 引擎、AI、中转与视觉测试壳
```

核心规则位于 [`js/game/engine.js`](js/game/engine.js)，NPC 离线决策位于 [`js/game/npc-brain.js`](js/game/npc-brain.js)。二者不依赖微信 API，可直接在 Node 环境中验证。

## 设计资料

- [世界观、身份与单局循环](docs/GAME_DESIGN.md)
- [NPC 信念、问询与建议票](docs/NPC_SYSTEM.md)
- [AI 接管、安全边界与中转协议](docs/AI_MODE.md)
- [图片与程序化音频来源](docs/ASSETS.md)

## 当前状态

`0.4.0` 是可完整游玩的开发版本，包含首章“雨夜封站”、十名 NPC 角色池和一套七人身份配置。目前优先方向包括：

- 更自然的新手引导与难度分层
- 新章节、身份脚本和可交叉验证的信息能力
- 剧情存档、角色图鉴与对局档案
- 无障碍选项与更多真机性能验证

想参与规则、叙事、Canvas 交互或测试建设，可以先阅读 [贡献指南](CONTRIBUTING.md)。复现行为问题时，附上 Seed 往往比一段很长的描述更有帮助。

## 许可证

除文件中另有说明外，仓库内代码、文档与原创素材均按 [MIT License](LICENSE) 开放。
