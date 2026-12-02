# 张峰 · Orion Zhang

用 Astro、TypeScript 和 Markdown 构建，发布到 GitHub Pages 的 `/my-blog/`。

## 本地运行

使用 Node.js 24（24.14 或以上）和 npm。

```sh
npm ci
npm run dev
```

打开终端显示的本地地址，进入 `/my-blog/`。用 `npm run check` 做类型检查，`npm run build` 生成静态站点，`npm run preview` 查看构建结果。

## 内容放在哪里

| 目录或文件 | 用途 |
| --- | --- |
| `drafts/` | 保存完整旧稿、笔记和配图，保留原有相对路径。`_legacy/` 保存 MkDocs 配置和旧构建快照。整个目录都在网站构建范围之外。 |
| `src/content/projects/` | 准备公开的作品案例，从首页底部的「作品集」进入。 |
| `src/content/writing/` | 准备公开的文章，从首页底部的「文章」进入，按日期倒序列出。 |
| `src/data/experience.ts` | 首页的学习、实习和项目经历。每段星图的两个端点各有一个可选的 `description`，填写中文介绍即可，留空时显示「——」。 |
| `src/data/profile.ts` | GitHub、个人介绍、联系邮箱和简历路径。站点与翻译接口共用的中英文姓名保存在同目录的 `author-name.mjs`。 |
| `src/layouts/`、`src/components/`、`src/pages/` | 站点布局、可复用组件和页面。 |

正式发布作品或文章时，在对应的公开目录中添加一个 Markdown 文件，在文件头填写 `title`、`summary`、`date`（如 `2026-12-02`）。`tags` 为可选的标签数组。作品还支持 `role`、`repoUrl` 和 `demoUrl`。文件名以及子目录组成页面地址，选用稳定的名称可以保留分享链接。

同篇文章的配图可放在 Markdown 旁边，通过相对路径引用。公开简历放在 `public/`，在资料文件中将 `resumePath` 填为相对该目录的路径，例如 `resume.pdf`。

## GitHub Pages

将仓库的 **Settings → Pages → Source** 设为 **GitHub Actions**。合并到默认分支后，工作流执行 `npm ci`、类型检查和静态构建，上传 `dist/` 并部署。拉取请求只运行检查和构建。网站基路径在 `astro.config.mjs` 中配置。

## 中英文切换

文章与作品只需维护中文。读者点击 **English** 后会留在当前页面。导航、日期和姓名立即切换。已发布的正文由 Cloudflare Worker 按需向 DeepL 请求英文译文。加载失败时保留中文并提供重试。切换会记住语言偏好，带 `?lang=en` 的站内链接也可以直接分享。

构建会在 `dist/_translations/` 生成公开内容清单。Worker 校验页面路径和内容版本，仅翻译清单中的文本，保留链接目标和代码。每份译文存入 Cloudflare KV，同一版本可供后续访客复用。修改中文后会生成新版本。只有固定界面文案的页面直接切换，无需请求 Worker。

### 连接生产服务

1. 准备 DeepL API Free 或 Pro 的密钥。在仓库的 `worker/` 目录登录 Cloudflare 并部署 Worker，Wrangler 会为 `TRANSLATIONS` 创建或关联 KV。

   ```sh
   cd worker
   npx wrangler@4 login
   npx wrangler@4 deploy
   npx wrangler@4 secret put DEEPL_AUTH_KEY
   ```

   在 Wrangler 的交互提示中输入密钥。Worker 会按密钥类型选择 DeepL Free 或 Pro 接口。`wrangler.jsonc` 中的 `SITE_URL` 指向博客在 GitHub Pages 上的完整根地址。

2. 在 GitHub 仓库 **Settings → Secrets and variables → Actions → Variables** 中添加仓库变量 `PUBLIC_TRANSLATION_ENDPOINT`，将值设为实际部署的 Worker HTTPS 地址加 `/translate`。这个变量是公开接口地址。DeepL 密钥仅存放在 Worker Secret。
3. 将本次改动合并到默认分支，或在已合并后重新运行 GitHub Pages 工作流。在一篇已发布的中文文章中点击 **English**，确认正文出现英文和机器翻译标记，再切回中文核对。以后发布新文章沿用原有 Pages 流程。修改 Worker 代码时，在 `worker/` 目录重新部署它。

### 本地联调

在仓库根目录的 `.env.local` 中设置 `PUBLIC_TRANSLATION_ENDPOINT=http://127.0.0.1:8787/translate`，在 `worker/.dev.vars` 中设置自己的 `DEEPL_AUTH_KEY`。这两个文件都被 Git 忽略。分别运行以下命令，打开 `http://127.0.0.1:4321/my-blog/`。

```sh
# 仓库根目录
npm run dev -- --host 127.0.0.1 --port 4321

# 另一个终端，从仓库根目录进入 Worker
cd worker
npx wrangler@4 dev --local --port 8787 --var SITE_URL:http://127.0.0.1:4321/my-blog/
```

本地配置了真实密钥后，对新内容的翻译会使用 DeepL 配额。运行 `npm test` 可用模拟响应验证内容提取、缓存、失败重试和批量翻译。
