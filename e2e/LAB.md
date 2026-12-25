# 专用环境的在线旅程

源码 CI 不提供真机、外部私聊、完整分享服务或专用账号。J15-A/B、J17、J19、J27 双主机委派、J28 和 E01 在缺少条件时分别列为 `NOT_RUN`。J27 的开关测试默认执行。

**J28 会实际移除一名成员。** 只在可整体销毁的测试环境中运行。在线用例接受本机回环地址或使用 HTTPS 的 `.test` 域名。地址指向专用部署，不使用生产账号、真实团队、真实试用或付款。准备好每次运行后销毁的测试主机和群组，重复运行前重新准备样例、账号和授权。

## J19 只读分享和撤回

使用可整体销毁的本机 Ait 服务、独立数据库、同源 Web Console 以及带测试登录的账号控制台。服务仅监听 `127.0.0.1`，支持 `/login?client=1`、`/auth/device`、`/dash/share-invite` 和真实中继。禁用对外邮件投递。登录页须提供「测试登录」，使用隔离的 `example.test` 地址。测试自己生成两个账号和样例目录，从工作区的分享对话框创建邀请，并在另一浏览器中接受。结束后销毁服务和测试数据。不要将测试登录暴露到公网。

```sh
cd e2e
AIT_APP=/path/to/linux-unpacked/Ait.bin AIT_JOURNEY_CENTER=http://127.0.0.1:8080 npm test -- j19
```

## 准备与执行

1. 使用 [fixture 命令](../fixtures/README.md) 创建各自独立的 demo。把主机上的工作区挂载给测试进程，配置中的 `demo` 是运行 Playwright 的机器可读的绝对目录，内有 `marker.txt` 和初始内容为 pending 的 `status.txt`。工作区终端使用 POSIX shell。
2. 在隔离环境登录，保存测试账号的 Playwright `storageState` 文件。需要 IndexedDB 登录态时在保存时启用 `indexedDB: true`。账号权限、工作区和模型须预先可用。用新上下文加载该文件后，`url` 应直接打开约定的工作区或会话。前端用英文，群组管理页用中文。断言只读取界面和样例目录。
3. 将下面示例中要跑的配置段写入仓库外的 JSON 文件或已忽略的 `runs/lab.json`。替换示例地址、时间、账号和路径。缺少的段会跳过。登录态文件放在仓库外，仅供测试用户读取，勿随报告发布。
4. 按 [运行说明](README.md) 安装依赖。在 `e2e/` 中运行选定的测试。只跑双主机委派可把筛选条件改为 `双主机`。保留专用环境的默认简要报告，避免 trace、录屏、详细动作日志或分享原始登录链接。运行前确认时间和测试账号仍有效。

```sh
AIT_APP=/path/to/linux-unpacked/Ait.bin AIT_JOURNEY_LAB=../runs/lab.json \
  npm test -- --grep '双主机|J28|E01'
```

```json
{
  "J15": {
    "A": {
      "owner": { "url": "https://app.ait.test/approval", "state": "/lab/owner.json" },
      "demo": "/lab/phone-a/demo",
      "device": {
        "platform": "android", "sessionUrl": "http://127.0.0.1:4723/session/replace-me",
        "appId": "your.test.package", "host": "journey-host", "control": "other-workspace", "target": "demo",
        "permission": "//android.widget.Switch[@text='Allow notifications']",
        "lockScreen": "//*[@resource-id='com.android.systemui:id/keyguard_clock_container']",
        "notification": "//*[contains(@text,'Approval required')]"
      }
    }
  },
  "J17": {
    "owner": { "url": "https://app.ait.test/bot", "state": "/lab/bot-owner.json" },
    "demo": "/lab/bot/demo", "bot": "ExampleJourneyBot", "displayName": "Journey Bot",
    "x": { "state": "/lab/telegram-x.json", "label": "Telegram · 111111", "last": "J17-X-seed" },
    "y": { "state": "/lab/telegram-y.json", "label": "Telegram · 222222", "last": "J17-Y-seed" }
  },
  "J27": {
    "source": { "url": "https://app.ait.test/source-chat", "state": "/lab/owner.json", "alias": "journey-h1", "demo": "/lab/h1/demo" },
    "target": { "url": "https://app.ait.test/target-workspace", "state": "/lab/owner.json", "alias": "journey-h2", "demo": "/lab/h2/demo" }
  },
  "J28": {
    "admin": { "url": "https://hub.ait.test/dash/groups/id", "state": "/lab/admin.json" },
    "owner": { "url": "https://app.ait.test/demo", "state": "/lab/u.json" },
    "leaving": { "url": "https://app.ait.test/shared", "state": "/lab/a.json" },
    "staying": { "url": "https://app.ait.test/shared", "state": "/lab/b.json" },
    "provider": "Codex", "model": "Journey model",
    "group": "journey-team", "member": "journey-a", "remaining": "journey-b",
    "demo": "/lab/team/demo"
  },
  "E01": {
    "local": { "url": "http://127.0.0.1:8123/chat", "state": "/lab/local.json" },
    "remote": { "url": "https://app.ait.test/chat", "state": "/lab/trial.json" },
    "demo": "/lab/trial/demo", "history": "E01-check-123", "expired": "Trial expired",
    "expires": "2027-01-01T01:01:00Z", "restores": "2027-01-01T01:03:00Z"
  }
}
```

## J15 真机推送

为 A 和 B 分别准备一套上面 `A` 的配置，B 的键名改为 `B`，可分开运行。工作电脑页打开目标主机的空闲会话，使用能逐次询问文件写入的 Provider。手机用同一用户连接，停在另一个工作区。准备好真实远程推送服务和锁屏预览。开始时手机已解锁，停在系统中 Ait 的通知设置页，A 预先开启、B 预先关闭。清空旧通知，关闭专注模式，结束后恢复原设置。

用已授权的 [UiAutomator2](https://appium.github.io/appium-uiautomator2-driver/latest/reference/execute-methods/) 或 [XCUITest](https://appium.github.io/appium-xcuitest-driver/latest/reference/execute-methods/) 真机会话。`platform` 可为 `android` 或 `ios`，`appId` 填包名或 Bundle ID。按照实际系统和语言替换三个示例 XPath，分别指向 Ait 通知总开关、锁屏独有元素和该应用的审批通知。系统须允许驱动观察锁屏并在点击后解锁，不可观察的锁屏不能作为 B 通过的证据。脚本不会修改系统权限或伪造推送。

```sh
AIT_APP=/path/to/Ait.bin AIT_JOURNEY_LAB=../runs/lab.json npm test -- --grep J15-A
```

## J17 外部私聊

**显式启用后会向真实的专用测试机器人发送一条消息。** 只使用获准的两个独立 Telegram Web K 测试账号，保存带 IndexedDB 的登录态。工作区只配置这一个 Telegram 通道，禁用群聊，限制为两位测试用户。机器人要允许委派一个只读 Agent，标题用请求标记，完成时在原私聊一起回复标记与数字。Ait 入口打开 Bot 会话，使用实际显示的两个对话标签。分别在两个私聊准备不同的 `J17-…` 末条消息，确保与 Ait 对话历史一致。脚本检查机器人名称、历史和唯一通道后才发送，结束时停用该通道。若准备失败或意外中断，手动核实通道、测试账号与待处理任务。不要提交登录态、验证码或邀请链接。

```sh
AIT_APP=/path/to/Ait.bin AIT_JOURNEY_LAB=../runs/lab.json AIT_JOURNEY_TELEGRAM=1 npm test -- j17
```

## 其他前提与边界

- [J27](../journeys/J27-peer-delegation.md) 的两个别名必须对应同一账号的不同主机，工作区数字不同，两端互调开关最初都关闭。H1 链接进入一个空闲的所有者 Agent 会话，可使用 Ait 工具并显示工具调用。H2 链接进入已打开的 demo。模型需能遵从提示原样转述拒绝原因、指定执行者标题和文件结果。模型偏离时结合报告按人工规则复核。测试结束时会尝试关闭 H2 开关，销毁前仍须核实两台主机均已停止工作。
- [J28](../journeys/J28-remove-group-member.md) 只有 U、A、B 三人，U 是唯一管理员和工作区所有者，`admin` 是 U 的管理页。只向整个群组分享一个工作区。群名、两位普通成员的用户名以 `journey-` 开头，只含小写字母、数字和连字符，显示名与用户名相同。A 和 B 没有其他授权。按 A 的模型选择器填写 `provider` 和 `model` 的显示名。先校准 A 新建 Agent 后无需额外审批即可运行样例等待脚本。B 在同一终端前后写入两次。A 从共享文件查看第一行，移除后持续检查旧页 60 秒，再重开原链接。若脚本可能已自然超时，结果不能证明撤权有效。结束后撤回群组分享，清理剩余资源。
- [E01](../journeys/E01-trial-return.md) 只在支持此策略的构建执行。测试环境须按 UTC 时间自行切换同一账号的权益，建议启动后 60 秒到期、180 秒恢复。恢复距离到期至少 60 秒，距离测试开始少于 240 秒。两个链接打开同一段含 `history` 原文和样例数字的会话。`expired` 填远端实际显示的到期提示全文。测试不改系统时钟，不发起购买。这里用独立浏览器上下文重开本机工作区，Desktop 重启与手机体验仍需人工走查。
