# AI-TRPG-Game 交接文档

> 面向下一个接手此项目的 AI agent。中文撰写，包含完整上下文、架构说明、代码约定、已知问题和注意事项。

---

## 1. 项目概览

- **项目名称**：AI-TRPG-Game
- **核心概念**：双模式 TRPG（桌面角色扮演）Web 应用
  - **自由世界探索模式（free）**：AI（DeepSeek）实时生成故事，CoC 7th 规则骰点。玩家选择世界观标签 → AI 扩写成完整世界 → 玩家创建角色 → 关键角色设定 → 开幕 → 自由探索。
  - **剧情模式（story）**：固定 JSON 剧本 + LLM 环境渲染 + 动态插曲生成。44 个节点、8 个结局、15 个成就。支持多分支选择、道具收集、NPC 好感度、危险检定、自由行动回合。
- **灵感来源**：韩剧《德鲁纳酒店》（2019），克苏鲁的呼唤（CoC）TRPG 规则。

---

## 2. 技术栈

| 层级 | 技术 |
|------|------|
| 后端 | Node.js + Express 5（ESM 模块，`"type": "module"`） |
| 前端 | 原生 JS + HTML/CSS（无框架，无打包工具） |
| 存储 | **前端 IndexedDB**（`ai-trpg-game` 数据库），**后端无状态**（Session-as-Payload 模式） |
| LLM | DeepSeek API（OpenAI 兼容格式，支持思考模式 `reasoning_effort`） |
| 端口 | **3001** |
| 依赖 | `express@^5.2.1`、`cors@^2.8.6`、`dotenv@^17.4.2` |

---

## 3. 目录结构

```
e:\AI-TRPG-Game\
│
├── index.html                          # 前端入口 HTML（单页面应用）
├── test_frontend.js                    # 前端测试脚本
│
├── src/                                # 前端 JS（原生 ES 模块）
│   ├── main.js                         # 前端入口：初始化 GameUIController
│   ├── api/
│   │   └── ApiClient.js                # 所有后端 API 调用封装（含 SSE 流式消费）
│   ├── ui/
│   │   └── GameUIController.js         # 核心 UI 控制器（~2650 行），包含消息渲染、前置阶段面板、剧情模式渲染、骰子弹窗、成就面板、侧边栏等
│   ├── persistence/
│   │   └── SessionStore.js             # IndexedDB 会话持久化（normalizeSession 白名单过滤）
│   ├── llm/
│   │   ├── promptBuilder.js            # 前端本地 LLM prompt 构造（已基本废弃，后端做了所有 LLM 调用）
│   │   └── providers/
│   │       └── openaiProvider.js       # 前端本地 LLM 调用（已基本废弃）
│   └── dev/
│       └── agentation.js               # 开发用 Agentation 工具
│
├── backend/                            # 后端 Node.js（ESM）
│   ├── .env                            # 环境变量（LLM_API_KEY、LLM_BASE_URL、LLM_MODEL、LLM_THINKING_TYPE）
│   ├── package.json                    # 后端依赖声明
│   ├── package-lock.json
│   └── src/
│       ├── index.js                    # 后端入口：加载 dotenv、创建 Express app、启动 3001 端口
│       ├── api/
│       │   └── GameController.js       # Express 路由控制器：createApp() / createGameController()，定义所有 API 端点
│       ├── config/
│       │   └── GameConfig.js           # 游戏配置常量（引导文案、提示词、关键角色上限等）
│       ├── domain/                     # 领域模型层（纯数据结构，无 I/O）
│       │   ├── enums.js                # 核心枚举：GameMode、StoryTag、Phase、SubState、FlowType、ChatRole、ChatEntryType、GameAction
│       │   ├── GameSession.js          # 游戏会话实体类（所有状态字段、迁移逻辑、toJSON/toClientJSON/序列化）
│       │   ├── NarrativeSchema.js      # 叙事输出 Schema 定义（actions、sancheck、dice 常量等）
│       │   ├── ParsedLLMOutput.js      # LLM 解析输出验证/标准化
│       │   ├── CharacterCardSchema.js  # 角色卡 Schema
│       │   └── StrictSchemaRegistry.js # Strict function-calling Schema 注册表
│       ├── llm/                        # LLM 调用层
│       │   ├── LLMProvider.js          # LLM 提供者抽象接口
│       │   └── OpenAICompatibleProvider.js # DeepSeek API 具体实现（OpenAI 兼容格式 + reasoning_content 处理）
│       ├── orchestrator/               # 核心业务编排层
│       │   ├── GameOrchestrator.js     # 主业务编排器（~2100 行）：所有 API 方法、LLM 调用重试、掷骰流程、结局流程、动态插曲生成、自由行动、危险检定
│       │   ├── PhaseManager.js         # Phase 状态机：canPerformAction() 权限检查、advancePhase() 状态流转、getFlowType() 路由
│       │   └── StoryModeEngine.js      # 剧情模式引擎：剧本加载/列表、进度管理、动态序列、选择处理、技能检定、结局条件评估、自由行动管理、成就检查
│       ├── persistence/                # 后端"持久化"层（实际无持久化）
│       │   ├── RequestSessionRepository.js  # 从 req.body.session 重建 session 对象的"仓库"（核心无状态模式实现）
│       │   ├── SessionRepository.js    # 抽象接口
│       │   └── database.js             # 数据库抽象（未实际使用）
│       └── services/                   # 服务层（辅助工具）
│           ├── CardLoader.js           # 人物卡/道具卡加载（从 data/cards/*.json 读文件）
│           ├── ConversationHistoryBuilder.js  # 对话历史构建（chatRecord → LLM messages）
│           ├── DamageResolver.js       # 伤害/掷骰判定解析器
│           ├── DiceService.js          # 掷骰服务
│           ├── EndingService.js        # 结局流程服务（结局触发、重启故事、缓存恢复）
│           ├── EntityUpdater.js        # 实体更新器（从 LLM 输出提取地点/NPC/物品并更新 session）
│           ├── HistorySummarizer.js    # 对话历史摘要器（长对话自动压缩）
│           ├── IdAllocator.js          # 实体 ID 分配器（npc_000 为玩家，npc_001~003 为关键角色，后续为普通 NPC）
│           ├── InputAssembler.js       # LLM 输入组装器（根据 FlowType 组装 system prompt + user prompt + 历史消息）
│           ├── JsonOutputParser.js     # LLM JSON 输出解析器
│           ├── NecessarySettingsBuilder.js  # 必要设定构建器
│           ├── OptionResolver.js       # 选项解析器
│           ├── OutputProcessor.js      # LLM 输出后处理器（按 FlowType 分支处理：NARRATIVE/ACTIONS/SETUP/ENDING 等）
│           ├── PromptTemplateRegistry.js # Prompt 模板注册表（各 FlowType 的 system prompt、required_field、max_tokens）
│           ├── SaveExtractor.js        # 存档提取器（从 LLM 输出提取世界观/角色/关键角色文本）
│           ├── TagParser.js            # 标签解析器
│           └── TextRefiner.js          # 文本精炼器（HTML 渲染、escape、markdown 转 <br>）
│
├── data/                               # 静态数据
│   ├── cards/
│   │   ├── characters.json             # 预制人物卡牌（目前只有"唐三"一张）
│   │   └── items.json                  # 预制道具卡牌（6 种：幸运兔脚、急救包、战术匕首、手电筒、探险笔记、慰藉之书）
│   └── scenarios/
│       └── scenario_deluna_001.json     # 德鲁纳酒店剧本（44 节点、8 结局、15 成就）
│
├── docs/                               # 设计文档
│   └── superpowers/
│       └── specs/
│           └── 2026-07-23-hp-san-ending-mechanism-design.md  # HP/SAN/结局机制设计文档
│
└── MVP分析/                            # 早期分析文档
    ├── MVP玩法闭环示例.md
    ├── 世界设定阶段.md
    ├── 人物设定阶段.md
    └── 代码分析文档（6.24）.md
```

---

## 4. 启动方式

```bash
cd e:\AI-TRPG-Game\backend
node src/index.js
```

然后在浏览器中打开 `http://localhost:3001`。

后端启动时：
1. `dotenv` 加载 `backend\.env` 中的 LLM 配置
2. 创建 `OpenAICompatibleProvider` 实例（指向 DeepSeek API）
3. 调用 `createApp({ llmProvider })` 创建 Express 应用
4. 静态文件从 **项目根目录** `e:\AI-TRPG-Game` serve（不是 `backend/` 子目录）
5. 监听 `3001` 端口

---

## 5. 架构设计

### 5.1 Session-as-Payload（无状态后端）

这是本项目的核心架构决策：

- **后端完全无状态**：不存数据库，不存内存。每个请求的 `req.body.session` 携带完整的 session JSON 快照。
- **请求流程**：
  1. 前端从 IndexedDB 读出 session
  2. 将 session 完整放入请求体 `{ session: {...}, ... }`
  3. 后端 `requireSession(req)` 从 `req.body.session` 提取
  4. `RequestSessionRepository` 将其包装为一个"session 实例"（`new GameSession(sessionData)`）
  5. `GameOrchestrator` 的所有方法基于此 session 操作
  6. 返回 `{ session: session.toClientJSON() }` 给前端
  7. 前端用返回的 session **覆盖**内存中的 `this.session`，并存入 IndexedDB

- **normalizeSession 过滤器**（`SessionStore.js`）：保存到 IndexedDB 时仅保留白名单字段（id, title, phase, subState, openingDone, worldSettings, player, keyCharacters, chatRecord, displayLog, locations, npcs, inventory, pendingDiceFlow, storyModeProgress 等），过滤掉 `RECOVERABLE_SUB_STATES`（LLM_STREAMING / SUMMARIZING）→ 恢复为 `AWAITING_INPUT`。

- **RequestSessionRepository**（`backend/src/persistence/RequestSessionRepository.js`）：
  - `findById(id)` → 直接返回传入的 session 对象（不做任何持久化查询）
  - `create(title)` → 创建新的 GameSession 并返回
  - `save(session)` → 空操作（不真正持久化）

### 5.2 Phase 状态机

完整的阶段流转（`PhaseManager.js`）：

```
PRE_GAME_CARD_SELECT    → SELECT_CARD_DONE
  ↓ (选了卡牌)              ↓ (没选卡牌)
PRE_GAME_ITEM_SELECT     PRE_GAME_MODE_SELECT
  ↓                          ↓
PRE_GAME_MODE_SELECT     [mode='free' → PRE_GAME_TAG_SELECT]
                           [mode='story' → PRE_GAME_SCENARIO_SELECT]
PRE_GAME_TAG_SELECT      → SELECT_TAG_DONE → WORLD_SETTING
PRE_GAME_SCENARIO_SELECT → SELECT_SCENARIO_DONE → STORY_PLAY（跳过设定阶段，直达剧情）

WORLD_SETTING            → ENTER_CHARACTER_SETTING → CHARACTER_SETTING
CHARACTER_SETTING        → ENTER_KEY_CHARACTER_SETTING → KEY_CHARACTER_SETTING
KEY_CHARACTER_SETTING    → OPEN_STORY → STORY_PLAY
STORY_PLAY               → [自由探索：用户发消息 → LLM 回应 → 循环]
```

**关键动作权限**（`canPerformAction`）：
- 每个 `GameAction` 只在特定 Phase 下允许
- `SEND_MESSAGE` 额外要求 `subState === AWAITING_INPUT`
- `isInputLocked()` 阻止在 LLM_STREAMING / DICE_PENDING / SUMMARIZING / ENDING_PENDING / RESTART_PENDING 期间输入

### 5.3 LLM 调用流程（自由模式）

1. `handleMessage(sessionId, userText)` → 推入 displayLog + chatRecord
2. `phaseManager.getFlowType(session)` 确定 FlowType（WORLD_GEN / CHARACTER_GEN / KEY_CHARACTER_GEN / STORY_OPENING / NARRATION_I 等）
3. `inputAssembler.assemble(flowType, session, { userText })` 组装 prompt
4. `_callLLMWithRetry(session, assembled, flowType)` → LLM 调用 + 最多 2 次重试（重试时追加 reminder）
5. `jsonOutputParser.parse(raw)` → 解析 LLM JSON 输出
6. `outputProcessor.process(flowType, session, parsed)` → 分支处理：
   - `NARRATIVE`：推入 chatRecord
   - `ACTIONS`（含骰子判定）：→ `_handleDiceBranch` → 前端弹出确认弹窗
   - `SETUP`（世界观/角色生成）：推入 setupHistory
7. `textRefiner.refine()` → 生成 refinedHtml（前端直接 innerHTML 渲染）
8. 检查历史长度 → `historySummarizer.checkAndRun(session)` → 可能触发摘要压缩

### 5.4 SSE 流式推送（v2.1）

三条 LLM 路由改为 SSE 流式响应：
- `POST /api/sessions/:id/message`
- `POST /api/sessions/:id/open-story`
- `POST /api/sessions/:id/dice-confirm`

事件类型：
- `event:debug` — LLM 中间状态（debug_prompt / debug_raw / parse_fail / retry_clear / system / token 统计），实时渲染到 god's eye 面板
- `event:system-message` — 骰子判定结果（在 LLM 回复前推送到对话界面）
- `event:done` — 最终结果（session + result）
- `event:error` — 异常信息

前端 `ApiClient._consumeSseStream()` 用 `ReadableStream` 逐 chunk 消费。

### 5.5 前端架构

- **单文件应用**：`index.html` + `src/main.js` + `src/ui/GameUIController.js`
- **GameUIController** 是前端核心（~2650 行），持有 `this.session`（内存最新副本）
- **SessionStore** 管理 IndexedDB 读写
- **ApiClient** 封装所有后端调用，每次调用后返回新 session 覆盖 `this.session`
- **God's Eye 面板**：实时显示 LLM 调试信息（prompt / response / token 使用 / 重试 / 解析失败等）

---

## 6. 剧情模式 v3.0 设计

### 6.1 剧本 JSON 格式（scenario_deluna_001.json）

顶层结构：
```json
{
  "scenario_id": "scenario_deluna_001",
  "title": "德鲁纳酒店",
  "version": "2.0",
  "description": "故事简介...",
  "story_tag": "henkaku",
  "tags": ["变革本", "奇幻", "..."],
  "player_character": "fixed",
  "estimated_playtime_minutes": 240,
  "world_setting": { "era": "...", "atmosphere": "...", "core_rules": [...], "fixed_locations": [...] },
  "character_card": { "name": "...", "hp": 10, "san": 50, "skills": {...} },
  "npcs": [ { "id": "npc_manwol", "name": "张满月", "role": "核心角色", ... } ],
  "initial_items": [ { "name": "...", "desc": "..." } ],
  "achievements": [ { "id": "ACH_XXX", "name": "...", "description": "..." } ],
  "nodes": { "node_01_opening": {...}, "node_02_subway": {...}, ... },
  "endings": { "end_true_snow": {...}, ... }
}
```

### 6.2 节点类型

- **`opening`**：开幕节点，提供背景介绍，无选项，渲染"继续"按钮
- **`narration`**：纯叙事节点，无选项，渲染"继续"按钮（next 推进）
- **`choice`**：选择节点，`options` 数组含 2-3 个选项（text / next / rewards / check / effect / required_items）
- **`ending`**：结局节点（由 ending 条件自动触发或 direct 指向）
- **`interrupt_ending`**：中断结局（玩家选择导致的中途坏结局，如"逃跑"）

### 6.3 节点字段说明

| 字段 | 说明 |
|------|------|
| `type` | opening / narration / choice / ending / interrupt_ending |
| `title` | 节点标题（渲染显示） |
| `location` | 地点名（用于侧边栏当前地点显示） |
| `fixed_text` | 节点核心文本（LLM 会进行环境渲染后显示为 refined_text） |
| `items_on_enter` | 进入节点时获得的道具 [{ name, desc }] |
| `npc_introductions` | 该节点新出现的 NPC 名称列表 |
| `allow_free_action` | 是否提供 D 选项（自由行动） |
| `free_action` | 自由行动配置 { target_node, max_rounds, hint, npc_present } |
| `danger_level` | safe / danger |
| `danger_check` | 危险检定 { stat, dc, success_text, fail_narration, success_next, fail_next } |
| `next` | 下一节点 ID（narration 类型自动推进） |
| `options` | choice 类型的选择数组 [{ text, next, rewards, check, effect, required_items }] |
| `achievements_on_enter` | 进入节点时自动解锁的成就 ID 列表 |
| `atmosphere` | 氛围描述（供 LLM 渲染参考） |
| `npc` | NPC 台词标签（如"张满月："） |

### 6.4 动态插曲机制

每两个固定节点之间，LLM 生成 1-3 个过渡节点（`_generateDynamicInterlude`）：
- 节点类型可以是 `narration` 或 `choice`
- choice 可以有 2-3 个分支，所有分支必须在最后一个节点汇合
- 最后一个节点的 `next` 为 `null`，表示汇合完成 → 推进到目标固定节点
- LLM 生成失败时静默回退到目标固定节点

### 6.5 自由行动（D 选项）

- 触发条件：节点 `allow_free_action: true`
- 玩家在 `max_rounds` 回合内自行输入行为（textarea）
- 每轮 LLM 生成沉浸式叙事回应
- 达到 `max_rounds` 后自动推进到 `target_node`

### 6.6 道具掉落系统

- `items_on_enter`：进入节点时获得（字符串或 { name, desc } 对象）
- `rewards.items_gained`：选择某选项后获得
- `rewards.items_lost`：选择某选项后失去
- 道具存入 `session.inventory`，侧边栏实时刷新

### 6.7 危险检定

- 节点/选项含 `danger_check` 时前端弹出遮罩弹窗
- 骰子为 D100，≤ DC（难度等级）为成功
- 成功/失败分别指向不同节点

### 6.8 NPC 好感度系统

- `progress.npcRelations`：`{ "张满月": 5, "金书生": 2 }`
- 选项的 `rewards.npc_affection`：`{ "张满月": 2 }` — 正数增加好感
- 选项的 `effect.npcs`：同样格式（引擎内部合并）
- 结局条件：`npcAffection`（≥ 某值）、`npcAffection_lt`（< 某值）

### 6.9 多结局条件

支持的条件类型：
- `flags_all`：所有 flag 都必须存在
- `flags_any`：任一 flag 存在
- `flags_none`：所有 flag 都不存在
- `npcAffection`：好感度 ≥ 指定值（键为 NPC 名，值为阈值）
- `npcAffection_lt`：好感度 < 指定值
- `items_required`：必须持有指定道具
- `guestResolvedCount_ge`：解决客人数量 ≥ 指定值
- `achievements`：必须解锁指定成就
- `hp_ge`：玩家 HP ≥ 指定值

### 6.10 剧本统计

- **44 个节点**（包括 opening、narration、choice、ending、interrupt_ending）
- **8 个结局**：
  - `end_true_snow`（真正结局：雪中告别）
  - `end_normal_park`（普通结局：公园重逢）
  - `end_normal_parting`（普通结局：各自旅程）
  - `end_bad_bound`（坏结局：千年囚笼）
  - `end_bad_soulless`（坏结局：失明之人）
  - `end_interrupt_room13`（中断结局：13号房）
  - `end_interrupt_curse`（中断结局：诅咒反噬）
  - `end_hidden_rebirth`（隐藏结局：花与萤火）
- **15 个成就**

### 6.11 storyModeProgress 结构

```js
{
  currentNodeId: "node_05_tiger",       // 当前所在固定节点 ID
  visitedNodes: ["node_01_opening", ...], // 已访问节点列表
  achievements: ["ACH_XXX", ...],         // 已解锁成就 ID 列表
  flags: { stole_seed: true, ... },       // 全局标记（影响结局条件）
  npcRelations: { "张满月": 5, "金书生": 2 },  // NPC 好感度
  guestResolvedCount: 3,                   // 已解决客人数量
  choicesHistory: [{ nodeId, optionIndex, optionText }],
  dynamicSequence: {                       // 动态插曲序列（非 null 时处于插曲中）
    nodes: [...],                          // 动态节点数组
    currentNodeIndex: 0,                   // 当前索引
    targetNodeId: "node_06_xxx",          // 序列结束后跳转的目标固定节点
    _sourceFixedId: "node_05_xxx"         // 来源固定节点
  },
  freeAction: {                            // 自由行动状态（非 null 时处于自由行动中）
    active: true,
    targetNodeId: "node_06_xxx",
    maxRounds: 3,
    currentRound: 1,
    hint: "...",
    npcPresent: ["张满月"]
  }
}
```

---

## 7. 当前进度与未完成项

### 7.1 已完成

- **StoryModeEngine**：完整的剧本加载、进度管理、动态插曲、选择处理、结局评估、自由行动
- **GameOrchestrator**：剧情模式全部方法（startStoryPlay、submitStoryChoice、submitFreeAction、submitDangerCheckResult、submitStoryDiceResult）
- **GameController**：所有剧情模式 API 路由
- **ApiClient**：所有前端 API 调用（故事开始/选择/自由行动/危险检定）
- **GameUIController**：完整的前置阶段（卡牌选择→道具选择→模式选择→标签选择/剧本选择）、剧情模式节点渲染（含结局/中断结局）、自由行动输入区、危险检定弹窗、成就面板
- **剧本**：scenario_deluna_001.json 完整 44 节点

### 7.2 未修复 Bug A

**位置**：`src/ui/GameUIController.js` 的 `_renderPreGamePhase()` 方法（约 L1738）

**问题**：`_renderPreGamePhase()` 在 `_restoreUI` 中被调用，会把故事模式（STORY_PLAY 阶段）的输入框重新显示（设为 `display: ''` 或 `'none'`），导致玩家可能误触 `_sendMessage()` 使状态错乱。

**当前代码逻辑**（L1737-1741）：
```js
const isPreGame = phase.startsWith('PRE_GAME_');
this.promptInput.style.display = isPreGame ? 'none' : '';
this.sendButton.style.display = isPreGame ? 'none' : '';
```

**应修复为**：
```js
const isPreGame = phase.startsWith('PRE_GAME_');
this.promptInput.style.display = (phase === 'STORY_PLAY' || isPreGame) ? 'none' : '';
this.sendButton.style.display = (phase === 'STORY_PLAY' || isPreGame) ? 'none' : '';
```

注意 `_updateUI()` 中也有类似的逻辑（L1116-1121），但 `_renderPreGamePhase` 在 `_restoreUI` 中先调用，其副作用会覆盖 `_updateUI` 的隐藏效果。

### 7.3 已修复的 Bug

- **Bug B**：opening 类型节点无按钮 → 已修复：`_renderStoryNode` 现在对 opening/narration/null 类型都渲染"继续"按钮
- **Bug C**：interrupt_ending 不显示结局画面 → 已修复：`_renderStoryNode` 现在检测 `node.type === 'interrupt_ending'`
- **Bug D**：`_gotoTarget` 缺 isEnding → 已修复：返回时正确设置 `isEnding: targetNode.type === 'ending' || targetNode.type === 'interrupt_ending'`

### 7.4 前端缓存注意事项

- 前端 JS 修改后需 **Ctrl+F5** 强制刷新（浏览器可能缓存静态文件）
- 如果 JS 变化不生效，检查 Network 面板确认 JS 文件未走 304 缓存

---

## 8. 关键代码约定

### 8.1 前端

- `this.session` 是 **内存中的最新 session 副本**，每次 API 调用后立即用返回值覆盖
- `_persistSession()` 调用 `sessionStore.saveSession(this.session)` 存入 IndexedDB（内部走 normalizeSession 过滤）
- `_isInputBlocked()` 检查两个条件：`this.inputLocked`（前端锁）和 `this.session?.subState !== 'AWAITING_INPUT'`（后端锁）
- 选项按钮（A/B/C/D）通过 `optionBuffer` 驱动，仅在 `STORY_PLAY` 阶段显示

### 8.2 后端

- 所有方法都是无状态的，从 `this.getSession(sessionId)` 获取 session → 操作 → `this.repository.save(session)` 保存
- 操作完成后返回 `session.toClientJSON()`（恢复 transient 状态：LLM_STREAMING → AWAITING_INPUT，清理 pendingDiceFlow）

### 8.3 剧情模式渲染链

1. 后端 `submitStoryChoice` / `startStoryPlay` 返回 `{ session, scenario, story_result, allAchievements }`
2. 前端 `_renderStoryNode(storyResult)` 根据 `node.type` 渲染：
   - `opening` / `narration`：渲染标题 + 正文（refined_text） + "继续"按钮
   - `choice`：渲染标题 + 正文 + 选项按钮 + 自由行动按钮
   - `ending` / `interrupt_ending`：渲染标题 + 正文 + 结局信息 + "全剧终"
3. `_renderAchievementPanel(allAchievements)` 在侧边栏渲染成就列表

### 8.4 节点文本渲染

- 后端 `_refineStoryNodeText()` 调用 LLM 对 fixed_text 进行环境描写和氛围渲染
- 结果存入 `node.refined_text`（已 escape HTML + \n→`<br>`）
- 动态节点不经过 `_refineStoryNodeText`，直接 escape + \n→`<br>`
- 如果 LLM 调用失败，回退到原始 fixed_text（escape + \n→`<br>`）

---

## 9. 如何添加新剧本

### 9.1 步骤

1. 在 `data/scenarios/` 下创建新 JSON 文件（如 `scenario_my_story_001.json`）
2. 遵循现有剧本格式（参考 `scenario_deluna_001.json`）
3. 确保 `scenario_id` 唯一
4. 后端无需修改代码，`StoryModeEngine.listScenarios()` 自动扫描目录
5. 前端选择剧本列表自动加载

### 9.2 JSON 格式完整字段说明

```jsonc
{
  "scenario_id": "唯一 ID，如 scenario_xxx_001",
  "title": "剧本标题",
  "version": "版本号（字符串）",
  "description": "简短描述（显示在剧本列表）",
  "story_tag": "henkaku 或 honkaku",
  "tags": ["标签数组"],
  "player_character": "fixed（固定角色）或 custom（自定义）",
  "estimated_playtime_minutes": 预计游戏时长（分钟）,

  "world_setting": {
    "era": "时代背景",
    "atmosphere": "氛围描述",
    "core_rules": ["世界观核心规则"],
    "fixed_locations": [
      { "id": "唯一地点 ID", "name": "地点名", "description": "描述" }
    ]
  },

  "character_card": {
    "name": "角色名",
    "hp": 10, "san": 50, "maxHp": 10, "maxSan": 50,
    "skills": { "技能名": 点数 }
    // 可选：age, occupation, background, personality
  },

  "npcs": [
    { "id": "如 npc_manwol", "name": "张满月", "role": "核心角色",
      "hp": null, "san": null, "maxHp": null, "maxSan": null
      // 可选：age, occupation, personality, background
    }
  ],

  "initial_items": [
    { "name": "道具名", "desc": "描述" }
  ],

  "achievements": [
    { "id": "ACH_XXX", "name": "成就名", "description": "描述" }
  ],

  "nodes": {
    "node_01_xxx": {
      "type": "opening|narration|choice|ending|interrupt_ending",
      "title": "节点标题",
      "location": "地点名（对应 world_setting.fixed_locations 的 id）",
      "atmosphere": "氛围描述",
      "fixed_text": "核心文本（LLM 会渲染）",
      "items_on_enter": [{ "name": "道具名", "desc": "描述" }],
      "npc_introductions": ["新出现的 NPC 名"],
      "allow_free_action": true/false,
      "free_action": { "target_node": "目标节点ID", "max_rounds": 3, "hint": "提示", "npc_present": ["在场NPC"] },
      "danger_level": "safe|danger",
      "danger_check": { "stat": "意志", "dc": 50, "success_text": "...", "fail_narration": "...", "success_next": "...", "fail_next": "..." },
      "next": "下一节点ID（narration/opening 类型）",
      "options": [  // 仅 choice 类型
        {
          "text": "选项文本",
          "next": "下一节点ID",
          "hint": "提示文本（可选）",
          "rewards": {
            "items_gained": ["道具名"],
            "items_lost": ["道具名"],
            "npc_affection": { "NPC名": 数值 },
            "flags": { "flag名": true }
          },
          "effect": {  // 与 rewards 类似，引擎内部合并
            "npcs": { "NPC名": 数值 },
            "flags": { "flag名": true },
            "guestResolved": true
          },
          "check": {  // 技能检定（可选）
            "stat": "意志", "dc": 50,
            "success_next": "...", "fail_next": "..."
          },
          "required_items": ["需要的道具名"]  // 选择前检查
        }
      ],
      "achievements_on_enter": ["ACH_XXX"]  // 进入时自动解锁
    }
  },

  "endings": {
    "end_xxx": {
      "type": "true_ending|normal_ending|bad_ending|interrupt_ending|hidden_ending",
      "title": "结局标题",
      "auto_trigger": true,  // 是否自动触发（true=条件满足时自动出结局）
      "description": "结局描述文本",
      "conditions": {  // 仅 auto_trigger: true 时需要
        "flags_all": ["flag1", "flag2"],       // 必须全部满足
        "flags_any": ["flag1"],                 // 至少一个满足
        "flags_none": ["flag1"],                // 一个都不能有
        "npcAffection": { "NPC名": 阈值 },      // 好感度 >= 阈值
        "npcAffection_lt": { "NPC名": 阈值 },   // 好感度 < 阈值
        "items_required": ["道具名"],           // 必须持有
        "guestResolvedCount_ge": 数量,          // 解决客人 >= 数量
        "achievements": ["ACH_XXX"],            // 必须解锁
        "hp_ge": 数值                           // HP >= 数值
      }
      // 或 "trigger": "node_xxx" 用于 interrupt_ending 直接绑定节点
    }
  }
}
```

---

## 10. 注意事项

### 10.1 ESM 模块

- 后端是 ESM 模块（`package.json` 中 `"type": "module"`）
- 所有 `import` 必须写完整路径，**包括 `.js` 后缀**：
  ```js
  import { Phase } from '../domain/enums.js';  // 正确
  import { Phase } from '../domain/enums';      // 错误
  ```
- 使用 `fileURLToPath(import.meta.url)` 获取 `__dirname`

### 10.2 Express 5 路由

- Express 5 的通配符语法是 `/*subpath`（**不是** Express 4 的 `/:subpath*`）
- 例如：`app.get('/src/*subpath', ...)` → `req.params.subpath` 获取余下路径

### 10.3 静态文件服务

- 前端静态文件（`index.html`、`src/*.js`、`data/*.json`）从 **项目根目录** `e:\AI-TRPG-Game` serve
- 不是从 `backend/` 子目录
- MIME 类型手动映射（`.js` → `application/javascript; charset=utf-8` 等）

### 10.4 API 路由

- 所有 API 路由挂载在 `/api` 前缀下：`app.use('/api', createGameController({ llmProvider }))`
- 完整示例：`POST /api/sessions/:id/message`
- 大部分路由要求 `req.body.session` 携带完整 session

### 10.5 DeepSeek API 配置

- 环境变量在 `backend\.env`：
  ```
  LLM_API_KEY=sk-xxx
  LLM_BASE_URL=https://api.deepseek.com
  LLM_MODEL=deepseek-v4-pro
  LLM_THINKING_TYPE=enabled
  ```
- `LLM_THINKING_TYPE=enabled` 启用 DeepSeek 思考模式（reasoning_effort）
- 思考模式下 `reasoning_content` 必须在后续轮次中**回传**，否则 API 400
- 后端在 chatRecord 条目的 `reasoningContent` 字段中保存，`ConversationHistoryBuilder` 组装时回传

### 10.6 IndexedDB

- 数据库名：`ai-trpg-game`，v1
- Object store：`sessions`，keyPath: `id`，索引 `updatedAt`
- 当前 session ID 同时写入 `localStorage` 键 `ai-trpg-current-session-id`
- URL hash（`#session-id`）用于直接定位 session

### 10.7 前端消息渲染

- 新格式：后端 TextRefiner 生成的 HTML（以 `<div class="kp-block">` 开头）→ 直接 innerHTML
- 旧格式兼容：raw JSON/XML → `renderBotContent()` 解析 → innerHTML（`GameUIController.js` L12-65）
- 不应该新增走旧格式路径的消息

### 10.8 骰子确认弹窗（A/B 弹窗）

- 前端 `_classifyActions(actions)` 将 actions 分为 P（player 触发的 skill_check）、S（sancheck）、O（其他）
- P ≥ 1：A 弹窗（列出 player skill_check 详情 + 取消/确定）
- P = 0 且 S+O ≥ 1：B 弹窗（显示将被执行的判定摘要 + 仅确定）
- 有 sancheck 时 A→B 二次确认（`DIALOG_A_CONFIRM → DIALOG_B_SANCHECK_CONFIRM → DIALOG_EXECUTING`）

### 10.9 结局流程（自由模式）

1. HP 或 SAN 归零 → `_triggerEnding` 触发
2. `ENDING_PENDING` 状态 → LLM 生成结局文本
3. `RESTART_PENDING` 状态 → 前端弹出"是否重新开始"面板
4. 用户点"是" → `restartStory` → 保留世界观和角色设定，清空 chatRecord/displayLog，重新发送缓存的开幕

### 10.10 自由模式中角色创建跳过的快捷路径

- 如果用户在前置阶段选了人物卡牌（`chosenCard`），`enterWorldFromPre` 会自动将卡牌数据注入 `session.player`，跳过角色创建阶段
- 如果用户选了道具卡牌（`chosenItems`），道具会自动注入 `session.inventory`

### 10.11 LLM 重试与容错

- 最多 3 次尝试（1 原调用 + 2 次带 reminder 的重试）
- 3 次均失败 → `_applyRawFallback`：将 raw 输出直接显示
- 重试时在 user message 末尾追加 JSON 格式提醒
- 思考模式下不降级到非思考模式（避免 API 400 冲突）
- 第 2 次重试用更强的 reminder（提到"上一次响应未通过解析"）

### 10.12 前端并发注意

- 自由行动推进到 target node 时，`_submitFreeAction` 会再次调用 `submitStoryChoice(null)`
- 此时 `progress.freeAction` 已被 `completeFreeAction` 清空，`processChoice(null)` 会走 `_advanceNode(scenario, progress, nextId)` 到 target node

---

## 附：API 路由完整清单

### 前置阶段
| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/cards/characters` | 获取人物卡牌列表 |
| GET | `/api/cards/items` | 获取道具卡牌列表 |
| POST | `/api/sessions/:id/select-card` | 选择/跳过人物卡牌 |
| POST | `/api/sessions/:id/select-items` | 选择道具卡牌 |
| POST | `/api/sessions/:id/select-mode` | 选择游戏模式 |
| POST | `/api/sessions/:id/select-tag` | 选择世界观标签 |
| POST | `/api/sessions/:id/enter-world-from-pre` | 从前置阶段进入世界观设定 |

### 剧情模式
| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/scenarios` | 获取剧本列表 |
| POST | `/api/sessions/:id/select-scenario` | 选择剧本 |
| POST | `/api/sessions/:id/story-start` | 开始/恢复剧情 |
| POST | `/api/sessions/:id/story-choice` | 提交剧情选项 |
| POST | `/api/sessions/:id/story-free-action` | 提交自由行动 |
| POST | `/api/sessions/:id/story-danger-check` | 提交危险检定结果 |

### 自由模式
| 方法 | 路径 | 说明 |
|------|------|------|
| POST | `/api/sessions` | 创建新会话 |
| POST | `/api/sessions/:id/enter-world` | 进入世界观设定 |
| POST | `/api/sessions/:id/save-world` | 保存世界观 |
| POST | `/api/sessions/:id/enter-character` | 进入人物设定 |
| POST | `/api/sessions/:id/save-character` | 保存玩家设定 |
| PATCH | `/api/sessions/:id/player` | 手动更新玩家设定 |
| POST | `/api/sessions/:id/enter-key-character` | 进入关键角色设定 |
| POST | `/api/sessions/:id/save-key-character` | 保存关键角色 |
| POST | `/api/sessions/:id/invite-next-key-character` | 邀请下一位关键角色 |
| POST | `/api/sessions/:id/open-story-confirm` | 获取开幕确认信息 |
| POST | `/api/sessions/:id/open-story` | 开幕（SSE） |
| POST | `/api/sessions/:id/message` | 发送消息（SSE） |
| POST | `/api/sessions/:id/dice-confirm` | 确认掷骰（SSE） |
| POST | `/api/sessions/:id/dice-cancel` | 取消掷骰 |
| POST | `/api/sessions/:id/restart-story` | 重启故事 |

### 实体 CRUD
| 方法 | 路径 | 说明 |
|------|------|------|
| PATCH | `/api/sessions/:id/world-settings` | 更新世界观 |
| PATCH/DELETE | `/api/sessions/:id/locations[/:index]` | 地点 |
| PATCH/DELETE | `/api/sessions/:id/npcs[/:index]` | NPC |
| PATCH/DELETE | `/api/sessions/:id/items[/:index]` | 物品 |
| PATCH/DELETE | `/api/sessions/:id/key-characters[/:index]` | 关键角色 |

### 其他
| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/health` | 健康检查 |
| GET | `/*`（静态文件） | 前端静态资源 |
