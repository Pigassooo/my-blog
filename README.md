# Orion 的个人网站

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
| `src/content/projects/` | 准备公开的作品案例。设为 `featured: true` 后可出现在首页。 |
| `src/content/writing/` | 准备公开的文章。按日期倒序列出，首页显示最新三篇。 |
| `src/data/profile.ts` | 姓名、GitHub 和可选的个人介绍、联系邮箱、简历路径。 |
| `src/layouts/`、`src/components/`、`src/pages/` | 站点布局、可复用组件和页面。 |

正式发布作品或文章时，在对应的公开目录中添加一个 Markdown 文件，在文件头填写 `title`、`summary`、`date`（如 `2026-12-02`）。`tags` 为可选的标签数组。作品还支持 `role`、`repoUrl` 和 `demoUrl`。文件名以及子目录组成页面地址，选用稳定的名称可以保留分享链接。

同篇文章的配图可放在 Markdown 旁边，通过相对路径引用。公开简历放在 `public/`，在资料文件中将 `resumePath` 填为相对该目录的路径，例如 `resume.pdf`。

## GitHub Pages

将仓库的 **Settings → Pages → Source** 设为 **GitHub Actions**。合并到默认分支后，工作流执行 `npm ci`、类型检查和静态构建，上传 `dist/` 并部署。拉取请求只运行检查和构建。网站基路径在 `astro.config.mjs` 中配置。
