// ── @chronoai/toolkit — data-render ──────────────────────────────────────────
//
// 将任意对象 / 数组 / 原始值递归渲染为带内联样式的嵌套 HTML 列表。
// 提供两种用法：
//   1. 独立工具函数 `renderToHtml(value, options?)` — 任何上下文中可用
//   2. Feature 封装 `DataRenderFeature` — 监听源时间轴，自动派生 HTML 字符串到目标时间轴
//
// 用法（工具函数）：
//   import { renderToHtml } from '@chronoai/toolkit/data-render';
//   const html = renderToHtml({ name: 'Alice', tags: ['a', 'b'] });
//
// 用法（Feature，搭配 dom-mount 使用）：
//   import { DataRenderFeature } from '@chronoai/toolkit/data-render';
//
//   agent.use(DataRenderFeature, {
//     source: 'ai-parsed',
//     target: 'ai-parsed-html', // 默认 `${source}-html`
//   });

import { defineFeature, useTimeline, reactionFrame } from '@chronoai/core';
import type { ReactionFrame } from '@chronoai/core';

// ─── 公共类型 ─────────────────────────────────────────────────────────────────

/** 渲染选项 */
export interface RenderOptions {
  /** 数组使用的列表标签，默认 `'ol'` */
  arrayAs?: 'ul' | 'ol';
  /** 最大递归深度，超出后输出 `[...]`，默认 `10` */
  maxDepth?: number;
}

/** DataRenderFeature 配置 */
export interface DataRenderFeatureConfig {
  /** 源时间轴名称（值通常为对象 / 数组 / 原始类型） */
  source: string;
  /** 目标时间轴名称（用于存放渲染后的 HTML 字符串），默认 `${source}-html` */
  target?: string;
  /** 渲染选项 */
  options?: RenderOptions;
  /** 目标时间轴 retain 策略，默认 `1` */
  retain?: number | 'all';
}

// ─── 内部工具 ────────────────────────────────────────────────────────────────

const LIST_STYLE = 'padding-left:1.4em;margin:0;list-style-position:outside';
const ITEM_STYLE = 'margin:0.1em 0';
const KEY_STYLE = 'font-weight:bold;color:#333';
const NULL_STYLE = 'color:#999';
const STRING_STYLE = 'color:#0a7c2f';
const NUMBER_STYLE = 'color:#0a4a8c';
const BOOL_STYLE = 'color:#8c0a4a';

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderPrimitive(value: unknown): string {
  if (value === null || value === undefined) {
    return `<span style="${NULL_STYLE}">—</span>`;
  }
  if (typeof value === 'string') {
    return `<span style="${STRING_STYLE}">${escapeHtml(value)}</span>`;
  }
  if (typeof value === 'number') {
    return `<span style="${NUMBER_STYLE}">${escapeHtml(String(value))}</span>`;
  }
  if (typeof value === 'boolean') {
    return `<span style="${BOOL_STYLE}">${value ? 'true' : 'false'}</span>`;
  }
  // bigint / symbol / function 之类，统一转字符串
  return `<span>${escapeHtml(String(value))}</span>`;
}

// ─── 核心渲染函数 ────────────────────────────────────────────────────────────

/**
 * 将任意 JS 值递归渲染为带内联样式的嵌套 HTML。
 *
 * - 原始类型（string / number / boolean / null / undefined）→ `<span>`
 * - 数组 → `<ol>` 或 `<ul>`（由 `arrayAs` 决定），每个元素一个 `<li>`
 * - 对象 → `<ul>`，每个 key 渲染为 `<li><span>key</span>: ...value...</li>`
 * - 超过 `maxDepth` 时输出 `[...]`
 */
export function renderToHtml(
  value: unknown,
  options: RenderOptions = {},
  depth = 0,
): string {
  const arrayAs = options.arrayAs ?? 'ol';
  const maxDepth = options.maxDepth ?? 10;

  if (depth > maxDepth) {
    return `<span style="${NULL_STYLE}">[...]</span>`;
  }

  if (value === null || value === undefined) {
    return renderPrimitive(value);
  }

  if (Array.isArray(value)) {
    if (value.length === 0) {
      return `<span style="${NULL_STYLE}">[]</span>`;
    }
    const items = value
      .map(
        (item) =>
          `<li style="${ITEM_STYLE}">${renderToHtml(item, options, depth + 1)}</li>`,
      )
      .join('');
    return `<${arrayAs} style="${LIST_STYLE}">${items}</${arrayAs}>`;
  }

  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) {
      return `<span style="${NULL_STYLE}">{}</span>`;
    }
    const items = entries
      .map(
        ([key, val]) =>
          `<li style="${ITEM_STYLE}"><span style="${KEY_STYLE}">${escapeHtml(key)}</span>: ${renderToHtml(val, options, depth + 1)}</li>`,
      )
      .join('');
    return `<ul style="${LIST_STYLE}">${items}</ul>`;
  }

  return renderPrimitive(value);
}

// ─── Feature 定义 ────────────────────────────────────────────────────────────

/**
 * 监听 `source` 时间轴，将其值通过 `renderToHtml` 渲染为 HTML 字符串，
 * 写入 `target` 时间轴（默认 `${source}-html`）。
 *
 * 通常搭配 `DomMountFeature` 使用：
 *
 * ```ts
 * agent.use(DataRenderFeature, { source: 'ai-parsed' });
 * agent.use(DomMountFeature, {
 *   mounts: [{ source: 'ai-parsed-html', target: '#output' }],
 * });
 * ```
 */
export const DataRenderFeature = defineFeature<DataRenderFeatureConfig>(
  'data-render',
  (config) => {
    const source = useTimeline<unknown>(config.source);
    const targetName = config.target ?? `${config.source}-html`;
    const renderOptions = config.options;

    useTimeline<string>({
      name: targetName,
      retain: config.retain ?? 1,
      fill: reactionFrame({
        triggers: { source },
        compute({ source }) {
          const raw = source?.value;
          if (raw == null) return undefined;
          return renderToHtml(raw, renderOptions);
        },
      }) as unknown as ReactionFrame<string>,
    });
  },
);
