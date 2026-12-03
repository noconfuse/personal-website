# 鹿码人 · 3088 第七区

> 一间发生在 3088 年的房间，也是鹿码人的作品与手稿站。

线上地址：<https://zone.deerblock.cn>

首页不是列表页，而是一间可以用鼠标环顾的 3D 屋子：海水漫过第七区，屋里留着一台陪护机 P-9。作品、手稿与工具都作为物件放在屋里，靠翻找被发现；顶灯、电量、淡水与补给船构成屋子的日常。可以单独阅读的内容也在 `/posts` 与 `/projects` 下有独立页面。

## 技术栈

- **Next.js 14**（App Router）+ React 18 + TypeScript
- **Three.js**：房间场景、相机与交互
- **MDX 文件 + gray-matter**：只用来解析 frontmatter，正文按自定义 block 渲染（`components/room/article.ts`），不引入 MDX 运行时
- **next/font** 自托管字体，构建期不请求 Google Fonts
- **Vercel** 部署，`@vercel/analytics` 做匿名访问统计
- **DeepSeek API** 驱动 P-9 与站长的对话；语音为可选能力（FreeTTS / Inworld）

## 本地运行

```bash
npm install
cp .env.example .env.local   # 至少填 DEEPSEEK_API_KEY
npm run dev                  # http://localhost:3000
```

生产构建：

```bash
npm run build
npm start
```

## 目录结构

```
app/
  [lang]/
    page.tsx            首页即房间
    posts/              杂记列表与 [slug] 阅读页
    projects/           作品列表与 [slug] 阅读页
  api/me/               P-9 与站长的流式对话代理
  api/tts/              语音合成（未配置时返回 503，前端保持静音）
  api/signal/           公众号扫码回电的信号接口
  sitemap.ts            由 content/ 生成全部文章与作品 URL
components/
  room/                 3D 房间、P-9、电脑桌面、房间状态机
  HomeView.tsx          首页组装、metadata 与无障碍文字层
content/
  posts/  projects/     中文内容（MDX 文件）
  en/posts/ en/projects/ 英文内容
lib/                    内容读取、AI 提示词、i18n、metadata
```

## 新增一篇内容

1. 在 `content/posts/` 新建 `xxx.mdx`
2. frontmatter 至少写 `title` / `description` / `date` / `tags`
3. 想要英文版就放到 `content/en/posts/xxx.mdx`
4. `/posts` 列表与 `sitemap.xml` 会自动包含它，不需要改代码

作品同理放在 `content/projects/`，可额外写 `link`（线上地址）与 `github`。frontmatter 里的 `type` 决定作品分类。

## 路由与语言

- 中文走根路径：`/`、`/posts`、`/projects`
- 英文带前缀：`/en`、`/en/posts`、`/en/projects`
- 中间件把中文请求内部 rewrite 到 `/zh`，而 `/zh/*` 对外一律 301 回无前缀地址，保证一个内容只有一个可抓取 URL

## 环境变量

只列变量名，值放在 `.env.local` 或 Vercel 项目设置里。完整说明见 [`.env.example`](.env.example)。

| 变量 | 是否必填 | 用途 |
| --- | --- | --- |
| `DEEPSEEK_API_KEY` | 必填 | 对话接口 |
| `ALLOWED_ORIGINS` | 建议 | 允许的来源 |
| `FREETTS_API_KEY` / `FREETTS_VOICE` | 可选 | 云端 TTS 兜底 |
| `INWORLD_API_KEY` / `INWORLD_VOICE_ID` | 可选 | TTS 备用供应商 |
| `INWORLD_TTS_KEY` / `INWORLD_TTS_VOICE` | 可选 | 低延迟流式语音 |
| `NEXT_PUBLIC_CHAT_TOKEN_BUDGET` / `NEXT_PUBLIC_CHAT_SUMMARY_TOKENS` | 可选 | 上下文预算 |
| `P9_HOUR_TOKEN_LIMIT` / `P9_DAY_TOKEN_LIMIT` / `P9_INPUT_TOKEN_WEIGHT` | 可选 | 单 IP 限流 |
| `KV_REST_API_URL` / `KV_REST_API_TOKEN` | 可选 | 跨实例共享存储，不配置时降级为进程内 |

## 版权

站点内容、作品与配图版权归鹿码人所有。代码仅作参考，不建议直接替换身份部署。
