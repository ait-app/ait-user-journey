# J13 · 同一个项目的两个工作树并行修改

**目标**　同一文件在两份独立检出中可以出现不同修改，原检出不受影响。

**起点**　从[样例](../fixtures/README.md)的干净 `main` 开始。在原工作区终端记录 `pwd` 与 `git rev-parse HEAD`。本流程只测普通 Git 工作树的文件隔离。

| 步骤 | 用户操作 | 当场核对 |
| --- | --- | --- |
| 1 | 在同一 Project 下新建工作区，选择“新建工作树”，从 main 启动终端，记为甲。再次从 main 创建乙 | 初始化完成后，原目录、甲和乙属于同一项目，三个终端的 `pwd` 各不相同 |
| 2 | 在甲、乙分别执行 `git branch --show-current` 和 `git rev-parse HEAD` | 两条工作分支不同，起始提交与原目录记录一致。不一致时不继续写入 |
| 3 | 甲执行 `echo left > status.txt`，乙执行 `echo right > status.txt` | 甲的 Diff 仅将 pending 改为 left，乙仅改为 right |
| 4 | 返回原主工作区，执行 `cat status.txt` 和 `git status --short` | 原文仍为 pending，Git 输出为空 |
| 5 | 重新打开甲和乙，各查看文件、分支与变更 | 甲仍为 left，乙仍为 right。切换工作区没有交换终端和变更 |

**留证**　三处路径、分支、提交和三个工作区的变更状态。

**清理**　先取证，确认两份修改全部为测试数据，再从 Ait 归档甲乙。原检出最后清理。
