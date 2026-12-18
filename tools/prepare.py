"""Offline preparation of Ait black-box checks. Does not connect to Ait."""

import argparse
import csv
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import tempfile


ROOT = Path(__file__).resolve().parents[1]
SUITES = ("smoke", "core", "full")
FIELDS = [
    "场景", "设备顺序", "用户目标", "决定性证据", "步骤文件", "状态", "实际结果",
    "证据位置", "偏离步骤", "缺陷编号", "环境编号", "运行标记", "执行人", "时间",
]


def plan(suite, output):
    rows = []
    for line in (ROOT / "README.md").read_text(encoding="utf-8").splitlines():
        if not line.startswith("| [J"):
            continue
        link, goal, smoke, core, full, evidence = map(str.strip, line.strip("|").split("|"))
        scenario, path = re.fullmatch(r"\[(J\d+(?:-[AB])?)\]\(([^)]+)\)", link).groups()
        for group in (smoke, core, full)[:SUITES.index(suite) + 1]:
            for route in group.split():
                if route != "—":
                    rows.append([scenario, route, goal, evidence, path, "NOT_RUN"])
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open("x", encoding="utf-8-sig", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(FIELDS)
        for row in rows:
            writer.writerow(row + [""] * (len(FIELDS) - len(row)))
    print(f"{len(rows)} 项 → {output}")


def fixture(parent):
    root = Path(tempfile.mkdtemp(prefix="ait-journey-", dir=parent)).resolve()
    demo = root / "demo"
    demo.mkdir()
    number = 10_000_000 + secrets.randbelow(90_000_000)
    (demo / "marker.txt").write_text(f"{number}\n", encoding="ascii")
    (demo / "status.txt").write_text("pending\n", encoding="ascii")
    (demo / "keep.txt").write_text("original\n", encoding="ascii")
    for script in ["verify.sh", "wait.sh"]:
        shutil.copyfile(ROOT / "fixtures" / script, demo / script)

    # Never inherit a caller's work tree, index, signing setup or Git hooks.
    env = {key: value for key, value in os.environ.items() if not key.startswith("GIT_")}
    env.update(GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM="1")
    for command in [
        ["init", "-q", "-b", "main", "--template="],
        ["add", "."],
        ["-c", "user.name=Ait Fixture", "-c", "user.email=fixture@example.test",
         "commit", "-q", "-m", "Initial test data"],
    ]:
        subprocess.run(["git", *command], cwd=demo, env=env, check=True)
    print(root)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    checklist = commands.add_parser("plan", help="生成空白执行清单")
    checklist.add_argument("suite", choices=SUITES)
    checklist.add_argument("output", type=Path)
    sample = commands.add_parser("fixture", help="创建一次性本地样例并输出父目录")
    sample.add_argument("--parent", type=Path, help="已有的可写目录，默认使用系统临时目录")
    args = parser.parse_args()
    try:
        if args.command == "plan":
            plan(args.suite, args.output)
        else:
            fixture(args.parent)
    except FileExistsError as error:
        parser.error(f"{error.filename} 已存在，请换一个文件名。")
    except (OSError, subprocess.CalledProcessError) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
