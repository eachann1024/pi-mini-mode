执行前请学习全局提示词 `~/AGENTS.md`。

## 执行与发布

- 本仓没有 `build` 脚本：改完后用 `npm run check` 代替全局要求的 `bun run build`。
- 不主动操作桌面。本地只加载仓库这份扩展（别和 npm 版同时装），改完在 Pi 执行 `/reload`；终端功能在 Pi 验收，浏览器只用于验收 `/pi-mini-mode-settings`。
- 发版只走 CI，没有本地发版命令：推送 `main` 后若触发路径有变化（以 `.github/workflows/publish.yml` 中的 `RELEASE_PATHS` 为准），`publish.yml` 自动发 npm 和 GitHub Release。失败时先看 Actions 和 npm 版本，修真实原因并补齐失败步骤；只改工作流时从 `main` 手动触发。

## 提交与推送

- 改动验收后直接提交并推送 `main`，无需询问：先保留未提交工作，`git fetch origin` 并合入 `origin/main`，逐项解决冲突（保留双方有效改动），再只原子提交本任务改动，提交说明用英文。
- 推送被拒就重新同步、复核后重试，最多 3 次；仍失败就停下，报告冲突详情。不强制推送，不覆盖无关工作。
