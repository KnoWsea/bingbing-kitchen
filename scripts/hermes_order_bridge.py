# -*- coding: utf-8 -*-
r"""
饼饼小厨房 -> 本机 Hermes 默认微信 Bot 实时订单转发桥接脚本

原理:
  1. 自动读取本机 Hermes 默认 Profile 已扫码登录的微信 iLink Bot 凭据与会话 token
     (C:\Users\admin\AppData\Local\hermes\weixin\accounts\)
  2. 轮询 GitHub 私有订单仓 KnoWsea/bingbing-kitchen-orders 中的 kitchen-state.json
  3. 发现新订单或取消订单 -> 立刻通过 Hermes 默认微信 Bot 给饼饼发私信提醒，并在本地+云端记录去重
  4. 内置单实例文件锁 (C:\Users\admin\AppData\Local\CPA-Stack\watchdog\kitchen-bridge.lock)，
     已接入 startCpaHermes 开机启动任务与 CPA-SSH-Watchdog 每 5 分钟保活巡检，绝不会重复多开！

用法:
  - 发送一条测试微信消息验证 Hermes 通道连通:
      python -X utf8 C:\Users\admin\bingbing-kitchen\scripts\hermes_order_bridge.py --test
  - 单次检查新订单/取消订单:
      python -X utf8 C:\Users\admin\bingbing-kitchen\scripts\hermes_order_bridge.py --once
  - 后台常驻实时监听（每 15 秒轮询一次，默认）:
      python -X utf8 C:\Users\admin\bingbing-kitchen\scripts\hermes_order_bridge.py --interval 15
"""
import argparse
import base64
import datetime
import json
import logging
from logging.handlers import RotatingFileHandler
import msvcrt
import os
from pathlib import Path
import secrets
import subprocess
import sys
import time
import urllib.error
import urllib.request
import uuid

USER_HOME = Path(r"C:\Users\admin")
HERMES_HOME = os.environ.get("HERMES_HOME") or str(USER_HOME / "AppData" / "Local" / "hermes")
ORDER_REPO = os.environ.get("KITCHEN_ORDER_REPO") or "KnoWsea/bingbing-kitchen-orders"
STATE_FILE = "kitchen-state.json"
LOCAL_SEEN_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".hermes_notified_orders.json")
KITCHEN_URL = "https://knowsea.github.io/bingbing-kitchen/app/"

WATCHDOG_DIR = USER_HOME / "AppData" / "Local" / "CPA-Stack" / "watchdog"
LOG_DIR = USER_HOME / "AppData" / "Local" / "CPA-Stack" / "logs"
LOCK_FILE = WATCHDOG_DIR / "kitchen-bridge.lock"
LOG_FILE = LOG_DIR / "kitchen-bridge.log"

ILINK_APP_ID = "bot"
CHANNEL_VERSION = "2.2.0"
ILINK_CLIENT_VERSION = str((2 << 16) | (2 << 8) | 0)

LOGGER = logging.getLogger("kitchen-bridge")


def setup_logging():
    LOG_DIR.mkdir(parents=True, exist_ok=True)
    if sys.stdout is None:
        sys.stdout = open(os.devnull, "w", encoding="utf-8")
    if sys.stderr is None:
        sys.stderr = open(os.devnull, "w", encoding="utf-8")
    if not LOGGER.handlers:
        fh = RotatingFileHandler(LOG_FILE, maxBytes=1_000_000, backupCount=2, encoding="utf-8")
        fh.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s"))
        LOGGER.addHandler(fh)
        if sys.stdout and getattr(sys.stdout, "name", "") != os.devnull:
            sh = logging.StreamHandler(sys.stdout)
            sh.setFormatter(logging.Formatter("%(message)s"))
            LOGGER.addHandler(sh)
        LOGGER.setLevel(logging.INFO)


def acquire_singleton_lock():
    """跨计划任务/开机自启的独占文件锁，确保本机永远只运行一个桥接进程"""
    WATCHDOG_DIR.mkdir(parents=True, exist_ok=True)
    handle = LOCK_FILE.open("a+b")
    handle.seek(0, 2)
    if handle.tell() == 0:
        handle.write(b"0")
        handle.flush()
    handle.seek(0)
    try:
        msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
    except OSError:
        handle.close()
        return None
    try:
        meta = WATCHDOG_DIR / "kitchen-bridge.json"
        meta.write_text(
            json.dumps(
                {
                    "pid": os.getpid(),
                    "started_at": datetime.datetime.now().astimezone().isoformat(timespec="seconds"),
                    "repo": ORDER_REPO,
                },
                ensure_ascii=False,
                indent=2,
            ),
            encoding="utf-8",
        )
    except Exception:
        pass
    return handle


def get_github_token() -> str:
    env_tok = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN")
    if env_tok and env_tok.strip():
        return env_tok.strip()

    env = os.environ.copy()
    git_dirs = [
        r"C:\Program Files\Git\cmd",
        r"C:\Program Files\Git\mingw64\bin",
        r"C:\Program Files (x86)\Git\cmd",
    ]
    env["PATH"] = os.pathsep.join([d for d in git_dirs if os.path.isdir(d)] + [env.get("PATH", "")])
    env.setdefault("USERPROFILE", str(USER_HOME))
    env.setdefault("HOME", str(USER_HOME))

    creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    proc = subprocess.run(
        ["git", "credential", "fill"],
        input="protocol=https\nhost=github.com\n\n",
        text=True,
        capture_output=True,
        env=env,
        creationflags=creationflags,
        timeout=15,
    )
    for line in proc.stdout.splitlines():
        if line.startswith("password="):
            return line.split("=", 1)[1].strip()
    raise RuntimeError("未找到 GitHub Token，请设置 GITHUB_TOKEN 或确认 git credential manager 已登录。")


def load_hermes_weixin_account():
    """自动发现 Hermes 默认 Profile 已连接的微信 Bot 账号与最新 peer context_token"""
    acc_dir = os.path.join(HERMES_HOME, "weixin", "accounts")
    if not os.path.isdir(acc_dir):
        raise RuntimeError(f"未找到 Hermes 微信目录: {acc_dir}")

    acc_files = [
        fn for fn in os.listdir(acc_dir)
        if fn.endswith(".json")
        and not fn.endswith(".context-tokens.json")
        and not fn.endswith(".sync.json")
    ]
    if not acc_files:
        raise RuntimeError(f"在 {acc_dir} 中未找到已登录的 Hermes 微信账号。")

    acc_file = sorted(acc_files)[0]
    account_id = acc_file[:-5]
    with open(os.path.join(acc_dir, acc_file), "r", encoding="utf-8-sig") as f:
        acc = json.load(f)

    ctx_path = os.path.join(acc_dir, f"{account_id}.context-tokens.json")
    ctx_map = {}
    if os.path.exists(ctx_path):
        with open(ctx_path, "r", encoding="utf-8-sig") as f:
            ctx_map = json.load(f)

    target_user = (
        os.environ.get("WEIXIN_HOME_CHANNEL")
        or acc.get("user_id")
        or (next(iter(ctx_map.keys())) if ctx_map else "")
    ).strip()
    if not target_user:
        raise RuntimeError("未找到微信接收人 user_id，请先在微信给你的 Hermes 机器人发任意一句话。")

    return {
        "account_id": account_id,
        "token": acc["token"],
        "base_url": (acc.get("base_url") or "https://ilinkai.weixin.qq.com").rstrip("/"),
        "to_user_id": target_user,
        "context_token": ctx_map.get(target_user) or "",
    }


def send_hermes_weixin_text(wx: dict, text: str) -> dict:
    """复用 Hermes iLink Bot 协议主动推送私信到你的微信"""
    msg = {
        "from_user_id": "",
        "to_user_id": wx["to_user_id"],
        "client_id": f"bbk-{uuid.uuid4().hex[:16]}",
        "message_type": 2,
        "message_state": 2,
        "item_list": [{"type": 1, "text_item": {"text": text}}],
    }
    if wx.get("context_token"):
        msg["context_token"] = wx["context_token"]

    payload = {"msg": msg, "base_info": {"channel_version": CHANNEL_VERSION}}
    body_str = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    body_bytes = body_str.encode("utf-8")
    uin = base64.b64encode(str(int.from_bytes(secrets.token_bytes(4), "big")).encode("utf-8")).decode("ascii")

    headers = {
        "Content-Type": "application/json",
        "AuthorizationType": "ilink_bot_token",
        "Authorization": f"Bearer {wx['token']}",
        "Content-Length": str(len(body_bytes)),
        "X-WECHAT-UIN": uin,
        "iLink-App-Id": ILINK_APP_ID,
        "iLink-App-ClientVersion": ILINK_CLIENT_VERSION,
    }
    req = urllib.request.Request(
        f"{wx['base_url']}/ilink/bot/sendmessage",
        data=body_bytes,
        headers=headers,
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        raw = resp.read().decode("utf-8", errors="replace")
        return json.loads(raw) if raw.strip() else {"ret": 0}


def format_order_message(order: dict) -> str:
    ts = order.get("createdAt") or int(time.time() * 1000)
    dt_str = datetime.datetime.fromtimestamp(ts / 1000.0).strftime("%m-%d %H:%M")
    items = order.get("items") or []
    total_qty = sum(int(i.get("qty") or 1) for i in items)
    lines = [
        "🍳 【饼饼小厨房 · 来新订单啦！】",
        f"点菜人：{order.get('dinerName', '老丢丢')}",
        f"用餐时间：{order.get('mealTime', '今晚吃')}",
        f"下单时间：{dt_str}",
        "——————————",
    ]
    for it in items:
        lines.append(f"• {it.get('name')} × {it.get('qty', 1)}（{it.get('category', '')}）")
    lines.append("——————————")
    lines.append(f"共 {len(items)} 道菜 / {total_qty} 份")
    flavors = order.get("flavorTags") or []
    if flavors:
        lines.append(f"口味偏好：{'、'.join(flavors)}")
    note = (order.get("note") or "").strip()
    if note:
        lines.append(f"给大厨留言：{note}")
    lines.append(f"打开小厨房：{KITCHEN_URL}")
    return "\n".join(lines)


def format_cancel_message(order: dict) -> str:
    ts = order.get("cancelledAt") or order.get("updatedAt") or int(time.time() * 1000)
    dt_str = datetime.datetime.fromtimestamp(ts / 1000.0).strftime("%m-%d %H:%M")
    items = order.get("items") or []
    dish_summary = "、".join(
        f"{it.get('name')}×{it.get('qty', 1)}" if int(it.get("qty") or 1) > 1 else str(it.get("name"))
        for it in items
    )
    lines = [
        "❌ 【饼饼小厨房 · 订单已取消】",
        f"点菜人：{order.get('dinerName', '老丢丢')}",
        f"原用餐时间：{order.get('mealTime', '今晚吃')}",
        f"取消时间：{dt_str}",
        f"原菜品：{dish_summary}",
        "大厨不用准备这单啦～",
    ]
    return "\n".join(lines)


def format_edit_message(order: dict) -> str:
    ts = order.get("editedAt") or order.get("updatedAt") or int(time.time() * 1000)
    dt_str = datetime.datetime.fromtimestamp(ts / 1000.0).strftime("%m-%d %H:%M")
    items = order.get("items") or []
    total_qty = sum(int(i.get("qty") or 1) for i in items)
    who = order.get("editedBy") or order.get("dinerName", "家人")
    lines = [
        "✏️ 【饼饼小厨房 · 点单已修改】",
        f"原下单人：{order.get('dinerName', '老丢丢')}（由 {who} 修改）",
        f"用餐时间：{order.get('mealTime', '今晚吃')}",
        f"修改时间：{dt_str}",
        "——————————",
    ]
    for it in items:
        lines.append(f"• {it.get('name')} × {it.get('qty', 1)}（{it.get('category', '')}）")
    lines.append("——————————")
    lines.append(f"共 {len(items)} 道菜 / {total_qty} 份")
    flavors = order.get("flavorTags") or []
    if flavors:
        lines.append(f"口味偏好：{'、'.join(flavors)}")
    note = (order.get("note") or "").strip()
    if note:
        lines.append(f"给大厨留言：{note}")
    lines.append(f"查看最新点单：{KITCHEN_URL}")
    return "\n".join(lines)


def load_seen_state() -> tuple[set, set, dict]:
    if not os.path.exists(LOCAL_SEEN_PATH):
        return set(), set(), {}
    try:
        raw = json.load(open(LOCAL_SEEN_PATH, "r", encoding="utf-8"))
        if isinstance(raw, list):
            return set(raw), set(), {}
        if isinstance(raw, dict):
            edited = raw.get("edited")
            return (
                set(raw.get("notified") or []),
                set(raw.get("cancelled") or []),
                edited if isinstance(edited, dict) else {},
            )
    except Exception:
        pass
    return set(), set(), {}


def save_seen_state(seen_notified: set, seen_cancelled: set, seen_edited: dict):
    with open(LOCAL_SEEN_PATH, "w", encoding="utf-8") as f:
        json.dump(
            {
                "notified": sorted(seen_notified),
                "cancelled": sorted(seen_cancelled),
                "edited": seen_edited,
            },
            f,
            ensure_ascii=False,
            indent=2,
        )


def fetch_cloud_state(gh_token: str):
    url = f"https://api.github.com/repos/{ORDER_REPO}/contents/{STATE_FILE}?ref=main&t={int(time.time())}"
    req = urllib.request.Request(
        url,
        headers={
            "Authorization": f"Bearer {gh_token}",
            "Accept": "application/vnd.github+json",
            "User-Agent": "bingbing-kitchen-bridge",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=12) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            content = base64.b64decode(data["content"]).decode("utf-8")
            return json.loads(content), data.get("sha")
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None, None
        raise


def push_cloud_state(gh_token: str, state: dict, sha: str):
    url = f"https://api.github.com/repos/{ORDER_REPO}/contents/{STATE_FILE}"
    body = json.dumps(
        {
            "message": "hermes: mark order wechat notified",
            "content": base64.b64encode(json.dumps(state, ensure_ascii=False, indent=2).encode("utf-8")).decode("ascii"),
            "branch": "main",
            "sha": sha,
        }
    ).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=body,
        headers={
            "Authorization": f"Bearer {gh_token}",
            "Accept": "application/vnd.github+json",
            "Content-Type": "application/json",
            "User-Agent": "bingbing-kitchen-bridge",
        },
        method="PUT",
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        return resp.status


def check_once(gh_token: str) -> int:
    state, sha = fetch_cloud_state(gh_token)
    if not state or not state.get("orders"):
        return 0

    seen_notified, seen_cancelled, seen_edited = load_seen_state()
    wx = None
    notified_now = 0
    changed = False

    for order in reversed(state["orders"]):
        oid = order.get("id")
        if not oid:
            continue

        status = order.get("status")

        # 1. 取消订单通知
        if status == "cancelled":
            seen_notified.add(oid)
            if oid in seen_cancelled or order.get("hermesCancelNotifiedAt"):
                continue
            if wx is None:
                wx = load_hermes_weixin_account()
            resp = send_hermes_weixin_text(wx, format_cancel_message(order))
            ret = resp.get("ret", 0)
            errcode = resp.get("errcode", 0)
            if ret in (0, None) and errcode in (0, None):
                order["hermesCancelNotifiedAt"] = int(time.time() * 1000)
                seen_cancelled.add(oid)
                changed = True
                notified_now += 1
                LOGGER.info("[CANCEL SENT] 订单 %s (%s) 取消已通过 Hermes 微信通知饼饼！", oid, order.get("dinerName"))
            else:
                LOGGER.warning("[WARN] 取消微信推送返回异常: %s", resp)
            continue

        # 2. 新订单通知
        if oid not in seen_notified and not order.get("hermesNotifiedAt") and status != "ready":
            if wx is None:
                wx = load_hermes_weixin_account()
            resp = send_hermes_weixin_text(wx, format_order_message(order))
            ret = resp.get("ret", 0)
            errcode = resp.get("errcode", 0)
            if ret in (0, None) and errcode in (0, None):
                order["hermesNotifiedAt"] = int(time.time() * 1000)
                seen_notified.add(oid)
                if order.get("editedAt"):
                    order["hermesEditNotifiedAt"] = order["editedAt"]
                    seen_edited[oid] = order["editedAt"]
                changed = True
                notified_now += 1
                LOGGER.info("[SENT] 订单 %s (%s) 已通过 Hermes 微信通知饼饼！", oid, order.get("dinerName"))
            else:
                LOGGER.warning("[WARN] 微信推送返回异常: %s（若提示 session not ready，请先在微信给 Hermes 发任意一句话激活会话）", resp)
            continue

        # 3. 订单修改通知（支持多人多次编辑，每次新 editedAt 都会触发一次提醒）
        edited_at = int(order.get("editedAt") or 0)
        last_edit_notified = max(int(order.get("hermesEditNotifiedAt") or 0), int(seen_edited.get(oid) or 0))
        if edited_at > last_edit_notified:
            if wx is None:
                wx = load_hermes_weixin_account()
            resp = send_hermes_weixin_text(wx, format_edit_message(order))
            ret = resp.get("ret", 0)
            errcode = resp.get("errcode", 0)
            if ret in (0, None) and errcode in (0, None):
                order["hermesEditNotifiedAt"] = edited_at
                seen_edited[oid] = edited_at
                changed = True
                notified_now += 1
                LOGGER.info("[EDIT SENT] 订单 %s 修改已通过 Hermes 微信通知饼饼！", oid)
            else:
                LOGGER.warning("[WARN] 修改微信推送返回异常: %s", resp)

    if changed:
        save_seen_state(seen_notified, seen_cancelled, seen_edited)
        if sha:
            try:
                push_cloud_state(gh_token, state, sha)
            except Exception as err:
                LOGGER.warning("[WARN] 回写云端通知状态失败（本地已记录防重复）: %s", err)
    return notified_now


def main():
    setup_logging()
    parser = argparse.ArgumentParser(description="饼饼小厨房 -> Hermes 默认微信 Bot 订单提醒桥接")
    parser.add_argument("--test", action="store_true", help="立即发送一条测试微信消息确认连通")
    parser.add_argument("--once", action="store_true", help="仅检查一次新订单后退出")
    parser.add_argument("--interval", type=int, default=15, help="轮询间隔（秒），默认 15 秒")
    args = parser.parse_args()

    if args.test:
        wx = load_hermes_weixin_account()
        resp = send_hermes_weixin_text(
            wx,
            "🍳 【饼饼小厨房 · Hermes 微信通知测试成功！】\n以后老丢丢在点菜 App 下单或取消订单，这里都会第一时间通知你啦~",
        )
        LOGGER.info("Hermes 微信测试发送返回: %s", resp)
        return

    if args.once:
        gh_token = get_github_token()
        n = check_once(gh_token)
        LOGGER.info("单次检查完成，新通知 %d 条订单事件。", n)
        return

    lock_handle = acquire_singleton_lock()
    if lock_handle is None:
        LOGGER.info("桥接守护进程已在运行中，本次跳过重复启动。")
        return

    LOGGER.info("🍳 饼饼小厨房 Hermes 微信桥接已启动 (pid=%d) | 监听 %s（每 %ds）...", os.getpid(), ORDER_REPO, args.interval)
    gh_token = None
    try:
        while True:
            try:
                if not gh_token:
                    gh_token = get_github_token()
                check_once(gh_token)
            except Exception as err:
                LOGGER.warning("[ERR] 轮询异常: %s", err)
                gh_token = None
            time.sleep(max(5, args.interval))
    finally:
        try:
            lock_handle.close()
        except Exception:
            pass


if __name__ == "__main__":
    main()
