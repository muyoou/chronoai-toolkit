// ── @chronoai/toolkit — OutputFormatFeature ─────────────────────────────────────
//
// 统一 AI 输出格式提示词拼装，分为两个独立收集区域：
//   1. 输出指导（output-guide）：格式要求、字段说明、约束规则
//   2. 输出示例（output-example）：完整的输出示例
//
// 其他 Feature 分别通过 tag 'output-guide' 和 'output-example' 注册片段，
// 本 Feature 自动收集并注入 system prompt。各 Feature 自行负责片段内容
// 及格式（如 JSON 的 {} 包裹），本 Feature 不添加任何格式包裹。
//
// 用法：
//   import { OutputFormatFeature } from '@chronoai/toolkit/output-format';
//
//   agent.use(OutputFormatFeature);
//
//   // 其他 Feature 中注册输出字段指导：
//   usePromptFragment('output-guide.answer', {
//     tags: ['output-guide'],
//     priority: 50,
//     content: '- `answer`（必填，string）：最终回答内容',
//   });
//
//   // 注册输出示例（含格式包裹由注册方自行决定）：
//   usePromptFragment('output-example.body', {
//     tags: ['output-example'],
//     priority: 50,
//     content: '{ "answer": "你好！" }',
//   });

import {
  defineFeature,
  useTimeline,
  usePromptFragment,
} from '@chronoai/core';

// ─── 公共类型 ─────────────────────────────────────────────────────────────────

/** OutputFormatFeature 配置 */
export interface OutputFormatConfig {
  /** 格式提示词在 system prompt 中的优先级（越低越靠后），默认 10 */
  priority?: number;
  /** 额外的全局格式约束（追加到指导区域尾部） */
  extraRules?: string[];
  /** 自定义输出指导区域的前缀标题，默认 '## 输出格式要求' */
  guidePrefix?: string;
  /** 自定义输出示例区域的前缀标题，默认 '## 输出示例' */
  examplePrefix?: string;
  /** 是否将输出指导注入到 system prompt，默认 true */
  injectGuide?: boolean;
  /** 是否将输出示例注入到 system prompt，默认 true */
  injectExample?: boolean;
}

// ─── Feature 定义 ────────────────────────────────────────────────────────────

export const OutputFormatFeature = defineFeature<OutputFormatConfig>(
  'output-format',
  (config) => {
    const basePriority = config.priority ?? 10;

    // ── 输出指导（output-guide） ──

    if (config.extraRules?.length) {
      usePromptFragment('output-guide.extra-rules', {
        tags: ['output-guide'],
        priority: 0,
        content: config.extraRules.join('\n'),
      });
    }

    useTimeline<string>({
      name: 'guide',
      prompt: '{% select "output-guide" sort="priority:desc" %}',
    });

    if (config.injectGuide !== false) {
      usePromptFragment('output-format.guide', {
        tags: ['system'],
        priority: basePriority,
        content: `${config.guidePrefix ?? '## 输出格式要求'}\n\n{{ output-format/guide }}`,
      });
    }

    // ── 输出示例（output-example） ──

    useTimeline<string>({
      name: 'example',
      prompt: '{% select "output-example" sort="priority:desc" %}',
    });

    if (config.injectExample !== false) {
      usePromptFragment('output-format.example', {
        tags: ['system'],
        priority: basePriority - 1,
        content: `${config.examplePrefix ?? '## 输出示例'}\n\n{{ output-format/example }}`,
      });
    }
  },
);
