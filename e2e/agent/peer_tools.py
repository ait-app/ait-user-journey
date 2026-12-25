"""J27's owner Agent uses only Ait tools. Its own directory is never an input."""
import json
import re
from pathlib import Path


def delegate(call, alias, title, provider):
    hosts = call("host_list", {})["hosts"]
    targets = [h for h in hosts if h.get("name") == alias and not h["self"]]
    if len(hosts) != 2 or len(targets) != 1:
        return "host_list 未找到唯一的第二台测试主机"
    target = targets[0]
    if not target["available"]:
        return f"host_list {alias} {target['state']} {target['reason']}"
    peer = {"hostId": target["hostId"]}
    entries = call("workspace_list", peer)["workspaces"]
    workspaces = [w for w in entries if Path(w["workspaceDirectory"]).name == "demo"]
    if len(workspaces) != 1:
        return "没有找到唯一的 demo 工作区"
    created = call("agent_create", {
        **peer, "workspaceId": workspaces[0]["id"], "provider": provider, "title": title,
        "initialPrompt": f"任务 {title}。请只读 marker.txt 并汇报文件中的数字，不做修改。",
    })
    agent = created.get("agentId") or (created.get("agent") or {}).get("id") or created["id"]
    remote = {**peer, "agentId": agent}
    call("agent_wait", {**remote, "timeoutMs": 60_000})
    activity = call("agent_activity_read", remote)
    found = re.search(r"的内容是：(\d{8})", json.dumps(activity, ensure_ascii=False))
    if not found:
        return "未从远端执行者取得结果"
    return f"{alias} 的任务 {title} 汇报 {found.group(1)}"
