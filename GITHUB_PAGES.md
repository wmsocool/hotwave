# GitHub Pages 发布说明

本项目通过 GitHub Actions 发布到 GitHub Pages，并会按小时自动刷新静态数据。

## 发布方式

1. 将项目推送到 GitHub 仓库的 `main` 或 `master` 分支。
2. 在仓库打开 **Settings → Pages**。
3. 将 **Source** 设置为 **GitHub Actions**。
4. 等待 **Actions → Deploy Hotwave to GitHub Pages** 完成。
5. 在 workflow 的部署结果中打开网站地址。

## 自动采集与发布

工作流每小时在 UTC 的第 17 分钟运行一次，也可以在 Actions 页面手动点击 **Run workflow**。每次运行会：

1. 从已配置的公开 RSS / JSON 数据源采集内容；
2. 运行媒体智能体筛选图片和视频；
3. 导出 `public/hot-feed.json`；
4. 构建并重新部署 GitHub Pages。

GitHub Actions 的定时任务可能有几分钟延迟，不保证精确整点执行。数据源失败时，工作流会失败而不会发布不完整的静态数据。

## GitHub Pages 版本的限制

GitHub Pages 只能托管静态文件，不能长期运行 `npm run agent`、Node.js API 或本地定时器。因此 Pages 使用每轮工作流生成的静态 JSON；页面本身不直接请求 `/api/hot-feed`。

AI 摘要默认关闭。若要在工作流中启用，需要在仓库 **Settings → Secrets and variables → Actions** 添加 `ANTHROPIC_API_KEY`，并修改 workflow 的 AI 配置。启用后会产生 Anthropic API 费用。

需要常驻 Node API、精确的后台定时器或更长历史数据存储时，应把后端单独部署到支持 Node.js 的平台。
