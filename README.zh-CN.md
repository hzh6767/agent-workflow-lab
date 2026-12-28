# Agent Workflow Lab

[English](README.md) · [下载离线版](https://github.com/hzh6767/agent-workflow-lab/releases/tag/v0.4.0) · [示例工作流](examples/citations.json)

用本地示例搭一条工作流，查看每一步输出，再用同一组问题对照修改前后的结果。示例用确定性的文本处理模拟各步骤。编辑器不调用模型，不需要密钥，数据留在当前页面。

## 从一个失败样例开始

1. 打开下载的 `Agent-Workflow-Lab.html`，或在完整源码目录打开 `index.html`。如果设备禁止打开本地网页，可使用获准的本地静态服务器。
2. 点 **Cases → Run cases**。初始结果是 2 项通过、1 项待复查。展开 **Missing context**，它没有提供笔记，最终答案也正确避开了指定短语，但第 5 步仍要求出现 `citation`，所以需要复查。
3. 点 **Step trace** 查看步骤，或者用 **Open tested case as draft** 把当时的图、输入、笔记和这条检查复制到独立草稿中复跑。时间戳工具使用新的运行时间。
4. 在原草稿中点 **Duplicate workflow**，把左边的笔记换成不相关的句子，再次运行所有样例。**Regressed** 表示原先通过的样例现在失败，**Fixed** 表示原先失败的样例现在通过。

## 添加和保存样例

- **Add case** 添加样例。必须有且只有一个 Input 节点。每个样例都会替换该节点的文本，最多 20 个样例。
- **Use separate notes** 可以单独指定笔记，留空就能测试没有资料的场景。未勾选时沿用当前草稿笔记。
- **Expected text** 填写预期文本。**Contains** 检查片段，**Whole word or phrase** 检查词语边界，**Full text** 检查完整文本。三种模式均忽略大小写。中文句子里查部分内容时优先用 **Contains**。
- **Must not match** 要求最终答案避开指定内容。图里的评估器仍按各自规则运行。任意一步中断都会标成 **Stopped**。
- **Use selected run** 把所选单次运行的输入、笔记和输出保存为新样例。请核对输出，再用它做参考答案。
- **JSON → Download current graph** 导出图、笔记和样例。点 **Open JSON file** 直接打开，或粘贴后点 **Import as draft**。旧文件省略笔记字段时会沿用当前草稿笔记。导出文件包含你输入的内容，请妥善保管。

批量检查完成后，**Download summary** 会单独导出 JSON 摘要，记录时间、样例编号和名称、结果、失败步骤和前后变化，不含输入、笔记和答案。分享前确认名称和编号里没有敏感信息。可把摘要里的 `at` 传给命令行的 `--at`，复现运行时间。

批量检查和单次运行分开统计。修改预期、输入、单独笔记或匹配方式会标为样例已修改。只改名称仍可前后比较。运行中修改内容、切换草稿或按 **Stop** 都会保留上次完整结果。页面刷新后内存中的草稿和历史会清空。

## 命令行检查

在源码目录使用 Node.js 18 或更新版本，无需安装其他包。

~~~sh
node run-cases.js examples/citations.json
node run-cases.js examples/citations.json --json --at 2025-07-03T00:00:00.000Z
npm test
npm run build
~~~

把示例路径换成导出的 JSON 文件，就能复跑自己的检查。`--at` 固定时间戳工具的 UTC 时间，精确到毫秒。全部通过时退出码为 0，有待复查或中断的样例时为 1，文件或参数错误时为 2。构建产物和校验值在 `dist` 目录。
