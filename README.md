# `@chronoai/toolkit`

ChronoAI 官方工具包，提供开箱即用的 AI 场景 Feature。

## 安装

```bash
npm install @chronoai/toolkit @chronoai/core
```

## 模块

| 模块 | 导入路径 | 说明 |
|---|---|---|
| `LlmFeature` | `@chronoai/toolkit/llm` | OpenAI 兼容的流式 LLM 调用封装，兼容 DeepSeek / Moonshot / 通义千问等接口 |
| `HistoryFeature` | `@chronoai/toolkit/history` | 从多条时间轴收集历史帧，按时间顺序组装 `{ role, content }[]` 消息数组 |
| `PromptLoaderFeature` | `@chronoai/toolkit/prompt` | 从 `.prompt` 文件加载提示词片段（Node.js only） |
| `OutputFormatFeature` | `@chronoai/toolkit/output-format` | 统一调度和拼装 AI 的输出格式提示词 |
| `OutputParserFeature` | `@chronoai/toolkit/output-parser` | 管道式 AI 输出解析，将原始文本逐步提取为结构化数据 |
| `DomMountFeature` | `@chronoai/toolkit/dom-mount` | 将时间轴内容自动挂载到 DOM 元素，支持流式更新（浏览器 only） |
| `DataRenderFeature` | `@chronoai/toolkit/data-render` | 递归渲染任意对象 / 数组为带内联样式的嵌套 HTML 列表 |

## 文档

- [src/llm/README.md](src/llm/README.md) — LlmFeature
- [src/history/README.md](src/history/README.md) — HistoryFeature
- [src/prompt/README.md](src/prompt/README.md) — PromptLoaderFeature
- [src/output-format/README.md](src/output-format/README.md) — OutputFormatFeature
- [src/output-parser/README.md](src/output-parser/README.md) — OutputParserFeature
- [src/dom-mount/README.md](src/dom-mount/README.md) — DomMountFeature
- [src/data-render/README.md](src/data-render/README.md) — DataRenderFeature