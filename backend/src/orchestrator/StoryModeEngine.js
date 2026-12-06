import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { SubState } from '../domain/enums.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCENARIOS_DIR = path.join(__dirname, '..', '..', '..', 'data', 'scenarios');

export class StoryModeEngine {
  /** 获取所有可用剧本概览 */
  listScenarios() {
    if (!fs.existsSync(SCENARIOS_DIR)) return [];
    const files = fs.readdirSync(SCENARIOS_DIR).filter(f => f.endsWith('.json'));
    return files.map(f => {
      const raw = fs.readFileSync(path.join(SCENARIOS_DIR, f), 'utf-8');
      try {
        const s = JSON.parse(raw);
        return {
          scenario_id: s.scenario_id,
          title: s.title,
          description: s.description,
          tags: s.tags,
          estimated_playtime_minutes: s.estimated_playtime_minutes,
          endings_count: Object.keys(s.endings || {}).length,
          achievements_count: Array.isArray(s.achievements) ? s.achievements.length : Object.keys(s.achievements || {}).length,
        };
      } catch {
        return null;
      }
    }).filter(Boolean);
  }

  /** 加载指定剧本 */
  loadScenario(scenarioId) {
    const filePath = path.join(SCENARIOS_DIR, `${scenarioId}.json`);
    if (!fs.existsSync(filePath)) throw new Error(`剧本 ${scenarioId} 不存在`);
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw);
  }

  /** 初始化剧本状态到 session */
  initStoryProgress(session) {
    session.storyModeProgress = {
      currentNodeId: null,
      visitedNodes: [],
      achievements: [],
      flags: {},
      npcRelations: {},     // { npcId: affectionValue }
      guestResolvedCount: 0,
      choicesHistory: [],   // [{ nodeId, optionIndex, optionText }]
      dynamicSequence: null,   // { nodes: [...], currentNodeIndex: 0, targetNodeId: '...' }
    };
  }

  /** 注入动态插曲节点序列 */
  setDynamicSequence(progress, nodes, targetNodeId) {
    progress.dynamicSequence = {
      nodes,
      currentNodeIndex: 0,
      targetNodeId,
    };
  }

  /** 获取节点的下一步 */
  getNextNodeId(scenario, currentNodeId, option) {
    const node = scenario.nodes[currentNodeId];
    if (!node) return null;

    // 如果 option 有 next 字段直接用
    if (option?.next) return option.next;

    // 如果 option 有 check 字段，需要外部判定后传入 success/fail
    if (option?.check && option.check.success_next && option.check.fail_next) {
      // 此处只返回结构，不实际判定
      return { needsCheck: true, check: option.check };
    }

    return null;
  }

  /** 恢复当前节点（用于 session 恢复，不重置进度） */
  resumeStory(scenario, progress) {
    const nodeId = progress.currentNodeId;
    if (!nodeId) return null;
    const node = scenario.nodes[nodeId];
    return node ? { nodeId, node } : null;
  }

  /** 开始剧本：返回开幕节点 */
  startStory(scenario, progress) {
    // 找到开幕节点（按优先级：node_opening > node_01_opening > node_01 > 第一个 narration 节点）
    const openingId = scenario.opening_node
      || (scenario.nodes['node_opening'] && 'node_opening')
      || (scenario.nodes['node_01_opening'] && 'node_01_opening')
      || (scenario.nodes['node_01'] && 'node_01')
      || Object.keys(scenario.nodes).find(k => {
          const n = scenario.nodes[k];
          return n && (n.type === 'narration' || n.type === 'opening');
        })
      || Object.keys(scenario.nodes)[0];
    progress.currentNodeId = openingId;
    progress.visitedNodes.push(openingId);

    const node = scenario.nodes[openingId];
    const startNewlyUnlocked = this._checkAchievements(scenario, progress, openingId);

    return {
      nodeId: openingId,
      node,
      session: null, // 由调用方填充
      newlyUnlockedAchievements: startNewlyUnlocked,
    };
  }

  /** 处理玩家选择，返回下一节点 */
  processChoice(scenario, progress, optionIndexOrText) {
    // ── 动态序列模式 ──
    if (progress.dynamicSequence) {
      return this._processDynamicStep(progress, optionIndexOrText);
    }

    const currentNodeId = progress.currentNodeId;
    const node = scenario.nodes[currentNodeId];
    if (!node) throw new Error(`节点 ${currentNodeId} 不存在`);

    if (node.type === 'ending') {
      return { isEnding: true, node };
    }

    // 找到对应的选项
    let chosenOption;
    if (node.type === 'choice') {
      const options = node.options || [];
      if (typeof optionIndexOrText === 'number') {
        chosenOption = options[optionIndexOrText];
      } else {
        chosenOption = options.find(o => o.text === optionIndexOrText);
      }
    }

    if (!chosenOption) {
      // 如果是选择节点但没有指明选项 → 报错
      if (node.type === 'choice') {
        throw new Error('请选择一个选项');
      }
      // 没有选项 → 直接用 node.next / node.fixed_next
      return this._advanceNode(scenario, progress, this._getNext(node));
    }

    // 记录选择历史
    progress.choicesHistory.push({
      nodeId: currentNodeId,
      optionIndex: typeof optionIndexOrText === 'number' ? optionIndexOrText : -1,
      optionText: chosenOption.text,
    });

    // 处理效果
    if (chosenOption.effect?.npcs) {
      for (const [npcId, delta] of Object.entries(chosenOption.effect.npcs)) {
        progress.npcRelations[npcId] = (progress.npcRelations[npcId] || 0) + delta;
      }
    }
    if (chosenOption.effect?.flags) {
      Object.assign(progress.flags, chosenOption.effect.flags);
    }
    if (chosenOption.effect?.guestResolved) {
      progress.guestResolvedCount++;
    }

    // 处理 rewards（npc_affection 和 flags，引擎只处理 progress 内的数据）
    if (chosenOption.rewards?.npc_affection) {
      for (const [npcId, delta] of Object.entries(chosenOption.rewards.npc_affection)) {
        progress.npcRelations[npcId] = (progress.npcRelations[npcId] || 0) + delta;
      }
    }
    if (chosenOption.rewards?.flags) {
      Object.assign(progress.flags, chosenOption.rewards.flags);
    }

    // 收集本次选择获得的物品（用于成就检查）
    const itemsGained = chosenOption.rewards?.items_gained || [];

    // 处理技能检定
    if (chosenOption.check) {
      return {
        needsDiceCheck: true,
        check: chosenOption.check,
        onSuccess: chosenOption.onSuccess || chosenOption.check.success_next,
        onFail: chosenOption.onFail || chosenOption.check.fail_next,
        option: chosenOption,
        itemsGained,
      };
    }

    // 检查成就（on_choice + on_item + on_flag + on_affection + on_guests + on_enter）
    const achContext = {
      onChoiceAchievements: chosenOption.rewards?.achievements || [],
      itemsGained,
      nodeId: currentNodeId,
    };
    const newlyUnlocked = this._checkAchievements(scenario, progress, currentNodeId, achContext);

    const result = this._advanceNode(scenario, progress, chosenOption.next);
    // 合并两次成就检查的结果（processChoice 检查当前节点的 on_choice/on_item/on_flag，
    // _advanceNode 检查下一节点的 on_enter），不能覆盖
    result.newlyUnlockedAchievements = [...new Set([...newlyUnlocked, ...(result.newlyUnlockedAchievements || [])])];
    result.itemsGained = itemsGained;
    return result;
  }

  /** 带技能检定结果的推进 */
  processDiceResult(scenario, progress, checkResult, onSuccessNext, onFailNext) {
    const nextId = checkResult.success ? onSuccessNext : onFailNext;
    return this._advanceNode(scenario, progress, nextId);
  }

  /** 内部：按 nodeId 推进 */
  _advanceNode(scenario, progress, nextId) {
    if (!nextId) {
      // 无下一节点 → 检查是否到达结局
      return { isEnding: true, endingId: null, newlyUnlockedAchievements: [] };
    }

    // 检查是否是结局
    if (scenario.endings && scenario.endings[nextId]) {
      progress.currentNodeId = nextId;
      progress.visitedNodes.push(nextId);
      const ending = scenario.endings[nextId];
      const endingNewlyUnlocked = this._checkAchievements(scenario, progress, nextId);
      return { isEnding: true, endingId: nextId, ending, newlyUnlockedAchievements: endingNewlyUnlocked };
    }

    const node = scenario.nodes[nextId];
    if (!node) {
      // 可能直接指向节点ID
      progress.currentNodeId = nextId;
      progress.visitedNodes.push(nextId);
      const fallbackNewlyUnlocked = this._checkAchievements(scenario, progress, nextId);
      const fallbackNode = scenario.nodes[nextId] || null;
      return {
        nodeId: nextId,
        node: fallbackNode,
        endingId: null,
        items_on_enter: fallbackNode?.items_on_enter || null,
        npc_introductions: fallbackNode?.npc_introductions || null,
        danger_check: fallbackNode?.danger_check || null,
        newlyUnlockedAchievements: fallbackNewlyUnlocked,
      };
    }

    progress.currentNodeId = nextId;
    progress.visitedNodes.push(nextId);
    const advanceNewlyUnlocked = this._checkAchievements(scenario, progress, nextId);

    return {
      nodeId: nextId,
      node,
      endingId: null,
      items_on_enter: node.items_on_enter || null,
      npc_introductions: node.npc_introductions || null,
      danger_check: node.danger_check || null,
      newlyUnlockedAchievements: advanceNewlyUnlocked,
    };
  }

  /** 处理动态序列中的步进 */
  _processDynamicStep(progress, optionIndexOrText) {
    const ds = progress.dynamicSequence;
    const nodes = ds.nodes;
    let currentIdx = ds.currentNodeIndex;

    if (currentIdx >= nodes.length) {
      // 序列耗尽，跳转到目标节点
      progress.dynamicSequence = null;
      return { _gotoTarget: true, targetNodeId: ds.targetNodeId };
    }

    const node = nodes[currentIdx];

    // 如果是选择节点且指定了选项
    if (node.type === 'choice') {
      const options = node.options || [];
      let chosenOption;
      if (typeof optionIndexOrText === 'number') {
        chosenOption = options[optionIndexOrText];
      } else if (optionIndexOrText != null) {
        chosenOption = options.find(o => o.text === optionIndexOrText);
      }

      if (!chosenOption) {
        // 还没选 → 返回当前节点让用户选
        //   （注意：如果 optionIndexOrText 为 null 且是选择节点 → 这是"叙事延续"的调用方式
        //    这意味着前端点了"继续"但这是个选择节点 —— 不对，前端应该在非选择节点才显示"继续"按钮）
        //   兜底：返回错误
        throw new Error('请选择一个选项');
      }

      const nextIdx = chosenOption.next;
      if (nextIdx == null || nextIdx < 0 || nextIdx >= nodes.length) {
        // option.next 指向 null 或越界 → 序列结束
        progress.dynamicSequence = null;
        return { _gotoTarget: true, targetNodeId: ds.targetNodeId };
      }

      // 推进到选择的下一节点
      ds.currentNodeIndex = nextIdx;
      const nextNode = nodes[nextIdx];

      // 如果下一个节点是 narration 且无选项，自动跳过（直接推进到更下一个）
      // 当前先不改，让用户自己点继续

      return {
        nodeId: `dynamic_${nextIdx}`,
        node: { ...nextNode, _dynamic: true },
      };
    }

    // narration 节点 → 推进到下一个（支持显式 next 用于分支跳转）
    let nextIdx = node.next;           // 显式 next 优先级最高
    if (nextIdx == null || nextIdx < 0) {
      nextIdx = currentIdx + 1;         // 默认线性前进
    }
    if (nextIdx >= nodes.length) {
      progress.dynamicSequence = null;
      return { _gotoTarget: true, targetNodeId: ds.targetNodeId };
    }

    ds.currentNodeIndex = nextIdx;
    const nextNode = nodes[nextIdx];

    return {
      nodeId: `dynamic_${nextIdx}`,
      node: { ...nextNode, _dynamic: true },
    };
  }

  /** 获取节点的 next（兼容 fixed_next / next） */
  _getNext(node) {
    return node.next || node.fixed_next || null;
  }

  /** 获取节点文本（兼容 fixed_text / text） */
  _getText(node) {
    return node.text || node.fixed_text || '';
  }

  /** 检查并解锁成就（支持6种触发类型） */
  _checkAchievements(scenario, progress, nodeId, context = {}) {
    const newlyUnlocked = [];
    const achievementsDef = scenario.achievements || {};
    
    // on_enter：进入节点时触发
    const node = scenario.nodes[nodeId] || scenario.endings?.[nodeId];
    if (node?.achievements_on_enter) {
      for (const achId of node.achievements_on_enter) {
        if (!progress.achievements.includes(achId)) {
          progress.achievements.push(achId);
          newlyUnlocked.push(achId);
        }
      }
    }

    // on_choice：选择特定选项时触发
    if (context.onChoiceAchievements) {
      for (const achId of context.onChoiceAchievements) {
        if (!progress.achievements.includes(achId)) {
          progress.achievements.push(achId);
          newlyUnlocked.push(achId);
        }
      }
    }

    // 检查所有成就定义中其他触发类型
    for (const [achId, ach] of Object.entries(achievementsDef)) {
      if (progress.achievements.includes(achId)) continue;
      const trigger = ach.trigger;
      if (!trigger) continue;

      let matched = false;
      switch (trigger.type) {
        case 'on_enter':
          // 进入特定节点时触发（trigger.node 指向目标节点ID）
          if (trigger.node && trigger.node === nodeId) {
            matched = true;
          }
          break;
        case 'on_choice':
          // 选择特定选项时触发（通过 context.optionText 或 context.nodeId 匹配）
          if (context.nodeId && trigger.node === context.nodeId) {
            matched = true;
          }
          break;
        case 'on_item':
          // 获得特定道具时触发
          if (context.itemsGained && context.itemsGained.includes(trigger.item)) {
            matched = true;
          }
          break;
        case 'on_flag':
          // 达成特定flag时触发
          if (progress.flags[trigger.flag] !== undefined) {
            if (trigger.value === undefined || progress.flags[trigger.flag] === trigger.value) {
              matched = true;
            }
          }
          break;
        case 'on_affection':
          // 好感度达到阈值时触发
          if (trigger.npc) {
            const current = progress.npcRelations[trigger.npc] || 0;
            if (current >= (trigger.min || 0)) {
              matched = true;
            }
          }
          break;
        case 'on_guests':
          // 送魂数量达到阈值时触发
          if (progress.guestResolvedCount >= (trigger.min || 0)) {
            matched = true;
          }
          break;
      }
      if (matched) {
        progress.achievements.push(achId);
        newlyUnlocked.push(achId);
      }
    }

    return newlyUnlocked;
  }

  /** 评估所有结局条件，返回应触发的结局 */
  evaluateEndingConditions(scenario, progress, { items = [], playerHp = null } = {}) {
    const endings = scenario.endings || {};
    for (const [endingId, ending] of Object.entries(endings)) {
      if (ending.auto_trigger && this._checkEndingCondition(ending.conditions, progress, { items, playerHp })) {
        return { endingId, ending };
      }
    }
    return null;
  }

  _checkEndingCondition(conditions, progress, { items = [], playerHp = null } = {}) {
    if (!conditions) return true;
    for (const [key, req] of Object.entries(conditions)) {
      if (key === 'flags_all') {
        for (const f of (req || [])) {
          if (!progress.flags[f]) return false;
        }
      } else if (key === 'flags_any') {
        const has = (req || []).some(f => progress.flags[f]);
        if (!has) return false;
      } else if (key === 'flags_none') {
        const any = (req || []).some(f => progress.flags[f]);
        if (any) return false;
      } else if (key === 'achievements') {
        for (const a of (req || [])) {
          if (!progress.achievements.includes(a)) return false;
        }
      } else if (key === 'guestResolvedCount') {
        if (progress.guestResolvedCount < req) return false;
      } else if (key === 'guestResolvedCount_ge') {
        if ((progress.guestResolvedCount || 0) < req) return false;
      } else if (key === 'npcAffection') {
        for (const [npcId, min] of Object.entries(req)) {
          if ((progress.npcRelations[npcId] || 0) < min) return false;
        }
      } else if (key === 'npcAffection_lt') {
        for (const [npcId, max] of Object.entries(req)) {
          if ((progress.npcRelations[npcId] || 0) >= max) return false;
        }
      } else if (key === 'items_required') {
        for (const itemName of (req || [])) {
          if (!items.includes(itemName)) return false;
        }
      } else if (key === 'hp_ge') {
        if (playerHp == null || playerHp < req) return false;
      }
    }
    return true;
  }

  /** 初始化自由行动状态 */
  initFreeAction(progress, freeActionConfig) {
    progress.freeAction = {
      active: true,
      targetNodeId: freeActionConfig.target_node,
      maxRounds: freeActionConfig.max_rounds || 3,
      currentRound: 0,
      hint: freeActionConfig.hint || '',
      npcPresent: freeActionConfig.npc_present || [],
    };
  }

  /** 处理自由行动回合推进，返回是否应继续剧情 */
  processFreeActionRound(progress) {
    const fa = progress.freeAction;
    if (!fa) return { proceed: false, error: 'no free action active' };

    fa.currentRound++;
    if (fa.currentRound >= fa.maxRounds) {
      return { proceed: true, targetNodeId: fa.targetNodeId };
    }
    return { proceed: false };
  }

  /** 清除自由行动状态 */
  completeFreeAction(progress) {
    progress.freeAction = null;
  }
}

export const storyModeEngine = new StoryModeEngine();
