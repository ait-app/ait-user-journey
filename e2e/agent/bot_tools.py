"""J30 Bot and worker prompts. Use the same MCP client as the other Bot journeys."""
import re


def respond(mcp, text, cwd):
    assignment = re.search(r"请交办 (ASK-[a-z0-9]+)", text)
    if assignment and 'kind="bot_message"' in text:
        title = assignment.group(1)
        mcp("agent_create", {"title": title, "provider": "codex/journey-model",
                             "initialPrompt": "核对任务 " + title + "，请先向用户提问。"})
        return "已委派 " + title
    if re.search(r"核对任务 ASK-[a-z0-9]+", text):
        question = "要核对哪个文件？交付代号是什么？"
        mcp("ticket_report", {"kind": "blocked", "text": "缺少文件和代号", "question": question})
        return question
    if 'kind="ticket_answer"' in text:
        answer = re.search(r"marker\.txt (REPLY-[a-z0-9]+)", text)
        if not answer:
            raise ValueError("Missing answer")
        reply = answer.group(1) + " " + (cwd / "marker.txt").read_text().strip()
        mcp("ticket_report", {"kind": "done", "text": reply})
        return reply
    if 'kind="bot_wake"' in text:
        result = re.search(r"REPLY-[a-z0-9]+ [0-9]{8}", text)
        if result:
            return "核对结果为 " + result.group(0)
        if "ticket_blocked" in text:
            return "正在等你回答"
        return "收到任务更新"
    return None
