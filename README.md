# 暖胃 AI PWA

暖胃是一个移动端 AI 饮食记录和胃部状态观察 PWA。它把文字记录、照片识别、AI 草稿整理、历史回顾和本地统计收束成一个轻量手机应用，适合通过 iPhone Safari 添加到主屏幕后使用。

线上地址：

- https://nuanwei.fan666.top/
- https://stomach-log-pwa.pages.dev/

> 免责声明：本项目只用于饮食和胃部状态记录整理，不提供医学诊断、治疗建议、处方建议或病因判断。

## Screenshots

截图位于 `screenshots/`，使用本地空数据环境截取，不包含个人饮食记录、照片或 API Key。

## Features

- 移动端 PWA：manifest、service worker、离线路由 fallback、添加到主屏幕。
- 本地数据：饮食记录、胃部状态、聊天上下文保存在浏览器 `localStorage`。
- AI 小胃助手：文字聊天、饮食记录整理、胃部状态记录整理。
- 照片帮记：前端压缩图片后调用视觉模型识别食物，生成待确认草稿。
- 草稿确认：AI 生成的记录必须由用户确认后才写入正式数据。
- 回顾与统计：按日期查看记录，整理最近趋势和常见触发因素。

## Tech Stack

- Vite
- Vanilla JavaScript
- PWA APIs
- Cloudflare Pages
- Cloudflare Pages Function / Worker style API
- 阿里云百炼 OpenAI-compatible API
- `qwen3-vl-flash`
- Playwright smoke checks

## Run Locally

```bash
npm install
npm run dev
```

Open:

```text
http://127.0.0.1:5173
```

Build:

```bash
npm run build
```

PWA file verification:

```bash
npm run verify:pwa:files
```

## AI Configuration

The app reads model credentials from environment variables on the server side. Do not expose real keys in frontend code or committed files.

```bash
DASHSCOPE_API_KEY=your_dashscope_api_key_here
DASHSCOPE_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode/v1
DASHSCOPE_MODEL=qwen3-vl-flash
```

`DASHSCOPE_BASE_URL` and `DASHSCOPE_MODEL` have sensible defaults. `DASHSCOPE_API_KEY` is required for live AI calls.

## Privacy Boundary

This public repository excludes Cloudflare local state, build output, caches, personal records, real API keys, uploaded photos, logs, and deployment secrets. User data is stored locally in the browser unless the user explicitly sends a message or image to the AI endpoint.

## License

MIT
