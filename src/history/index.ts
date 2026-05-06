// ── @chronoai/toolkit — HistoryFeature ─────────────────────────────────────────
//
// 从多条时间轴收集历史帧，按时间顺序组装为 { role, content }[] 消息数组。
// 不包含 LLM 调用逻辑，仅做数据收集与角色映射。
//
// 用法：
//   import { HistoryFeature } from '@chronoai/toolkit/history';
//
//   agent.use(HistoryFeature, {
//     sources: [
//       { timeline: 'my::question', role: 'user' },
//       { timeline: 'my::answer',   role: 'assistant' },
//     ],
//   });

import {
  defineFeature,
  useTimeline,
  reactionFrame,
} from '@chronoai/core';
import type { AutoContext, TimelineFrame, TimelineRef } from '@chronoai/core';

// ─── 公共类型 ─────────────────────────────────────────────────────────────────

export interface HistoryMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface HistorySource {
  /** 时间轴名称（支持跨 Feature 全限定名，如 'chat::user-input'） */
  timeline: string;
  /** 该时间轴帧值映射到的角色 */
  role: 'system' | 'user' | 'assistant';
}

export interface HistoryFeatureConfig {
  /** 数据源列表，每个声明一条时间轴及其对应角色 */
  sources: HistorySource[];
  /**
   * 快照策略：控制组装后的 history 数组如何存储。
   * - `'latest'`（默认）：只保留最新一份（maxFrames: 1），节省内存
   * - `'all'`：每个时间点都保留完整快照，便于审计/调试
   */
  snapshot?: 'latest' | 'all';
}

// ─── Feature 定义 ────────────────────────────────────────────────────────────

export const HistoryFeature = defineFeature<HistoryFeatureConfig>(
  'history',
  (config) => {
    // 1. 引用所有数据源时间轴，构建 triggers
    const triggers: Record<string, TimelineRef<string>> = {};
    const select: string[] = [];
    const mapFns: Record<string, (v: string) => HistoryMessage> = {};

    config.sources.forEach((source, i) => {
      const ref = useTimeline<string>(source.timeline);
      triggers[`src${i}`] = ref;
      select.push(ref.name);
      mapFns[ref.name] = (v: string) => ({
        role: source.role,
        content: v,
      });
    });

    // 2. 声明输出时间轴：history::messages
    const snapshotMode = config.snapshot ?? 'latest';

    useTimeline<HistoryMessage[]>({
      name: 'messages',
      retain: 0,
      fill: reactionFrame<HistoryMessage[], any>({
        triggers,
        maxFrames: snapshotMode === 'latest' ? 1 : undefined,
        compute(ctx: AutoContext) {
          // 取所有触发源中最大的 requestIndex
          let currentIndex = 0;
          for (const key of Object.keys(triggers)) {
            const frame = (ctx as unknown as Record<string, TimelineFrame<string> | null>)[key];
            if (frame && frame.requestIndex > currentIndex) {
              currentIndex = frame.requestIndex;
            }
          }

          if (currentIndex === 0) return undefined;

          return ctx.collect<HistoryMessage>({
            select,
            from: 1,
            to: { request: currentIndex },
            map: mapFns,
          });
        },
      }),
    });
  },
);
