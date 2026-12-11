# 自动同步上游与发版

[Sync upstream stable release](https://github.com/xiongwc/tokease-switch/actions/workflows/sync-upstream-release.yml) 每小时的第 17 分钟检查 `farion1231/cc-switch` 的最新正式 Release，也可以在 Actions 页面手动运行。GitHub 的定时任务可能延迟；长期无仓库活动时可能被 GitHub 暂停。

流程：

1. 比较 `.github/upstream-release.json`，跳过已同步版本、预发布和草稿。
2. 合并上游 Release 对应的提交，保留 fork 的 `.github/workflows`、`.github/actions` 和 Tokease 配置。仅自动处理版本号、包名称以及历史更新摘要的同名冲突；业务代码或依赖冲突会终止本次同步，不推送、不发版。
3. 使用大于当前 fork 和上游版本的下一个补丁号。例如当前 fork 为 `4.0.53`，上游发布 `4.0.53` 时，fork 发布 `4.0.54`；上游发布 `4.1.0` 时，fork 发布 `4.1.1`。自动生成发版说明和应用内更新摘要，记录上游标签和提交。
4. 检查 Tokease 预设及发布身份后推送 main，显式触发完整 CI。使用 `GITHUB_TOKEN` 的 push 不会触发其他 push 工作流，因此这里使用 `workflow_dispatch`。
5. 只有 CI 成功、main 仍指向同一个同步提交，才创建版本标签并启动正式构建。Release 工作流会再次验证同一提交的完整 CI，并验证所有平台产物、包身份和更新签名，再公开 Release。

Tokease 的地址、预设、产品名、应用 ID、更新地址和公钥由测试保护。上游改变相关结构或破坏兼容性时，CI 会停止发布，需要人工适配。

运行不需要额外 PAT，使用本仓库 `GITHUB_TOKEN`（`contents: write`、`actions: write`）和既有 `TAURI_SIGNING_PRIVATE_KEY` Secret。保留 fork 的工作流可避免引入上游的发版目标和所需 Secrets。签名私钥不会进入 Git。

合并冲突在 Actions 失败日志中列出。处理冲突并准备版本后，手动运行完整 CI；普通代码提交不会自动发版。自动同步提交的 CI 或构建失败时，可在 Actions 页面重跑失败任务；手动发版需要选择对应版本标签、设置 `publish=true`，并提供该提交已成功的完整 CI `validation_run_id`。版本标签只允许指向该版本的提交。

手动运行 Release 时 `publish` 默认是 `false`，只构建和上传 Actions 产物，不公开发布。

参考：[GitHub Token 的工作流触发规则](https://docs.github.com/en/actions/concepts/security/github_token)、[GitHub 定时任务语法](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax)。
