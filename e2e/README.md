# 自动化用户旅程

Playwright 驱动 **Ait 桌面版**、同一安装包中的直连前端和 Web Console。真机通知通过 Appium 驱动系统设置、锁屏界面和 Ait。测试按界面上看到的内容和工作区里的文件验收。不读 Ait 的数据库、日志或私有接口。对应的人工用例见 [journeys/](../journeys/)，判定规则见[测试方案](../TEST_PLAN.md)。

## 运行

Linux 需要 Node 22+、Python 3.10+、Git 和 `curl`。无显示器时，Electron 用 `xvfb-run`。

```sh
cd e2e
npm ci
npm run typecheck && npm run test:helpers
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
npm run build:web-console --workspace=@ait/mobile
export AIT_SOURCE_DIR="$PWD"
cd apps/desktop
AITD_BIN=../../target/debug/aitd node scripts/prepare-daemon.mjs
npm run build:main
npm exec -- electron-builder --config electron-builder.yml --linux dir --x64 --publish never
# 桌面版位于 apps/desktop/release/linux-unpacked/Ait.bin
```

`AIT_SOURCE_DIR` 指向以上 Ait 源码的根目录。J04、J12、J20、J26 在线用例在本机启动 Ait 附带的隔离登录与中继测试服务。用例用浏览器注册、登录并确认 `aitd login` 显示的设备码，独立的主机使用不同用户目录和真实的守护进程。仅有安装包时这四项标记为 `NOT_RUN`。运行专用服务的方式见 [LAB.md](LAB.md)。

结果位于仓库根目录已忽略的 `runs/`。

- `runs/journeys-<版本>.md`：每条测试的状态、最早偏离步骤或未执行原因，以及“发现”列表；
- `runs/e2e-report/` 为 Playwright HTML 报告，含步骤和手动附加的截图。设置专用服务或实验室账号后，默认仅输出简要报告，避免保存邀请链接和外部身份。
- `runs/e2e-results/<用例>/app-*.log`：桌面版输出，供排查。

[Journeys](../.github/workflows/release-journeys.yml) 工作流每天 19:00 UTC 从 ait main 构建桌面版并运行默认自动化测试；手动运行时可以指定 ait 的分支或提交，或用 `release:<tag>` 测试已发布版本。结果附在运行页面的摘要和产物里。

## 判定

- **FAIL**：违反旅程文档中的必验结果，例如审批看不出要改哪个文件、写入结果和决定不符。同一旅程的多处问题用 `expect.soft` 一并列出，后续步骤继续执行。
- **观察**：值得人工判断的体验问题，不让运行失败，例如 Linux 上出现 macOS 才有的文案。用 `observe()` 记录。
- **NOT_RUN** 表示缺少[专用测试环境](LAB.md)。41 条用例中，源码构建默认执行 33 条（16 条桌面、13 条直连、4 条 Web 登录与中继）。另 8 条需要专用环境。J27 的开关与双主机委派、J28 的协作者与只读成员分别报告。

自动化覆盖 J01–J30 全部 33 个分支和探索项 E01。每条只对实际运行的环境负责，124 个设备组合见[矩阵](../README.md)。

Ait 启动时读取登录 shell 的环境。桌面旅程用户的登录 shell 是 [support/user-shell](support/user-shell)：不读系统和个人 profile，PATH 就是旅程给的那一份，不受跑测试的机器上装了什么影响。

桌面和直连旅程使用全新的用户目录（`HOME`）和一份 `tools/prepare.py fixture` 生成的样例项目，两者都在系统临时目录下：样例不在本仓库的 Git 检出里，工作树路径也不会长到在终端里折行。终端输出通过界面上的终端读取（`runInTerminal`），和用户看到的一致。用户目录里不会出现开发机上已安装的 Agent CLI。

## 确认框与归档风险

J16-B 与 J21 各跑桌面和 Web 两次。Web 通过 Playwright 直接读取浏览器的确认框，在验证文案后接受或取消。桌面版的系统弹窗在网页之外。这两条桌面用例使用 Electron 系统对话框适配器，核对 Ait 交给系统的文案和按钮并按标签返回选择。实际操作系统的绘制、快捷键和焦点需单独验证。两条路径均检查用户操作后的任务状态或真实文件。

J21 默认核实终端里的 Git Diff 和提交按钮都已就绪。要复现[侧栏出现改动后立即归档的风险](../UX_REVIEW.md)，只在一次性样例中运行以下命令。此模式仍要求出现确认框，若未确认就删除工作树，测试会失败。

```sh
AIT_JOURNEY_ARCHIVE_EARLY=1 AIT_APP=/path/to/Ait.bin npm test -- j21
```

## Agent

默认由脚本替身 [agent/codex](agent/codex) 扮演用户安装的 Codex CLI：Ait 像对真实 CLI 一样以 `codex app-server` 启动它。替身按旅程提示词工作：读取提示中提到的文件并回复内容，记住上次报告的数字，写文件前请求审批，在工作区运行 `sh wait.sh X` 并可被停止。作为工作区 Bot 时，它像模型调用工具一样通过 Ait 交给它的 MCP 服务新建 Agent（`agent_create`），在 Agent 结束的通知里读取结果（`agent_activity_read`）再转告用户。J30 通过同一 MCP 服务报告受阻和提交结果（`ticket_report`），收到用户答案后才读文件。J27 在本机隔离服务上使用 [peer_tools.py](agent/peer_tools.py) 调用 Ait 提供的主机和工作区列表、委派、等待与读取执行结果的工具。源端不直接打开目标机器的文件。

替身默认每次写文件前都请求审批，以便覆盖审批流程。`user.launch({ agentAsks: false })` 让它像 Codex 一样：沙箱允许的写入和命令直接执行，用于无人值守的定时任务和 Bot 交办的执行者。直连用例的 J16-B 和 J29 启用此模式。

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
| J02-A / J02-B | 从桌面任务总览允许或拒绝写入并重启核对。另用三个独立浏览器上下文发起、在窄屏端决定、从第三端核对真实 Git Diff 和刷新结果。原生手机另测 |
| J03 | 全部步骤（Desktop）：在工作区设置启用 Bot，Bot 新建 Agent 读文件并转告；关闭标签、切换工作区后找回对话和任务；用户把任务标记完成后从最近关闭的任务找回。Web、Mobile 仍需人工 |
| J04 | 空账号注册登录，核对无主机提示，通过设备码授权，检查原工作区、终端路径和文件，刷新后确认只有一台主机 |
| J05 | 全部步骤：重名目录被拒，新目录的终端 `pwd`、写入、重启后复查都在界面终端中完成 |
| J06 | 全部步骤：用户起初没有任何 Agent CLI（`user.launch({ agent: false })`），之后把替身装进 `~/.local/bin`（`user.installAgent()`），在 设置 → Providers 刷新后回到原项目 |
| J07 | 在工作区终端核对 A、B 均已启动，任务总览按项目筛选，仅停止 A，再从原终端放行 B，重开两段会话核对结果 |
| J08 | 切断远端已有连接，工作电脑批准并核对 Diff，原端自动重连后再刷新，无重复请求或写入 |
| J09 | 全部步骤：在 Bot 设置关闭“Create agents”后委派被拒且没有任务和执行者，重新打开后旧请求不自动补做，新请求只委派一次 |
| J10 | 无效目录报错、修正、在终端执行 `pwd`、重复添加和重启去重 |
| J11 | 全部步骤：从 GitHub 克隆本仓库（可用 `AIT_JOURNEY_CLONE_REPO` 换成其他公开仓库），预期分支、提交和 README 首行在开始时从远端读取；需要能访问 github.com |
| J12 | 同一账号下两台真实主机均有 demo，按别名切换，仅 H2 写入，检查两边文件和 Git 状态 |
| J13 | 全部步骤：原目录和两个新工作树的终端分别核对路径、分支、提交和变更，切换后不串 |
| J14 | 全部步骤：两轮消息在同一会话，用户在界面终端亲自运行 `sh verify.sh` 看 FAIL/PASS 和退出码 |
| J15-A / J15-B | 使用专用真机核对通知权限，分别从真实锁屏通知和禁用通知后的任务总览进入，手机拒绝后工作电脑同步 |
| J16-A | 全部步骤：用“Enable Bot”开关暂停和恢复，暂停期间 Bot 对话关闭且不可打开 |
| J16-B | 桌面和 Web 逐一核对取消任务的提示，取消后执行者仍在运行，在执行者会话单独停止 |
| J17 | 通过专用 Telegram Web K 私聊交办，对照两端消息、Ait 历史和关联 Agent，60 秒内无误投或重投 |
| J18 | 客户端关闭期间验证文件写入和触发时间，重开后从唯一成功的历史记录进入执行者，再跨过下一周期刷新，检查没有重复写入或下一次触发 |
| J19 | 在隔离服务邀请只读访客，验证原会话、终端输出和输入限制，撤回后核对原页和旧链接 |
| J20 | 在同一浏览器退出并换账号，检查主机、任务、历史、搜索、后退和旧链接，另一客户端验证原账号仍可用 |
| J21 | 桌面和 Web 从终端确认未提交的修改，检查归档提示中的分支和风险。取消后修改仍在，确认后仅移除目标工作树，重开复查主工作区 |
| J22 | 运行中排队、修改、保留草稿，重开后核对请求与文件 |
| J23 | 外部改写、保留未保存内容、取消与确认重载、合并保存 |
| J24 | 两个客户端中仅一端离线，拒绝旧请求并发起新审批，恢复后观察 60 秒再批准 |
| J25 | 替身 CLI 创建两段历史，只导入一段，追问核对原代号和正确目录中的数字 |
| J26 | 直连独立 `aitd`，停止并重启，使用工作区终端两次写入，核对完整文件。另用在线服务通过设备登录后停机、重启、确认无需再次授权 |
| J27 | 默认核对开关初值、跨客户端保存与撤销。双主机测试验证授权前拒绝，授权后只有 H2 执行一次并带回 H2 的数字，然后恢复开关 |
| J28 | 协作者用例检查两位成员自己的终端、旁观限制、移除后任务停止及 B 的原终端。独立只读用例检查移除后只有 B 能继续收到所有者终端的新输出 |
| J29 | 计划间隔缩为 25 秒，手动成功后跨过两个间隔，核实历史和文件均只有一次 |
| J30 | 两个客户端找到同一执行者的提问，第二端回答，第一端核对结果。两端重开检查同一任务和唯一的回答，关闭后两端均无待办 |

新增旅程时在 `e2e/journeys/` 添加对应的 `jNN-*.spec.ts`，测试标题以矩阵分支 ID 和空格开头。按文档步骤写 `test.step`，优先定位可见的文字和角色。`npm run test:helpers` 分别在源码与安装包模式下用 Playwright 收集用例，检查缺失的分支和意外跳过。CI 还会拒绝 `.only` 和运行时跳过的必跑用例。
