// ── @chronoai/toolkit — LlmFeature ────────────────────────────────────────────
//
// 独立的 LLM 调用 Feature。
// 提供 OpenAI Chat Completions API 兼容的流式调用封装。
// 用户在自定义反应的 plan() 中使用 LlmCall.plan({ messages, target }) 触发调用，
// 执行器自动完成 HTTP SSE 解析并将文本流式写入 target 指定的时间轴。
//
// 兼容：OpenAI / Azure / DeepSeek / Moonshot / 通义千问等兼容接口。
//
// 用法：
//   import { LlmFeature, LlmCall } from '@chronoai/toolkit/llm';
//
//   agent.use(LlmFeature, { apiKey: 'sk-xxx' });
//
//   // 在任意反应中：
//   plan() { return LlmCall.plan({ messages: [...], target: 'my-response' }); }

import {
  defineFeature,
  defineCommandKind,
  useCommandExecutor,
} from '@chronoai/core';

// ─── 公共类型 ─────────────────────────────────────────────────────────────────

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LlmCallPayload {
  /** 发送给模型的消息数组 */
  messages: LlmMessage[];
  /** 流式写入的目标时间轴名称 */
  target: string;
  /** 覆盖 config 中的默认模型 */
  model?: string;
  /** 覆盖 config 中的默认温度 */
  temperature?: number;
}

export interface LlmFeatureConfig {
  /** API 密钥 */
  apiKey: string;
  /** API 端点，默认 `https://api.openai.com/v1` */
  baseUrl?: string;
  /** 默认模型，默认 `gpt-4o` */
  model?: string;
  /** 默认温度，默认 `0.7` */
  temperature?: number;
  /** 全局流式进度回调，每次有新内容时触发，参数为累积全文 */
  onStream?: (accumulated: string) => void;
}

// ─── 命令种类 ─────────────────────────────────────────────────────────────────

export const LlmCall = defineCommandKind<LlmCallPayload>('llm/call');

// ─── SSE 流式解析 ────────────────────────────────────────────────────────────

async function* parseSSEStream(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith('data: ')) continue;

        const data = trimmed.slice(6);
        if (data === '[DONE]') return;

        try {
          const parsed = JSON.parse(data);
          const delta = parsed.choices?.[0]?.delta?.content;
          if (delta) {
            yield delta;
          }
        } catch {
          // 忽略非 JSON 行
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}

// ─── Feature 定义 ────────────────────────────────────────────────────────────

export const LlmFeature = defineFeature<LlmFeatureConfig>(
  'llm',
  (config) => {
    const baseUrl = (config.baseUrl ?? 'https://api.openai.com/v1').replace(/\/+$/, '');
    const defaultModel = config.model ?? 'gpt-4o';
    const defaultTemperature = config.temperature ?? 0.7;

    useCommandExecutor(LlmCall, async (command, { stream }) => {
      const { messages, target, model, temperature } = command.payload;

      const url = `${baseUrl}/chat/completions`;
      const writer = stream<string>(target);

      command.onCancel(() => writer.abort(new Error('LLM request cancelled')));

      try {
        const response = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${config.apiKey}`,
          },
          body: JSON.stringify({
            model: model ?? defaultModel,
            messages,
            temperature: temperature ?? defaultTemperature,
            stream: true,
          }),
          signal: command.signal,
        });

        if (!response.ok) {
          const body = await response.text().catch(() => '');
          throw new Error(`LLM API error ${response.status}: ${body.slice(0, 200)}`);
        }

        if (!response.body) {
          throw new Error('LLM API did not return a streaming response body');
        }

        let accumulated = '';
        for await (const chunk of parseSSEStream(response.body)) {
          accumulated += chunk;
          writer.feed(accumulated);
          config.onStream?.(accumulated);
        }
        writer.commit(accumulated);
      } catch (err) {
        if (!command.signal.aborted) {
          writer.abort(err);
        }
      }
    });
  },
);
