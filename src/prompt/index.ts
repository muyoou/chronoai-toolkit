// ── @chronoai/toolkit — PromptLoaderFeature ────────────────────────────────────
//
// ⚠️ Node.js only — 依赖 node:fs 和 node:path，不可用于浏览器环境。
//
// 从文件系统加载 .prompt 文件，注册为 prompt fragments，
// 并声明一条输出时间轴自动聚合匹配标签的片段。
// 支持精确路径和单层 glob 模式（如 './prompts/*.prompt'）。
//
// 用法：
//   import { PromptLoaderFeature } from '@chronoai/toolkit/prompt';
//
//   agent.use(PromptLoaderFeature, {
//     files: ['./prompts/*.prompt'],
//     selectTag: 'system',
//   });

import { readFileSync, readdirSync } from 'node:fs';
import { dirname, basename, join, resolve } from 'node:path';
import {
  defineFeature,
  useTimeline,
  usePromptFragment,
  parsePromptFile,
} from '@chronoai/core';

// ─── 公共类型 ─────────────────────────────────────────────────────────────────

export interface PromptLoaderConfig {
  /**
   * .prompt 文件路径列表。
   * - 精确路径：`'./prompts/identity.prompt'`
   * - 单层 glob：`'./prompts/*.prompt'`（匹配目录下所有 .prompt 文件）
   */
  files: string[];

  /** 输出时间轴使用的 `{% select %}` 标签（如 `'system'`） */
  selectTag: string;

  /** 排序规则，默认 `'priority:desc'` */
  sort?: string;
}

// ─── Glob 解析（零依赖，仅支持单层通配） ─────────────────────────────────────

function resolveGlob(pattern: string): string[] {
  if (!pattern.includes('*')) {
    return [resolve(pattern)];
  }

  const dir = resolve(dirname(pattern));
  const glob = basename(pattern);

  // 将 glob 模式转为正则：* → [^/]*, ? → [^/]
  const escaped = glob
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '[^/]*')
    .replace(/\?/g, '[^/]');
  const re = new RegExp(`^${escaped}$`);

  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && re.test(entry.name))
    .map((entry) => join(dir, entry.name))
    .sort();
}

// ─── Feature 定义 ────────────────────────────────────────────────────────────

export const PromptLoaderFeature = defineFeature<PromptLoaderConfig>(
  'prompt',
  (config) => {
    const sort = config.sort ?? 'priority:desc';

    // 1. 解析所有路径（展开 glob）
    const filePaths = config.files.flatMap(resolveGlob);

    // 2. 加载每个 .prompt 文件并注册 fragment
    for (const filePath of filePaths) {
      const raw = readFileSync(filePath, 'utf-8');
      const { id, definition } = parsePromptFile(raw, filePath);
      usePromptFragment(id, definition);
    }

    // 3. 声明输出时间轴：自动聚合匹配标签的片段
    useTimeline<string>({
      name: 'system-prompt',
      prompt: `{% select "${config.selectTag}" sort="${sort}" %}`,
    });
  },
);
