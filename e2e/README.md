# 自动化用户旅程

Playwright 驱动 **Ait 桌面版** 和同一安装包中的 Web 前端。测试按界面上看到的内容和工作区里的文件验收。不读 Ait 的数据库、日志或私有接口。对应的人工用例见 [journeys/](../journeys/)，判定规则见[测试方案](../TEST_PLAN.md)。

## 运行

Linux 需要 Node 22+、Python 3.10+、Git 和 `curl`。无显示器时，Electron 用 `xvfb-run`。

```sh
cd e2e
npm ci
npx playwright install --with-deps --only-shell chromium
AIT_APP=/path/to/linux-unpacked/Ait.bin xvfb-run -a npx playwright test   # 测试自己构建的桌面版
AIT_RELEASE=v0.3.27 xvfb-run -a npx playwright test   # 下载并测试指定的 GitHub Release
xvfb-run -a npx playwright test            # 不设置时下载最新的 GitHub Release
```

只跑新增旅程时，在 `e2e/` 下执行以下命令。直连用例使用无头 Chromium，无需桌面显示器。macOS 上先运行 `npm ci` 和 `npx playwright install --only-shell chromium`，再将 `AIT_APP` 设为 `/Applications/Ait.app/Contents/MacOS/Ait`。

```sh
AIT_APP=/path/to/linux-unpacked/Ait.bin npm test -- j22 j23 j24 j25 j26 j27 j28 j29 j30 e01
```

默认启动包内的 `resources/bin/aitd`，在回环地址提供 `resources/app-dist`，用界面中的 Direct connection 连接。macOS 对应目录为 `Contents/Resources`。非标准布局可另外设置 `AITD_BIN`、`AIT_WEB_DIST`，已有 Chromium 可设 `AIT_CHROMIUM`。直连用例使用独立的临时目录与端口，多个客户端分别使用全新的浏览器上下文。结束时关闭客户端、停止主机并移除临时主目录。

从 ait 源码构建桌面版（与 [Journeys](../.github/workflows/release-journeys.yml) 工作流相同，需要 Rust 和 Node 26）：

```sh
cd ait
cargo build --locked -p daemon --bin aitd
npm ci && npm run build:desktop-assets
cd apps/desktop
AITD_BIN=../../target/debug/aitd node scripts/prepare-daemon.mjs
npm run build:main
npm exec -- electron-builder --config electron-builder.yml --linux dir --x64 --publish never
# 桌面版位于 apps/desktop/release/linux-unpacked/Ait.bin
```

结果写入仓库根目录已忽略的 `runs/`：

- `runs/journeys-<版本>.md`：每条测试的状态、最早偏离步骤或未执行原因，以及“发现”列表；
- `runs/e2e-report/`：Playwright HTML 报告，含失败截图和步骤；
- `runs/e2e-results/<用例>/app-*.log`：桌面版输出，供排查。

[Journeys](../.github/workflows/release-journeys.yml) 工作流每天 19:00 UTC 从 ait main 构建桌面版并运行默认自动化测试；手动运行时可以指定 ait 的分支或提交，或用 `release:<tag>` 测试已发布版本。结果附在运行页面的摘要和产物里。

## 判定

- **FAIL**：违反旅程文档中的必验结果，例如审批看不出要改哪个文件、写入结果和决定不符。同一旅程的多处问题用 `expect.soft` 一并列出，后续步骤继续执行。
- **观察**：值得人工判断的体验问题，不让运行失败，例如 Linux 上出现 macOS 才有的文案。用 `observe()` 记录。
- **NOT_RUN** 表示缺少[专用测试环境](LAB.md)。默认的 27 条测试中，16 条运行桌面版，8 条运行直连，另外 3 条需要专用环境。J27 分开报告开关持久化和实际委派。

直连结果只覆盖该构建上的相应行为，托管 Web、登录授权和手机真机另测。

Ait 启动时读取登录 shell 的环境。桌面旅程用户的登录 shell 是 [support/user-shell](support/user-shell)：不读系统和个人 profile，PATH 就是旅程给的那一份，不受跑测试的机器上装了什么影响。

桌面和直连旅程使用全新的用户目录（`HOME`）和一份 `tools/prepare.py fixture` 生成的样例项目，两者都在系统临时目录下：样例不在本仓库的 Git 检出里，工作树路径也不会长到在终端里折行。终端输出通过界面上的终端读取（`runInTerminal`），和用户看到的一致。用户目录里不会出现开发机上已安装的 Agent CLI。

## Agent

默认由脚本替身 [agent/codex](agent/codex) 扮演用户安装的 Codex CLI：Ait 像对真实 CLI 一样以 `codex app-server` 启动它。替身按旅程提示词工作：读取提示中提到的文件并回复内容，记住上次报告的数字，写文件前请求审批，在工作区运行 `sh wait.sh X` 并可被停止。作为工作区 Bot 时，它像模型调用工具一样通过 Ait 交给它的 MCP 服务新建 Agent（`agent_create`），在 Agent 结束的通知里读取结果（`agent_activity_read`）再转告用户。J30 通过同一 MCP 服务报告受阻和提交结果（`ticket_report`），收到用户答案后才读文件。

替身默认每次写文件前都请求审批，以便覆盖审批流程。`user.launch({ agentAsks: false })` 让它像 Codex 一样：沙箱允许的写入和命令直接执行，用于无人值守的定时任务和 Bot 交办的执行者。直连用例中仅 J29 启用此模式。

真实 Agent 选项只适用于桌面测试。直连测试固定使用脚本替身。已登录 Agent CLI 的机器上可运行：

```sh
AIT_JOURNEY_REAL_AGENT=1 AIT_JOURNEY_PROVIDER=Codex AIT_JOURNEY_MODEL="<模型显示名>" xvfb-run -a npx playwright test j01 j02 j07 j10
```

真实模型的回复措辞不固定，个别断言可能需要人工复核。

## 已自动化

| 旅程 | 自动化范围 |
| --- | --- |
| E01 | 专用环境按预定到期和恢复时间核对远端限制、本机写入及历史延续。仅用于产品探索 |
| J01 | 全部步骤（Linux 桌面版） |
| J02-A / J02-B | 单台桌面完成：从任务总览允许或拒绝写入，核对会话、文件和重启后的状态。换到 Mobile、Web 的接力仍需人工 |
| J03 | 全部步骤（Desktop）：在工作区设置启用 Bot，Bot 新建 Agent 读文件并转告；关闭标签、切换工作区后找回对话和任务；用户把任务标记完成后从最近关闭的任务找回。Web、Mobile 仍需人工 |
| J05 | 全部步骤：重名目录被拒，新目录的终端 `pwd`、写入、重启后复查都在界面终端中完成 |
| J06 | 全部步骤：用户起初没有任何 Agent CLI（`user.launch({ agent: false })`），之后把替身装进 `~/.local/bin`（`user.installAgent()`），在 设置 → Providers 刷新后回到原项目 |
| J07 | 全部步骤，“终端检查”改为直接检查工作区文件 |
| J09 | 全部步骤：在 Bot 设置关闭“Create agents”后委派被拒且没有任务和执行者，重新打开后旧请求不自动补做，新请求只委派一次 |
| J10 | 步骤 1、2、4、5（跳过在终端中执行 `pwd`） |
| J11 | 全部步骤：从 GitHub 克隆本仓库（可用 `AIT_JOURNEY_CLONE_REPO` 换成其他公开仓库），预期分支、提交和 README 首行在开始时从远端读取；需要能访问 github.com |
| J13 | 全部步骤：原目录和两个新工作树的终端分别核对路径、分支、提交和变更，切换后不串 |
| J14 | 全部步骤：两轮消息在同一会话，用户在界面终端亲自运行 `sh verify.sh` 看 FAIL/PASS 和退出码 |
| J16-A | 全部步骤：用“Enable Bot”开关暂停和恢复。暂停期间 Ait 关闭 Bot 对话、不提供打开入口，设计中的“历史可读”记为观察 |
| J16-B | 全部步骤：取消任务的提示是系统原生对话框；取消后执行者仍在运行，在执行者会话单独停止 |
| J18 | 全部步骤：先在 设置 → Overview 打开“Keep daemon running after quit”，用固定间隔、只运行 1 次的计划，关闭客户端期间按时执行，重开后核对文件和 Finished 列表 |
| J21 | 全部步骤：工作树有未提交修改时归档先弹确认框（系统原生对话框，由 `user.nativeDialogs()` 读取、`answerNativeDialog()` 点击），取消后修改仍在，确认后只收起目标 |
| J22 | 运行中排队、修改、保留草稿，重开后核对请求与文件 |
| J23 | 外部改写、保留未保存内容、取消与确认重载、合并保存 |
| J24 | 两个客户端中仅一端离线，拒绝旧请求并发起新审批，恢复后观察 60 秒再批准 |
| J25 | 替身 CLI 创建两段历史，只导入一段，追问核对原代号和正确目录中的数字 |
| J26 | 直连独立 `aitd`，停止并重启，使用工作区终端两次写入，核对完整文件。设备登录与注销另测 |
| J27 | 默认核对开关初值、跨客户端保存与撤销。双主机测试另验拒绝、授权和远端回报 |
| J28 | 专用环境移除群成员，核对 Agent 停止、旧页与刷新后的权限、留组成员原终端写入。用共享文件观察新内容，终端旁观和输入限制另测 |
| J29 | 计划间隔缩为 25 秒，手动成功后跨过两个间隔，核实历史和文件均只有一次 |
| J30 | 第一个客户端发起 Bot 委派，另一个回答，核实原执行者的结果、任务历史和 Bot 转述 |

新增旅程时，在 `journeys/` 下按文档步骤写 `test.step`，定位元素只用界面上可见的文字和角色。
