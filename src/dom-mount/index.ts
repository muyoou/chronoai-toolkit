// ── @chronoai/toolkit — dom ──────────────────────────────────────────────────
//
// 将时间轴的 HTML 内容挂载到指定 DOM 元素上。
// 支持多条时间轴同时挂载、流式更新、多种写入模式。
// 仅用于浏览器环境。
//
// 用法：
//   import { DomMountFeature } from '@chronoai/toolkit/dom';
//
//   agent.use(DomMountFeature, {
//     mounts: [
//       { source: 'rendered-html', target: '#output' },
//       { source: 'thinking-html', target: '#thinking', mode: 'text' },
//     ],
//   });

import { defineFeature, useTimeline, useObserver } from '@chronoai/core';

// ─── 公共类型 ─────────────────────────────────────────────────────────────────

/** 写入模式 */
export type DomWriteMode =
  | 'html'
  | 'text'
  | 'append'
  | ((el: HTMLElement, value: string) => void);

/** 单条挂载配置 */
export interface DomMountEntry {
  /** 源时间轴名称（引用模式），值应为 string 类型 */
  source: string;
  /**
   * 挂载目标。支持：
   * - CSS 选择器字符串（如 `'#output'`），首次写入时懒查找
   * - 返回 HTMLElement 的工厂函数
   * - 直接传入 HTMLElement 实例
   */
  target: string | HTMLElement | (() => HTMLElement | null);
  /**
   * 写入模式，默认 `'html'`。
   * - `'html'`：`el.innerHTML = value`
   * - `'text'`：`el.textContent = value`
   * - `'append'`：`el.innerHTML += value`（追加，适合聊天气泡）
   * - `function`：完全自定义 `(el, value) => void`
   */
  mode?: DomWriteMode;
  /**
   * 是否监听流式帧更新，默认 `true`。
   * 设为 `false` 时仅在帧 commit 后才更新 DOM。
   */
  streaming?: boolean;
}

/** DomMountFeature 配置 */
export interface DomMountFeatureConfig {
  /** 挂载列表，每条将源时间轴绑定到一个 DOM 元素 */
  mounts: DomMountEntry[];
}

// ─── 内部工具 ────────────────────────────────────────────────────────────────

function resolveTarget(target: DomMountEntry['target']): HTMLElement | null {
  if (typeof target === 'string') {
    return document.querySelector<HTMLElement>(target);
  }
  if (typeof target === 'function') {
    return target();
  }
  return target;
}

function writeToElement(el: HTMLElement, value: string, mode: DomWriteMode): void {
  if (typeof mode === 'function') {
    mode(el, value);
  } else if (mode === 'text') {
    el.textContent = value;
  } else if (mode === 'append') {
    el.insertAdjacentHTML('beforeend', value);
  } else {
    // 'html' (default)
    el.innerHTML = value;
  }
}

// ─── Feature ─────────────────────────────────────────────────────────────────

/**
 * 将一条或多条时间轴的内容自动挂载到指定 DOM 元素。
 * 支持流式更新、多种写入模式。
 *
 * @example
 * ```ts
 * agent.use(DomMountFeature, {
 *   mounts: [
 *     { source: 'rendered-html', target: '#output' },
 *     { source: 'thinking-html', target: '#thinking', mode: 'text' },
 *     { source: 'chat-bubble', target: () => document.getElementById('chat'), mode: 'append' },
 *   ],
 * });
 * ```
 */
export const DomMountFeature = defineFeature<DomMountFeatureConfig>(
  'dom-mount',
  (config) => {
    for (const mount of config.mounts) {
      const sourceRef = useTimeline<string>(mount.source);
      const mode: DomWriteMode = mount.mode ?? 'html';
      const streaming = mount.streaming !== false;

      // 每次挂载缓存已解析的元素，避免重复查找
      let cachedEl: HTMLElement | null = null;

      useObserver(sourceRef, (frame) => {
        const value = frame.value;
        if (value == null) return;

        if (!cachedEl) {
          cachedEl = resolveTarget(mount.target);
        }
        if (!cachedEl) return;

        writeToElement(cachedEl, value, mode);
      }, { at: 'current', streaming });
    }
  },
);
