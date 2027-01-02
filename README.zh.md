# DSH Shell

[English](README.md) | 简体中文

![DSH Shell](docs/social-preview.png)

给普通人用的全端 Personal Agent，基于 DeepSeek Harness，站点 dsh.xshell.app。用 NSH 编写，界面来自 ui.xshell，跨设备连接用
link.xshell。

DSH Shell 基于 DeepSeek Harness 构建，不是 DeepSeek 官方产品。

## 它是什么

你在默认 Space 里和 SuperAgent 说话。它自己回答，或者把事交给一个 Bot（研究员、撰稿人这样的职业角色），或者另开一个
Space，由牵头 Bot 带着几个 Bot 做事，你随时可以进去说话。你看得到谁在做、做到哪、结果是什么；只有需要你拍板时才会问你。它们给你做出来的东西（文档、网页、表格）每一版都留着。

一切都跑在你自己的电脑或 Linux 服务器上：你在那里装好 DeepSeek Harness 和 DSH Shell，手机、Web 和其他电脑上的
App 连到它。

## 进展

早期开发。桌面版 App 能找到你电脑上正在运行的 dsh，没有就启动一个，并保持连接；没有屏幕的电脑由 `dsh-shell` 做同样的事。dsh 插件负责让它登录，SuperAgent 也在里面：
它在你的默认 Space 里，把活派给 Bot（通用 Bot、研究员或撰稿人），再把结果带回来。别的 Space 由你新建，
填上名称和用途就行：一个 Bot 牵头，需要时它自己叫上其他 Bot；你也可以自己选谁在里面、用电脑上的哪些文件夹。这些以后都能改，事情办完了可以把 Space 收起来。你让 SuperAgent 转告某个 Space 的话，它会原话带到。手机上的 App 用这台电脑显示的配对码和它配对。两边都会显示你的 Space、任务和待你决定的事，并随变化更新；在每个 Space 里可以和牵头的
SuperAgent 或 Bot 说话，回答它的问题，批准或拒绝它要做的事。每一步做了什么都能查到；正在做任务的 Bot，你可以直接和它说话，也可以让它停下。它们会记住有助于替你办事的信息，你随时可以查看、更正和删除。你说一声，它们就会按时做事，比如每天早上送来新闻。它们交给你的文档、表格、网页和图片，每一版都能在 App 里打开。缺 dsh、插件或模型密钥时，桌面版 App 会一步步带你补上：DeepSeek Harness 用它给出的命令来装，其余的经你同意由它完成。桌面版关掉窗口后会留在菜单栏或托盘继续运行，退出会停下正在办的事时会先问你。它目前只在 macOS 和 Linux 上试过，其中关掉窗口后的部分只在 Linux 上试过。以下文档面向贡献者，只有英文：

- [docs/design/](docs/design/README.md)：产品、交互、领域模型、协议、插件和宿主
- [docs/reference/](docs/reference/README.md)：DSH 协议和登录 dsh 的方式现在的样子
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)：五个部分和仓库目录结构
- [docs/GLOSSARY.md](docs/GLOSSARY.md)：术语
- [docs/decisions/](docs/decisions/)：难以撤回的决定和理由

## 第一阶段目标

桌面版连上本机的 `dsh web`，完成一次对话和工具审批。

## 开发

```sh
bun install                      # 安装依赖，并启用提交钩子
bun run check                    # 检查格式、lint、类型和仓库自己的规则
bun run test                     # 跑各部分的测试
nsh run app                      # 打开 App，它能找到或启动你的 dsh，并让你的设备连接
cargo run -p dsh-shell -- run    # 没有屏幕时做同样的事
cargo run -p dsh-shell -- pair   # 在它运行时另开一个终端：显示配对码，供 App 扫描或粘贴
```

需要 [Bun](https://bun.com) 1.5 或更高版本、[Rust](https://rustup.rs) 和 [NSH](https://nsh.dev) CLI，版本写在 `package.json` 和
`rust-toolchain.toml` 里。Rust 测试会运行真实的 dsh：`bun install` 会装好它，但它需要
[Node.js](https://nodejs.org) 24（24.22.3 或更高）或 26.13.1 及以上。

### 没有屏幕的电脑

`dsh-shell install-service` 把 `dsh-shell run` 装成你自己的 systemd 服务，并沿用你给的选项。`dsh-shell status` 告诉你
是否一切正常、还缺什么，`dsh-shell pair` 让一台设备配对，`dsh-shell devices` 列出、重命名和移除设备。目前还没有安装包，
用 `cargo install --path cli` 安装。

## 许可

Apache-2.0。App X Shell 的名称和标志不在此许可之内，见 [NOTICE](NOTICE)。
