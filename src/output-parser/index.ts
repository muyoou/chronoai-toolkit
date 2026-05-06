// ── @chronoai/toolkit — output-parser ────────────────────────────────────────
//
// 管道式 AI 输出解析工具。
// 将一系列解析步骤组合成纯文本变换管道（string → string），逐步处理原始文本。
// 不依赖引擎，可在任意上下文中使用。
// 如需引擎集成（时间轴触发 + 结果写入时间轴），使用 OutputParserFeature。
//
// 管道是纯 string → string 变换：
//   - 每个步骤接收 PipelineContext { raw, text }，返回更新后的 PipelineContext
//   - xmlTag(name) 提取标签内容并设置为新的 ctx.text（替换，而非积累）
//   - 可选 transform 将最终文本转换为任意类型（如 JSON.parse）
//
// 内置步骤：
//   stripFences()               剥离 markdown 代码块包裹
//   xmlTag(name, opts?)         提取指定 XML 标签内容，替换 ctx.text
//   markdownSection(heading)    提取指定 Markdown 标题下的内容，替换 ctx.text
//   extractCodeBlocks(opts?)    提取所有 Markdown 代码块，拼接为 ctx.text
//   matchRegex(pattern, opts?)  正则捕获第一个捕获组，替换 ctx.text
//   splitLines(opts?)           按换行符拆分成数组，后续步骤对每个元素执行
//   splitBy(sep, opts?)         按任意字符/字符串拆分成数组，后续步骤对每个元素执行
//   trim()                      去除前后空白
//   replace(search, replaceBy)  正则或字符串替换
//   custom(fn)                  自定义步骤
//
// 用法：
//   import { createPipeline, stripFences, xmlTag, trim } from '@chronoai/toolkit/output-parser';
//
//   const pipeline = createPipeline([
//     stripFences(),
//     xmlTag('response'),
//     trim(),
//   ]);
//
//   const { text, raw } = pipeline.parse(aiRawOutput);
//
// Feature 用法（引擎集成）：
//   import { OutputParserFeature } from '@chronoai/toolkit/output-parser';
//
//   // 写入纯文本
//   agent.use(OutputParserFeature, {
//     source: 'ai-raw',          // 监听此时间轴
//     timeline: 'dialogue',      // 结果写入 output-parser/dialogue
//     retain: 'all',
//     pipeline: [xmlTag('dialogue'), trim()],
//   });
//
//   // 写入结构化对象（经 transform 转换）
//   agent.use(OutputParserFeature, {
//     source: 'ai-raw',
//     timeline: 'status',        // 结果写入 output-parser/status
//     pipeline: [xmlTag('status')],
//     transform: (text) => JSON.parse(text) as CharacterStatus,
//   });

import { defineFeature, useTimeline } from '@chronoai/core';
import { reactionFrame } from '@chronoai/core';
import type { ReactionFrame } from '@chronoai/core';

// ─── 公共类型 ─────────────────────────────────────────────────────────────────

/** 管道上下文，在各步骤间传递 */
export interface PipelineContext {
  /** 原始输入文本（始终不变） */
  raw: string;
  /** 当前处理中的文本（每个步骤只修改此字段） */
  text: string;
  /**
   * 由 splitLines / splitBy 设置，标志进入数组处理模式。
   * createPipeline 检测到此字段后，会将后续步骤映射到每个元素上执行。
   */
  items?: string[];
}

/** 管道步骤：接收上下文，返回新上下文 */
export type PipelineStep = (ctx: PipelineContext) => PipelineContext;

// ─── 内部工具 ────────────────────────────────────────────────────────────────

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function doStripFences(text: string): string {
  const trimmed = text.trim();
  const fenceRe = /^```(?:\w+)?\s*\n([\s\S]*?)\n\s*```\s*$/;
  const match = fenceRe.exec(trimmed);
  return match ? match[1] : trimmed;
}

// ─── 内置步骤 ────────────────────────────────────────────────────────────────

/** 去除 `ctx.text` 首尾的空白字符。 */
export function trim(): PipelineStep {
  return (ctx) => ({ ...ctx, text: ctx.text.trim() });
}

/** 替换 `ctx.text` 中的指定字符串或正则表达式匹配项。 */
export function replace(searchValue: string | RegExp, replaceValue: string): PipelineStep {
  return (ctx) => ({ ...ctx, text: ctx.text.replace(searchValue, replaceValue) });
}

/**
 * 剥离 markdown 代码块包裹（如 ```json ... ``` → 内部文本）。
 * 作用于 `ctx.text`。
 */
export function stripFences(): PipelineStep {
  return (ctx) => ({ ...ctx, text: doStripFences(ctx.text) });
}

/**
 * 从 `ctx.text` 中提取指定 XML 标签的内容，设置为新的 `ctx.text`。
 *
 * @param name     标签名，如 `'dialogue'` 对应 `<dialogue>...</dialogue>`
 * @param opts     `required`：默认 `true`，缺失时抛出错误；设为 `false` 时静默跳过
 *
 * @example
 * ```ts
 * const pipeline = createPipeline([xmlTag('dialogue'), trim()]);
 * pipeline.parse('<dialogue>hello</dialogue>').text; // 'hello'
 * ```
 */
export function xmlTag(name: string, opts?: { required?: boolean }): PipelineStep {
  return (ctx) => {
    const tagRe = new RegExp(
      `<${escapeRegExp(name)}\\s*>([\\s\\S]*?)<\\/${escapeRegExp(name)}\\s*>`,
      'i',
    );
    const match = tagRe.exec(ctx.text);
    if (!match) {
      if (opts?.required !== false) {
        throw new Error(`OutputParser: 缺少 XML 标签 <${name}>`);
      }
      return ctx;
    }
    return { ...ctx, text: match[1].trim() };
  };
}

/**
 * 按换行符（`\n`）将 `ctx.text` 拆分为字符串数组，写入 `ctx.items`。
 * 后续步骤将对每个元素依次执行，最终以换行符拼接为新的 `ctx.text`。
 *
 * @param opts  `filter`：默认 `true`，自动过滤空行；设为 `false` 保留空行
 */
export function splitLines(opts?: { filter?: boolean }): PipelineStep {
  return (ctx) => ({
    ...ctx,
    items:
      opts?.filter !== false
        ? ctx.text.split('\n').filter((line) => line.trim() !== '')
        : ctx.text.split('\n'),
  });
}

/**
 * 按任意字符或字符串将 `ctx.text` 拆分为字符串数组，写入 `ctx.items`。
 * 后续步骤将对每个元素依次执行，最终以换行符拼接为新的 `ctx.text`。
 *
 * @param separator  分隔符，如 `','`、`'---'`
 * @param opts       `filter`：默认 `true`，自动过滤空白片段
 */
export function splitBy(separator: string, opts?: { filter?: boolean }): PipelineStep {
  return (ctx) => ({
    ...ctx,
    items:
      opts?.filter !== false
        ? ctx.text.split(separator).filter((s) => s.trim() !== '')
        : ctx.text.split(separator),
  });
}

/**
 * 自定义步骤。传入函数接收当前上下文，返回部分上下文字段（浅合并）。
 */
export function custom(
  fn: (ctx: PipelineContext) => Partial<PipelineContext>,
): PipelineStep {
  return (ctx) => ({ ...ctx, ...fn(ctx) });
}

/**
 * 提取指定 Markdown 标题（如 `## Heading`）下的内容，设置为新的 `ctx.text`。
 * 提取范围从该标题下开始，直到遇到下一个任何级别的标题，或文本结束。
 *
 * @param heading     标题词（不包含 `#` 号，如 `'Thinking'`）
 * @param opts        `required`：默认 `true`，缺失时抛出错误
 */
export function markdownSection(heading: string, opts?: { required?: boolean }): PipelineStep {
  return (ctx) => {
    const escapedHeading = escapeRegExp(heading);
    const regex = new RegExp(`^#+\\s+${escapedHeading}\\s*\\n([\\s\\S]*?)(?=^#+\\s+|$)`, 'im');
    const match = regex.exec(ctx.text);
    if (!match) {
      if (opts?.required !== false) {
        throw new Error(`OutputParser: 缺少 Markdown 章节 "${heading}"`);
      }
      return ctx;
    }
    return { ...ctx, text: match[1].trim() };
  };
}

/**
 * 提取所有满足条件的 Markdown 代码块内容，将各代码块以换行符拼接设置为 `ctx.text`。
 *
 * @param opts   `lang`：代码语言（如 `'python'`），不传则提取所有代码块。
 */
export function extractCodeBlocks(opts?: { lang?: string }): PipelineStep {
  return (ctx) => {
    const langPattern = opts?.lang ? escapeRegExp(opts.lang) : '\\w*';
    const regex = new RegExp(`^\\s*\`\`\`${langPattern}\\s*\\n([\\s\\S]*?)\\n\\s*\`\`\``, 'gm');
    const blocks: string[] = [];
    let match;
    while ((match = regex.exec(ctx.text)) !== null) {
      blocks.push(match[1].trim());
    }
    return { ...ctx, text: blocks.join('\n') };
  };
}

/**
 * 执行正则表达式匹配，将第一个捕获组的内容设置为新的 `ctx.text`。
 * 无捕获组时使用完整匹配。
 *
 * @param pattern   正则表达式，如 `/(\w+)/`
 * @param opts      `required`：默认 `true`，匹配失败时抛出错误
 */
export function matchRegex(pattern: RegExp, opts?: { required?: boolean }): PipelineStep {
  return (ctx) => {
    const match = pattern.exec(ctx.text);
    if (!match) {
      if (opts?.required !== false) {
        throw new Error(`OutputParser: 正则表达式匹配失败 ${pattern.toString()}`);
      }
      return ctx;
    }
    return { ...ctx, text: (match[1] ?? match[0]).trim() };
  };
}

// ─── 管道构建 ────────────────────────────────────────────────────────────────

/**
 * 创建解析管道，将多个步骤串联执行。
 * 管道是纯 string → string 变换；最终结果通过 `parse(raw).text` 读取。
 *
 * @example
 * ```ts
 * const pipeline = createPipeline([
 *   stripFences(),
 *   xmlTag('response'),
 *   trim(),
 * ]);
 *
 * const { text } = pipeline.parse(aiRawOutput);
 * ```
 */
export function createPipeline(steps: PipelineStep[]): {
  parse(raw: string): PipelineContext;
} {
  return {
    parse(raw: string): PipelineContext {
      let ctx: PipelineContext = { raw, text: raw };

      for (let i = 0; i < steps.length; i++) {
        ctx = steps[i](ctx);

        if (ctx.items !== undefined) {
          // 进入数组模式：将后续步骤映射到每个元素上，最终拼接为 text
          const remaining = steps.slice(i + 1);
          const items = ctx.items.map((item) => {
            const itemCtx: PipelineContext = { raw: item, text: item };
            return remaining.reduce((c, step) => step(c), itemCtx).text;
          });
          return { ...ctx, text: items.join('\n'), items };
        }
      }

      return ctx;
    },
  };
}

// ─── Feature（引擎集成） ──────────────────────────────────────────────────────

/** OutputParserFeature 配置 */
export interface OutputParserFeatureConfig<T = string> {
  /**
   * 监听的源时间轴名称（引用模式）。
   * 例如 `'ai-raw'`。
   */
  source: string;
  /**
   * 解析结果写入的目标时间轴名称（声明模式，会自动加上 `output-parser/` 前缀）。
   * 例如 `'dialogue'` → 写入 `output-parser/dialogue`。
   */
  timeline: string;
  /** 管道步骤列表，按顺序执行。最终 `ctx.text` 为写入值（或经 `transform` 处理后的值）。 */
  pipeline: PipelineStep[];
  /**
   * 可选的终结转换函数，将最终 `text` 转换为任意类型后写入时间轴。
   * 不传时直接将 `text`（`string`）写入时间轴。
   *
   * @example
   * ```ts
   * transform: (text) => JSON.parse(text) as CharacterStatus
   * ```
   */
  transform?: (text: string) => T;
  /**
   * 目标时间轴的帧保留策略，默认 `1`（仅保留最新帧）。
   * 传入 `'all'` 可保留所有历史帧。
   */
  retain?: number | 'all';
}

/**
 * 将管道式解析挂载到引擎时间轴上。
 * 当 `source` 时间轴写入新值时，自动执行管道并将 `text`（或经 `transform` 处理后的值）写入目标时间轴。
 *
 * 同一 Agent 可多次注册 `OutputParserFeature`，每次写入独立的目标时间轴。
 *
 * @example
 * ```ts
 * // 写入纯文本（string）
 * agent.use(OutputParserFeature, {
 *   source: 'ai-raw',
 *   timeline: 'dialogue',       // → output-parser/dialogue
 *   retain: 'all',
 *   pipeline: [xmlTag('dialogue'), trim()],
 * });
 *
 * // 写入结构化对象（经 transform 转换）
 * agent.use(OutputParserFeature, {
 *   source: 'ai-raw',
 *   timeline: 'status',         // → output-parser/status
 *   pipeline: [xmlTag('status')],
 *   transform: (text) => JSON.parse(text) as CharacterStatus,
 * });
 * ```
 */
export const OutputParserFeature = defineFeature<OutputParserFeatureConfig<any>>(
  'output-parser',
  (config) => {
    const source = useTimeline<string>(config.source);
    const pipe = createPipeline(config.pipeline);

    useTimeline<any>({
      name: config.timeline,
      retain: config.retain ?? 1,
      fill: reactionFrame({
        triggers: { source },
        compute({ source }) {
          const raw = source?.value;
          if (raw == null) return undefined;
          const text = pipe.parse(raw).text;
          return config.transform ? config.transform(text) : text;
        },
      }) as unknown as ReactionFrame<any>,
    });
  },
);
