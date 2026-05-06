// ── @chronoai/toolkit — ChatFeature ───────────────────────────────────────────
//
// 开箱即用的多轮对话 Feature。
// 内部自动管理：消息历史收集 → 消息组装 → LLM 调用 → 流式写入 → 响应后处理。
//
// 用法：
//   import { ChatFeature } from '@chronoai/toolkit/chat';
//
//   agent.use(ChatFeature, {
//     systemPrompt: '你是一个友好的助手。',
//     call: async function* (messages, signal) { ... },
//   });

import {
  defineFeature,
  defineCommandKind,
  useTimeline,
  useCommand,
  useCommandExecutor,
  reactionFrame,
} from '@chronoai/core';
import type { AutoContext, TimelineFrame, TimelineRef } from '@chronoai/core';

// ─── 公共类型 ─────────────────────────────────────────────────────────────────

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatFeatureConfig {
  /**
   * 系统提示词。
   * - 传入字符串：每轮对话都使用相同的 system 消息
   * - 省略：不注入 system 消息
   */
  systemPrompt?: string;

  /**
   * LLM 调用器。
   * 接收完整的 ChatMessage 数组和 AbortSignal，逐 chunk yield 文本。
   *
   * @example
   * ```ts
   * call: async function* (messages, signal) {
   *   const res = await fetch('/api/chat', {
   *     method: 'POST',
   *     body: JSON.stringify({ messages }),
   *     signal,
   *   });
   *   const reader = res.body!.getReader();
   *   const decoder = new TextDecoder();
   *   while (true) {
   *     const { done, value } = await reader.read();
   *     if (done) break;
   *     yield decoder.decode(value);
   *   }
   * }
   * ```
   */
  call: (
    messages: ChatMessage[],
    signal: AbortSignal,
  ) => AsyncIterable<string>;

  /**
   * 流式回调（可选）。
   * 每次 LLM 产出新 chunk 后调用，传入**累积**的完整文本。
   */
  onStream?: (accumulated: string) => void;

  /**
   * 响应后处理（可选）。
   * 对 LLM 原始输出做最终变换后写入 `content-body`。
   * 默认为 `(raw) => raw.trim()`。
   */
  transformResponse?: (raw: string) => string;
}

// ─── 内部反应种类 ─────────────────────────────────────────────────────────────

/** @internal */
const ModelCall = defineCommandKind<{ messages: ChatMessage[] }>('chat/model-call');

// ─── 消息组装反应帧 ──────────────────────────────────────────────────────

function buildMessagesAutoFrame(
  userInputRef: TimelineRef<string>,
  systemPrompt: string | undefined,
) {
  return reactionFrame<ChatMessage[], any>({
    triggers: { input: userInputRef },
    compute(ctx: AutoContext) {
      const input = (ctx as unknown as { input: TimelineFrame<string> | null }).input?.value;
      if (!input) return undefined;

      const currentIndex = (ctx as unknown as { input: TimelineFrame<string> }).input!.requestIndex;

      // 收集截止到上一个时间点的所有历史
      const history =
        currentIndex > 1
          ? ctx.collect<ChatMessage>({
              select: ['user-input', 'content-body'],
              from: 1,
              to: { request: currentIndex - 1 },
              map: {
                'user-input': (v: string) => ({ role: 'user' as const, content: v }),
                'content-body': (v: string) => ({ role: 'assistant' as const, content: v }),
              },
            })
          : [];

      const messages: ChatMessage[] = [];

      // System prompt
      if (systemPrompt) {
        messages.push({ role: 'system', content: systemPrompt });
      }

      // 历史记录
      messages.push(...history);

      // 当前用户消息
      messages.push({ role: 'user', content: input });

      return messages;
    },
  });
}

// ─── 响应后处理反应帧 ────────────────────────────────────────────────────

function buildContentBodyAutoFrame(
  aiResponseRef: TimelineRef<string>,
  transform?: (raw: string) => string,
) {
  const fn = transform ?? ((raw: string) => raw.trim());
  return reactionFrame<string, any>({
    triggers: { raw: aiResponseRef },
    compute(ctx: AutoContext) {
      const raw = (ctx as unknown as { raw: TimelineFrame<string> | null }).raw?.value;
      if (!raw) return undefined;
      return fn(raw);
    },
  });
}

// ─── Feature 定义 ────────────────────────────────────────────────────────────

export const ChatFeature = defineFeature<ChatFeatureConfig>(
  'chat',
  (config) => {
    // 1. 声明时间轴
    const userInput = useTimeline<string>({ name: 'user-input' });

    const messages = useTimeline<ChatMessage[]>({
      name: 'messages',
      retain: 0,
      fill: buildMessagesAutoFrame(userInput, config.systemPrompt),
    });

    const aiResponse = useTimeline<string>({
      name: 'ai-response',
      retain: 1,
    });

    useTimeline<string>({
      name: 'content-body',
      fill: buildContentBodyAutoFrame(aiResponse, config.transformResponse),
    });

    // 2. 命令：当消息组装完成时，规划 LLM 调用
    useCommand('call-llm', {
      runAt: 'after-settle',
      when({ read }) {
        const msgs = read(messages, 'current')?.value;
        return Array.isArray(msgs) && msgs.length > 0;
      },
      plan({ read }) {
        return ModelCall.plan({
          messages: read(messages, 'current')!.value,
        });
      },
    });

    // 3. 执行器：流式调用 LLM，写入 ai-response
    useCommandExecutor(ModelCall, async (reaction, { stream }) => {
      const writer = stream(aiResponse);
      reaction.onCancel(() => writer.abort(new Error('Request cancelled')));

      try {
        let accumulated = '';
        for await (const chunk of config.call(
          reaction.payload.messages,
          reaction.signal,
        )) {
          accumulated += chunk;
          writer.feed(accumulated);
          config.onStream?.(accumulated);
        }
        writer.commit(accumulated);
      } catch (err) {
        if (!reaction.signal.aborted) {
          writer.abort(err);
        }
      }
    });
  },
);
