# `@chronoai/toolkit`

ChronoAI 官方工具包，提供开箱即用的 AI 场景 Feature。

## 安装

```bash
npm install @chronoai/toolkit chronoai
```

## 模块

| 模块 | 导入路径 | 说明 |
|---|---|---|
| `LlmFeature` | `@chronoai/toolkit/llm` | OpenAI 兼容的流式 LLM 调用封装 |
| `HistoryFeature` | `@chronoai/toolkit/history` | 从多条时间轴收集历史帧，组装消息数组 |
| `PromptLoaderFeature` | `@chronoai/toolkit/prompt` | 从 .prompt 文件加载提示词片段（Node.js only） |

各模块的完整文档见各自目录下的 README：

- [src/llm/README.md](src/llm/README.md) — LlmFeature
- [src/history/README.md](src/history/README.md) — HistoryFeature
- [src/prompt/README.md](src/prompt/README.md) — PromptLoaderFeature