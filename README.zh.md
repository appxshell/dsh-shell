# DSH Shell

[English](README.md) | 简体中文

![DSH Shell](docs/social-preview.png)

给普通人用的全端 Personal Agent，基于 DeepSeek Harness，站点 dsh.xshell.app。用 NSH 编写，界面来自 ui.xshell，跨设备连接用
link.xshell。

DSH Shell 基于 DeepSeek Harness 构建，不是 DeepSeek 官方产品。

## 它是什么

你和 SuperAgent 说话。它自己回答，或者把事交给一个 Bot（研究员、写作这样的职业角色），或者开一个 Space：一个由牵头 Bot
带着几个 Bot 做事的聊天室，你随时可以进去说话。你看得到谁在做、做到哪、结果是什么；只有需要你拍板时才会问你。它们给你做出来的东西（文档、网页、表格）每一版都留着。

一切都跑在你自己的电脑或 Linux 服务器上：你在那里装好 DeepSeek Harness 和 DSH Shell 的服务端，手机、Web 和其他电脑上的
App 连到它。

## 进展

设计阶段。仓库里现在是设计和架构，还没有代码。以下文档面向贡献者，只有英文：

- [docs/design/](docs/design/README.md)：产品、交互、领域模型、协议、插件和服务端
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)：五个部分和仓库目录结构
- [docs/GLOSSARY.md](docs/GLOSSARY.md)：术语
- [docs/decisions/](docs/decisions/)：难以撤回的决定和理由

## 第一阶段目标

桌面版经服务端连上本机的 `dsh web`，完成一次对话和工具审批。

## 开发

```sh
make hooks   # 每次提交时格式化暂存的文件，每个克隆做一次
make check   # 检查 Markdown 和 JSON 的格式
make fix     # 格式化 Markdown 和 JSON
```

## 许可

Apache-2.0。App X Shell 的名称和标志不在此许可之内，见 [NOTICE](NOTICE)。
