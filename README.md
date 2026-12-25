# Ait 用户旅程与黑盒测试

围绕三件事验收 Ait：用户能在**正确的主机和目录**开始工作，能在**换设备或中断后**继续同一件事，能**控制并核实** Agent 和 Bot 做过的操作。

这里记录测试设计。其中 J01、J02、J03、J05、J06、J07、J09、J10、J11、J13、J14、J16、J18、J21 已有[自动化版本](e2e/README.md)，每天对 ait main 的构建运行。参考基线为 Ait 0.3.16 附近的中文界面与使用指南（产品仓库 `66ec138ae`，指南仓库 `823f23a`）。执行时记录实际版本。

## 从哪里开始

1. 读[测试方案](TEST_PLAN.md)，选择冒烟、核心或完整回归，准备[一次性样例和账户](fixtures/README.md)。
2. 按下表逐行打开用例。每个空格分隔的组合独立执行，分支和设备分别判定。用[执行记录](templates/run.md)保存版本、实测值和证据。
3. 第一次跑建议按 J01 → J04 → J05 → J02-A/B → J08 → J03 → J20 的顺序。先验证本机、账号和目录，再检查换端、委派和退出。各项均可用独立环境复现。

### 准备首轮冒烟

在仓库根目录运行。第一条命令从下表导出 8 项空白 CSV，目标文件已存在时不会覆盖。换成 `core` 或 `full` 可分别生成 39 或 96 项。第二条命令在工作主机创建一份独立 Git 样例并打印父目录，按用例需要重复生成。

```sh
python3 tools/prepare.py plan smoke runs/rc1-smoke.csv
python3 tools/prepare.py fixture
```

配套工具使用 Python 3.10+ 和 Git 2.28+。运行 `python3 -B -m unittest discover -s tests -v` 可验证清单与样例项目。命令不会操作 Ait，所有客户端结果由实际运行填写。运行记录放入已忽略的 `runs/`。

### 自动运行

[e2e/](e2e/README.md) 用 Playwright 以新用户身份驱动 Linux 桌面版（默认从 ait main 构建），Agent 默认由离线脚本替身扮演。

```sh
cd e2e && npm ci && AIT_APP=<构建出的 Ait.bin> xvfb-run -a npx playwright test
```

## 执行矩阵

**冒烟**只跑第一列设备，**核心**再加第二列，**完整**跑全部三列。每个组合只计一次。下表是建议的首版抽样，空格分隔的端不可相互代替。

- `mac` / `linux` 为本机 Desktop，`win` 为远端 Windows Desktop，`web` 为托管 Web，`ios` / `android` 为原生 Mobile。
- `mac→ios→web` 表示一次任务依次由三端接力。单个端名表示主测端，账号授权、工作主机等辅助环境见各用例。“—”表示该层不新增组合。
- 总计 21 条旅程。审批决定、通知权限、Bot 生命周期分别拆开，共 24 个可独立判定的场景。

| 场景 | 用户目标 | 冒烟 | 核心增补 | 完整增补 | 决定性证据 |
| --- | --- | --- | --- | --- | --- |
| [J01](journeys/J01-first-task.md) | 本机免登录完成首个任务 | mac | linux | — | 随机数字正确，重开可继续 |
| [J02-A](journeys/J02-cross-device-approval.md) | 换设备允许写入 | mac→ios→web | mac→android→web | — | 只新增指定的一行 |
| [J02-B](journeys/J02-cross-device-approval.md) | 换设备拒绝写入 | mac→android→web | mac→ios→web | — | 请求已处理，文件未变 |
| [J03](journeys/J03-workspace-bot.md) | 从 Bot 交办并收回结果 | mac | web ios android | linux win | 任务、执行者和原对话可互相核对 |
| [J04](journeys/J04-remote-onboarding.md) | 从无主机到远端首次接入 | web | win ios android | — | 空状态能恢复，能读目标文件 |
| [J05](journeys/J05-new-project.md) | 从零创建 Project | android | mac web ios | linux win | 路径正确，重名目录未被覆盖 |
| [J06](journeys/J06-provider-recovery.md) | 配好缺失的 Provider 后继续 | — | mac web ios android | linux win | 错误可理解，原项目能完成任务 |
| [J07](journeys/J07-stop-one-agent.md) | 并行时只停止一个 Agent | — | mac web ios android | linux win | A 停止可追问，B 独立完成 |
| [J08](journeys/J08-reconnect.md) | 断线期间完成，重连补齐 | web→mac | ios→mac android→mac | win→mac | 一条请求、一次写入、一个结果 |
| [J09](journeys/J09-bot-permission.md) | 禁止和恢复 Bot 委派 | — | mac web ios android | linux win | 关闭时零新增，重新授权后单次委派 |
| [J10](journeys/J10-existing-project.md) | 添加已有目录失败后重试 | — | — | mac linux win web ios android | 无残留项目，重复添加不重复登记 |
| [J11](journeys/J11-clone.md) | 克隆到指定位置 | — | — | mac web ios android | 拒绝覆盖，检出内容正确 |
| [J12](journeys/J12-same-name-hosts.md) | 在同名项目间切换主机 | — | web | win ios android | 两台主机的读写各自独立 |
| [J13](journeys/J13-worktrees.md) | 两个工作树并行开发 | — | — | mac linux web ios android | 同一文件各自变更，主目录干净 |
| [J14](journeys/J14-review-fix.md) | 验证修改并要求返工 | — | — | mac web ios android | 终端先失败再通过，Diff 范围正确 |
| [J15-A](journeys/J15-notifications.md) | 从锁屏通知回到审批 | — | — | mac→ios mac→android | 真实通知打开正确会话 |
| [J15-B](journeys/J15-notifications.md) | 禁止通知仍能处理审批 | — | — | mac→ios mac→android | 无系统提醒，任务总览可处理 |
| [J16-A](journeys/J16-bot-lifecycle.md) | 暂停再恢复 Bot | — | — | mac web ios android | 历史保留，输入权限随状态改变 |
| [J16-B](journeys/J16-bot-lifecycle.md) | 取消任务并单独停止执行者 | — | — | mac web ios android | 任务与 Agent 的状态可分辨 |
| [J17](journeys/J17-external-channel.md) | 从外部聊天交办 | — | — | mac | 原聊天收到结果，另一聊天无误投 |
| [J18](journeys/J18-schedule.md) | 关掉客户端后按时执行 | — | — | web ios android | 一次运行、一个产物、没有下一次 |
| [J19](journeys/J19-share-revoke.md) | 共享工作区再撤回 | — | mac→web | mac→ios mac→android | 访客权限受限，撤回后无新增访问 |
| [J20](journeys/J20-switch-account.md) | 退出并换账号 | web | win ios android | — | 新账号看不到原账号私有内容 |
| [J21](journeys/J21-archive.md) | 取消归档确认，再归档指定工作区 | — | — | mac linux win web ios android | 取消保留修改，确认后不影响其他工作区 |

## 维护方式

同一用户目标的不同菜单入口写在同一份文件中。需要重置环境、独立判定的分支另占一行。新增场景时同步更新矩阵、样例条件和证据要求。流程按功能命名，不把某个版本的按钮坐标或内部实现写成契约。
