# GitHub Pages 发布说明

本项目可以通过 GitHub Actions 自动发布到 GitHub Pages。

## 发布方式

1. 将项目推送到 GitHub 仓库的 `main` 或 `master` 分支。
2. 在仓库打开 **Settings → Pages**。
3. 将 **Source** 设置为 **GitHub Actions**。
4. 等待 **Actions → Deploy Hotwave to GitHub Pages** 完成。
5. 在 workflow 的部署结果中打开网站地址。

## GitHub Pages 版本的限制

GitHub Pages 只能托管静态文件，不能运行 `npm run agent`、Node.js API、定时采集或 AI 后端。因此 Pages 版本会自动使用前端内置的示例数据，不会读取 `/api/hot-feed`。

需要实时采集、媒体智能体或 AI 摘要时，应继续运行 Node 服务，或将后端单独部署到支持 Node.js 的平台。
