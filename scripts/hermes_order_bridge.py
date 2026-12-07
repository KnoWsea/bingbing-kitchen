# -*- coding: utf-8 -*-
r"""
饼饼小厨房 -> 微信实时订单转发桥接脚本（支持 企业微信自建应用+微信插件 / Hermes 微信 Bot 双通道）

原理:
  1. 轮询 GitHub 私有订单仓 KnoWsea/bingbing-kitchen-orders 中的 kitchen-state.json
  2. 根据 C:\Users\admin\AppData\Local\CPA-Stack\kitchen-notify.json 选择推送通道:
     - wecom : 企业微信自建应用 API + 微信插件（推荐：永不过期、不限连发、原生文字+实拍图）
     - hermes: 本机 Hermes 默认 Profile 微信 iLink Bot（兼容模式）
  3. 发现新订单、修改订单、取消订单或新评价 -> 立刻推送通知，并在本地+云端记录去重
  4. 内置单实例文件锁 (C:\Users\admin\AppData\Local\CPA-Stack\watchdog\kitchen-bridge.lock)，
     已接入 startCpaHermes 开机启动任务与 CPA-SSH-Watchdog 每 5 分钟保活巡检，绝不会重复多开！

用法:
  - 发送测试消息验证当前通道连通:
      python -X utf8 C:\Users\admin\bingbing-kitchen\scripts\hermes_order_bridge.py --test
  - 指定企业微信通道测试（文字 / 图片）:
      python -X utf8 C:\Users\admin\bingbing-kitchen\scripts\hermes_order_bridge.py --test --channel wecom
      python -X utf8 C:\Users\admin\bingbing-kitchen\scripts\hermes_order_bridge.py --test-image demo.jpg --channel wecom
  - 单次检查新订单/修改/取消/评价:
      python -X utf8 C:\Users\admin\bingbing-kitchen\scripts\hermes_order_bridge.py --once
  - 后台常驻实时监听（默认 8 秒轮询）:
      python -X utf8 C:\Users\admin\bingbing-kitchen\scripts\hermes_order_bridge.py --interval 8
"""
import argparse
import base64
import datetime
import hashlib
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import logging
from logging.handlers import RotatingFileHandler
import msvcrt
import os
from pathlib import Path
import re
import secrets
import struct
import subprocess
import sys
import time
import urllib.error
from urllib.parse import parse_qs, quote, urlencode, urlparse
import urllib.request
import uuid

try:
    from cryptography.hazmat.backends import default_backend
    from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
except ImportError:
    default_backend = Cipher = algorithms = modes = None

USER_HOME = Path(r"C:\Users\admin")
HERMES_HOME = os.environ.get("HERMES_HOME") or str(USER_HOME / "AppData" / "Local" / "hermes")
ORDER_REPO = os.environ.get("KITCHEN_ORDER_REPO") or "KnoWsea/bingbing-kitchen-orders"
STATE_FILE = "kitchen-state.json"
LOCAL_SEEN_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".hermes_notified_orders.json")
KITCHEN_URL = "https://knowsea.github.io/bingbing-kitchen/app/"

WATCHDOG_DIR = USER_HOME / "AppData" / "Local" / "CPA-Stack" / "watchdog"
LOG_DIR = USER_HOME / "AppData" / "Local" / "CPA-Stack" / "logs"
NOTIFY_CONFIG_FILE = Path(
    os.environ.get("KITCHEN_NOTIFY_CONFIG")
    or str(USER_HOME / "AppData" / "Local" / "CPA-Stack" / "kitchen-notify.json")
)
LOCK_FILE = WATCHDOG_DIR / "kitchen-bridge.lock"
LOG_FILE = LOG_DIR / "kitchen-bridge.log"
WECOM_DEFAULT_API_BASE = "https://qyapi.weixin.qq.com"

ILINK_APP_ID = "bot"
CHANNEL_VERSION = "2.2.0"
ILINK_CLIENT_VERSION = str((2 << 16) | (2 << 8) | 0)
WEIXIN_CDN_BASE_URL = "https://novac2c.cdn.weixin.qq.com/c2c"
MEDIA_IMAGE = 1
ITEM_TEXT = 1
ITEM_IMAGE = 2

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
        "context_token_path": ctx_path,
        "context_token_mtime": os.path.getmtime(ctx_path) if os.path.exists(ctx_path) else 0.0,
    }


def _is_session_blocked_resp(resp: dict) -> bool:
    ret = resp.get("ret", 0)
    errcode = resp.get("errcode", 0)
    return ret in (-2, -14) or errcode in (-2, -14)


def _get_context_token_mtime() -> float:
    acc_dir = os.path.join(HERMES_HOME, "weixin", "accounts")
    if not os.path.isdir(acc_dir):
        return 0.0
    latest = 0.0
    for fn in os.listdir(acc_dir):
        if fn.endswith(".context-tokens.json"):
            try:
                latest = max(latest, os.path.getmtime(os.path.join(acc_dir, fn)))
            except OSError:
                pass
    return latest


def _ilink_post(wx: dict, endpoint: str, payload: dict, timeout: int = 15) -> dict:
    full_payload = {**payload, "base_info": {"channel_version": CHANNEL_VERSION}}
    body_str = json.dumps(full_payload, ensure_ascii=False, separators=(",", ":"))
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
        f"{wx['base_url']}/{endpoint.lstrip('/')}",
        data=body_bytes,
        headers=headers,
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read().decode("utf-8", errors="replace")
        return json.loads(raw) if raw.strip() else {"ret": 0}


def _send_ilink_items(wx: dict, item_list: list) -> dict:
    """发送 iLink 消息体，遇过期 context_token 自动降级无 token 重试一次"""
    ctx_tok = wx.get("context_token") or ""
    for attempt in range(2):
        msg = {
            "from_user_id": "",
            "to_user_id": wx["to_user_id"],
            "client_id": f"bbk-{uuid.uuid4().hex[:16]}",
            "message_type": 2,
            "message_state": 2,
            "item_list": item_list,
        }
        if ctx_tok:
            msg["context_token"] = ctx_tok
        resp = _ilink_post(wx, "ilink/bot/sendmessage", {"msg": msg}, timeout=15)
        ret = resp.get("ret", 0)
        errcode = resp.get("errcode", 0)
        if ret in (0, None) and errcode in (0, None):
            return resp
        if attempt == 0 and ctx_tok and (ret in (-14, -2) or errcode in (-14, -2)):
            ctx_tok = ""
            continue
        return resp
    return {"ret": -1, "errmsg": "send failed"}


def send_hermes_weixin_text(wx: dict, text: str) -> dict:
    """复用 Hermes iLink Bot 协议主动推送私信文本到你的微信"""
    return _send_ilink_items(wx, [{"type": ITEM_TEXT, "text_item": {"text": text}}])


def _aes128_ecb_encrypt(plaintext: bytes, key: bytes) -> bytes:
    if Cipher is None:
        raise RuntimeError("当前 Python 未安装 cryptography，无法加密上传微信图片")
    pad_len = 16 - (len(plaintext) % 16)
    padded = plaintext + bytes([pad_len] * pad_len)
    encryptor = Cipher(algorithms.AES(key), modes.ECB(), backend=default_backend()).encryptor()
    return encryptor.update(padded) + encryptor.finalize()


def send_hermes_weixin_image(wx: dict, img_bytes: bytes) -> dict:
    """复用 Hermes 微信 iLink Bot 图片协议：getuploadurl -> AES-128-ECB CDN 上传 -> sendmessage image_item"""
    if not img_bytes:
        raise ValueError("空图片内容")
    filekey = secrets.token_hex(16)
    aes_key = secrets.token_bytes(16)
    rawsize = len(img_bytes)
    rawfilemd5 = hashlib.md5(img_bytes).hexdigest()
    filesize = ((rawsize + 16) // 16) * 16

    upload_resp = _ilink_post(
        wx,
        "ilink/bot/getuploadurl",
        {
            "filekey": filekey,
            "media_type": MEDIA_IMAGE,
            "to_user_id": wx["to_user_id"],
            "rawsize": rawsize,
            "rawfilemd5": rawfilemd5,
            "filesize": filesize,
            "no_need_thumb": True,
            "aeskey": aes_key.hex(),
        },
        timeout=15,
    )
    upload_param = str(upload_resp.get("upload_param") or "")
    upload_url = str(upload_resp.get("upload_full_url") or "") or (
        f"{WEIXIN_CDN_BASE_URL}/upload?encrypted_query_param={quote(upload_param, safe='')}&filekey={quote(filekey, safe='')}"
        if upload_param
        else ""
    )
    if not upload_url:
        raise RuntimeError(f"getuploadurl 未返回上传地址: {upload_resp}")

    ciphertext = _aes128_ecb_encrypt(img_bytes, aes_key)
    cdn_req = urllib.request.Request(
        upload_url,
        data=ciphertext,
        headers={"Content-Type": "application/octet-stream"},
        method="POST",
    )
    with urllib.request.urlopen(cdn_req, timeout=45) as cdn_resp:
        encrypted_query_param = cdn_resp.headers.get("x-encrypted-param") or ""
        cdn_resp.read()
    if not encrypted_query_param:
        raise RuntimeError("微信 CDN 上传响应缺少 x-encrypted-param 头")

    # iLink 规范要求 aes_key 传 base64(hex_string) 而非 base64(raw_bytes)，否则图片会显示灰块
    aes_key_for_api = base64.b64encode(aes_key.hex().encode("ascii")).decode("ascii")
    image_item = {
        "type": ITEM_IMAGE,
        "image_item": {
            "media": {
                "encrypt_query_param": encrypted_query_param,
                "aes_key": aes_key_for_api,
                "encrypt_type": 1,
            },
            "mid_size": len(ciphertext),
        },
    }
    return _send_ilink_items(wx, [image_item])


def load_notify_config() -> dict:
    """读取本地通知通道配置（不入 Git 仓库），默认兼容 Hermes"""
    cfg = {"channel": "hermes", "wecom": {}}
    if NOTIFY_CONFIG_FILE.exists():
        try:
            raw = json.loads(NOTIFY_CONFIG_FILE.read_text(encoding="utf-8-sig"))
            if isinstance(raw, dict):
                cfg.update(raw)
        except Exception as err:
            LOGGER.warning("[WARN] 读取 %s 失败，回退默认配置: %s", NOTIFY_CONFIG_FILE, err)

    env_channel = (os.environ.get("KITCHEN_NOTIFY_CHANNEL") or "").strip().lower()
    if env_channel in ("wecom", "hermes"):
        cfg["channel"] = env_channel

    wecom = dict(cfg.get("wecom") or {})
    if os.environ.get("WECOM_CORPID"):
        wecom["corpid"] = os.environ["WECOM_CORPID"].strip()
    if os.environ.get("WECOM_AGENTID"):
        wecom["agentid"] = os.environ["WECOM_AGENTID"].strip()
    if os.environ.get("WECOM_CORPSECRET"):
        wecom["corpsecret"] = os.environ["WECOM_CORPSECRET"].strip()
    if os.environ.get("WECOM_TOUSER"):
        wecom["touser"] = os.environ["WECOM_TOUSER"].strip()
    if os.environ.get("WECOM_API_BASE"):
        wecom["api_base"] = os.environ["WECOM_API_BASE"].strip()
    if os.environ.get("WECOM_PROXY"):
        wecom["proxy"] = os.environ["WECOM_PROXY"].strip()
    cfg["wecom"] = wecom
    cfg["channel"] = str(cfg.get("channel") or "hermes").strip().lower()
    return cfg


def save_notify_config(cfg: dict) -> None:
    NOTIFY_CONFIG_FILE.parent.mkdir(parents=True, exist_ok=True)
    NOTIFY_CONFIG_FILE.write_text(
        json.dumps(cfg, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


def _extract_ip_from_errmsg(errmsg: str) -> str:
    m = re.search(r"from ip:\s*([0-9a-fA-F:.]+)", errmsg or "")
    return m.group(1) if m else ""


class WeComNotifier:
    """企业微信自建应用推送客户端（配合「微信插件」直接在个人微信收消息和实拍图）"""

    name = "企业微信"

    def __init__(self, wecom_cfg: dict):
        self.corpid = str(wecom_cfg.get("corpid") or "").strip()
        self.corpsecret = str(wecom_cfg.get("corpsecret") or "").strip()
        agentid_raw = str(wecom_cfg.get("agentid") or "").strip()
        if not self.corpid or not self.corpsecret or not agentid_raw:
            raise RuntimeError(
                f"企业微信配置不完整，请在 {NOTIFY_CONFIG_FILE} 填写 corpid、agentid、corpsecret。"
            )
        try:
            self.agentid = int(agentid_raw)
        except ValueError as err:
            raise RuntimeError(f"企业微信 agentid 必须为整数，当前值: {agentid_raw}") from err
        self.touser = str(wecom_cfg.get("touser") or "@all").strip() or "@all"
        self.api_base = str(wecom_cfg.get("api_base") or WECOM_DEFAULT_API_BASE).strip().rstrip("/")
        self.proxy = str(wecom_cfg.get("proxy") or "").strip()
        self._access_token = ""
        self._token_expires_at = 0.0

    def _opener(self):
        if self.proxy:
            return urllib.request.build_opener(
                urllib.request.ProxyHandler({"http": self.proxy, "https": self.proxy})
            )
        return urllib.request.build_opener()

    def _request_json(self, url: str, data: bytes | None = None, headers: dict | None = None, timeout: int = 20) -> dict:
        req = urllib.request.Request(
            url,
            data=data,
            headers=headers or {},
            method="POST" if data is not None else "GET",
        )
        with self._opener().open(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            return json.loads(raw) if raw.strip() else {"errcode": 0}

    def get_access_token(self, force_refresh: bool = False) -> str:
        now = time.time()
        if not force_refresh and self._access_token and now < self._token_expires_at - 300:
            return self._access_token
        qs = urlencode({"corpid": self.corpid, "corpsecret": self.corpsecret})
        resp = self._request_json(f"{self.api_base}/cgi-bin/gettoken?{qs}", timeout=15)
        errcode = int(resp.get("errcode") or 0)
        if errcode != 0 or not resp.get("access_token"):
            ip_hint = _extract_ip_from_errmsg(str(resp.get("errmsg") or ""))
            extra = f"（当前出口 IP: {ip_hint}，请加入企业微信「企业可信IP」白名单）" if errcode == 60020 and ip_hint else ""
            raise RuntimeError(f"获取企业微信 access_token 失败: {resp}{extra}")
        self._access_token = str(resp["access_token"])
        expires_in = int(resp.get("expires_in") or 7200)
        self._token_expires_at = now + max(60, expires_in)
        return self._access_token

    def _post_with_token_retry(self, path: str, body: bytes, content_type: str, timeout: int = 20) -> dict:
        for attempt in range(2):
            token = self.get_access_token(force_refresh=(attempt == 1))
            sep = "&" if "?" in path else "?"
            url = f"{self.api_base}/{path.lstrip('/')}{sep}access_token={quote(token, safe='')}"
            resp = self._request_json(
                url,
                data=body,
                headers={"Content-Type": content_type},
                timeout=timeout,
            )
            errcode = int(resp.get("errcode") or 0)
            if attempt == 0 and errcode in (40014, 41001, 42001):
                continue
            return resp
        return {"errcode": -1, "errmsg": "wecom send failed"}

    def send_text(self, text: str) -> dict:
        payload = {
            "touser": self.touser,
            "msgtype": "text",
            "agentid": self.agentid,
            "text": {"content": text},
            "safe": 0,
            "enable_duplicate_check": 0,
        }
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        return self._post_with_token_retry("cgi-bin/message/send", body, "application/json; charset=utf-8", timeout=15)

    def send_image(self, img_bytes: bytes) -> dict:
        if not img_bytes:
            raise ValueError("空图片内容")
        is_png = img_bytes[:8] == b"\x89PNG\r\n\x1a\n"
        filename = "review.png" if is_png else "review.jpg"
        mime = "image/png" if is_png else "image/jpeg"
        boundary = f"----BbkWeComBoundary{secrets.token_hex(12)}"
        parts = [
            f"--{boundary}\r\n".encode("ascii"),
            (
                f'Content-Disposition: form-data; name="media"; filename="{filename}"; filelength={len(img_bytes)}\r\n'
                f"Content-Type: {mime}\r\n\r\n"
            ).encode("utf-8"),
            img_bytes,
            f"\r\n--{boundary}--\r\n".encode("ascii"),
        ]
        multipart_body = b"".join(parts)
        upload_resp = self._post_with_token_retry(
            "cgi-bin/media/upload?type=image",
            multipart_body,
            f"multipart/form-data; boundary={boundary}",
            timeout=35,
        )
        if int(upload_resp.get("errcode") or 0) != 0 or not upload_resp.get("media_id"):
            return upload_resp
        payload = {
            "touser": self.touser,
            "msgtype": "image",
            "agentid": self.agentid,
            "image": {"media_id": str(upload_resp["media_id"])},
            "safe": 0,
        }
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        return self._post_with_token_retry("cgi-bin/message/send", body, "application/json; charset=utf-8", timeout=15)


class HermesNotifier:
    """兼容模式：复用 Hermes 默认 Profile 微信 iLink Bot"""

    name = "Hermes 微信"

    def __init__(self):
        self.wx = load_hermes_weixin_account()

    def send_text(self, text: str) -> dict:
        return send_hermes_weixin_text(self.wx, text)

    def send_image(self, img_bytes: bytes) -> dict:
        return send_hermes_weixin_image(self.wx, img_bytes)


def create_notifier(channel_override: str = ""):
    cfg = load_notify_config()
    channel = (channel_override or cfg.get("channel") or "hermes").strip().lower()
    if channel == "wecom":
        return "wecom", WeComNotifier(cfg.get("wecom") or {})
    return "hermes", HermesNotifier()


def _is_send_ok(resp: dict) -> bool:
    ret = resp.get("ret", 0)
    errcode = resp.get("errcode", 0)
    return ret in (0, None) and errcode in (0, None)


def _describe_send_error(channel: str, resp: dict) -> str:
    errcode = int(resp.get("errcode") or 0)
    if channel == "wecom" and errcode == 60020:
        ip_hint = _extract_ip_from_errmsg(str(resp.get("errmsg") or ""))
        if ip_hint:
            return f"{resp}（当前出口 IP 为 {ip_hint}，请将其加入企业微信应用「企业可信IP」白名单）"
    if channel == "hermes" and _is_session_blocked_resp(resp):
        return f"{resp}（若提示 prepare failed，请在微信给 Hermes 机器人发任意一句话刷新会话）"
    return str(resp)


def _decrypt_wecom_echostr(encoding_aes_key: str, echostr: str, expected_corpid: str = "") -> str:
    if Cipher is None:
        raise RuntimeError("当前 Python 未安装 cryptography，无法解密企业微信回调 echostr")
    aes_key = base64.b64decode(encoding_aes_key.strip() + "=")
    if len(aes_key) != 32:
        raise ValueError(f"EncodingAESKey 长度异常（解码后应为 32 字节，实际 {len(aes_key)}）")
    iv = aes_key[:16]
    ciphertext = base64.b64decode(echostr)
    decryptor = Cipher(algorithms.AES(aes_key), modes.CBC(iv), backend=default_backend()).decryptor()
    padded = decryptor.update(ciphertext) + decryptor.finalize()
    pad_len = padded[-1]
    if pad_len < 1 or pad_len > 32:
        raise ValueError(f"PKCS#7 padding 异常: {pad_len}")
    content = padded[:-pad_len]
    msg_len = struct.unpack("!I", content[16:20])[0]
    msg_bytes = content[20 : 20 + msg_len]
    receive_id = content[20 + msg_len :].decode("utf-8", errors="replace")
    if expected_corpid and receive_id and receive_id != expected_corpid:
        raise ValueError(f"CorpID 不匹配: expected={expected_corpid}, got={receive_id}")
    return msg_bytes.decode("utf-8")


def run_wecom_callback_verifier(corpid: str, token: str, encoding_aes_key: str, port: int = 18799) -> None:
    """临时本地 HTTP 服务，专门配合内网穿透完成企业微信「设置API接收」URL 校验以解锁「企业可信IP」"""

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):
            LOGGER.info("[WECOM-CB] " + fmt, *args)

        def do_GET(self):
            parsed = urlparse(self.path)
            qs = parse_qs(parsed.query)
            msg_sig = (qs.get("msg_signature") or [""])[0]
            ts = (qs.get("timestamp") or [""])[0]
            nonce = (qs.get("nonce") or [""])[0]
            echostr = (qs.get("echostr") or [""])[0]
            if not (msg_sig and ts and nonce and echostr):
                self.send_response(200)
                self.send_header("Content-Type", "text/plain; charset=utf-8")
                self.end_headers()
                self.wfile.write(b"wecom callback verifier ready")
                return
            calc = hashlib.sha1("".join(sorted([token, ts, nonce, echostr])).encode("utf-8")).hexdigest()
            if calc != msg_sig:
                LOGGER.warning("[WECOM-CB] 签名校验失败: expected=%s got=%s", calc, msg_sig)
                self.send_response(403)
                self.end_headers()
                self.wfile.write(b"invalid signature")
                return
            try:
                plain = _decrypt_wecom_echostr(encoding_aes_key, echostr, expected_corpid=corpid)
            except Exception as err:
                LOGGER.warning("[WECOM-CB] echostr 解密失败: %s", err)
                self.send_response(400)
                self.end_headers()
                self.wfile.write(str(err).encode("utf-8"))
                return
            LOGGER.info("[WECOM-CB] 企业微信回调 URL 校验成功！已返回明文 echostr。")
            self.send_response(200)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.end_headers()
            self.wfile.write(plain.encode("utf-8"))

        def do_POST(self):
            length = int(self.headers.get("Content-Length") or 0)
            if length > 0:
                self.rfile.read(length)
            self.send_response(200)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.end_headers()
            self.wfile.write(b"success")

    server = HTTPServer(("127.0.0.1", port), Handler)
    LOGGER.info("🔐 企业微信回调验证服务已启动: http://127.0.0.1:%d （Ctrl+C 结束）", port)
    try:
        server.serve_forever()
    finally:
        server.server_close()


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


def format_review_message(order: dict) -> str:
    review = order.get("review") or {}
    rating = max(1, min(5, int(review.get("rating") or 5)))
    stars = "⭐" * rating
    ts = review.get("createdAt") or order.get("updatedAt") or int(time.time() * 1000)
    dt_str = datetime.datetime.fromtimestamp(ts / 1000.0).strftime("%m-%d %H:%M")
    reviewer = (review.get("reviewerName") or order.get("dinerName") or "食客").strip()
    items = order.get("items") or []
    dish_summary = "、".join(
        f"{it.get('name')}×{it.get('qty', 1)}" if int(it.get("qty") or 1) > 1 else str(it.get("name"))
        for it in items
    )
    comment = (review.get("comment") or "").strip()
    photos = review.get("photos") or []
    lines = [
        "🌟 【饼饼小厨房 · 收到订单评价啦！】",
        f"评分：{stars}（{rating}/5）",
        f"评价人：{reviewer}（用餐时间：{order.get('mealTime', '')}）",
        f"菜品：{dish_summary}",
        f"评价时间：{dt_str}",
        "——————————",
    ]
    if comment:
        lines.append(f"评语：{comment}")
    if photos:
        lines.append(f"附带实拍图：{len(photos)} 张（紧接着发送）")
    lines.append("订单已自动标记为「已完成」～")
    return "\n".join(lines)


def fetch_repo_file_bytes(gh_token: str, repo_path: str) -> bytes | None:
    clean_path = (repo_path or "").lstrip("/")
    if not clean_path:
        return None
    url = f"https://api.github.com/repos/{ORDER_REPO}/contents/{quote(clean_path, safe='/')}?ref=main"
    req = urllib.request.Request(
        url,
        headers={
            "Authorization": f"Bearer {gh_token}",
            "Accept": "application/vnd.github.raw",
            "User-Agent": "bingbing-kitchen-bridge",
        },
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        return resp.read()


def resolve_review_photo_bytes(gh_token: str, photo: dict) -> bytes | None:
    repo_path = (photo.get("repoPath") or "").strip()
    if repo_path:
        try:
            data = fetch_repo_file_bytes(gh_token, repo_path)
            if data:
                return data
        except Exception as err:
            LOGGER.warning("[WARN] 拉取评价原图 %s 失败，回退使用预览图: %s", repo_path, err)
    data_url = (photo.get("dataUrl") or "").strip()
    if data_url and "," in data_url:
        try:
            return base64.b64decode(data_url.split(",", 1)[1])
        except Exception as err:
            LOGGER.warning("[WARN] 解码评价预览图失败: %s", err)
    return None


def load_seen_state() -> tuple[set, set, dict, set]:
    if not os.path.exists(LOCAL_SEEN_PATH):
        return set(), set(), {}, set()
    try:
        raw = json.load(open(LOCAL_SEEN_PATH, "r", encoding="utf-8"))
        if isinstance(raw, list):
            return set(raw), set(), {}, set()
        if isinstance(raw, dict):
            edited = raw.get("edited")
            return (
                set(raw.get("notified") or []),
                set(raw.get("cancelled") or []),
                edited if isinstance(edited, dict) else {},
                set(raw.get("reviewed") or []),
            )
    except Exception:
        pass
    return set(), set(), {}, set()


def save_seen_state(seen_notified: set, seen_cancelled: set, seen_edited: dict, seen_reviewed: set):
    with open(LOCAL_SEEN_PATH, "w", encoding="utf-8") as f:
        json.dump(
            {
                "notified": sorted(seen_notified),
                "cancelled": sorted(seen_cancelled),
                "edited": seen_edited,
                "reviewed": sorted(seen_reviewed),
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


def check_once(gh_token: str, channel_override: str = "", cached_notifier=None) -> tuple[int, bool, object]:
    """检查一次云端订单仓，返回 (本次成功发送条数, 是否命中发送退避/限流, 复用的 notifier)"""
    state, sha = fetch_cloud_state(gh_token)
    if not state or not state.get("orders"):
        return 0, False, cached_notifier

    seen_notified, seen_cancelled, seen_edited, seen_reviewed = load_seen_state()
    channel = (channel_override or load_notify_config().get("channel") or "hermes").strip().lower()
    notifier = cached_notifier
    notified_now = 0
    changed = False
    session_blocked = False
    sent_any_this_cycle = False

    def ensure_notifier():
        nonlocal notifier, channel
        if channel == "hermes":
            # Hermes 需要每次重载最新 context_token
            channel, notifier = create_notifier("hermes")
        elif notifier is None:
            channel, notifier = create_notifier(channel)
        return notifier

    def pace_send():
        nonlocal sent_any_this_cycle
        if sent_any_this_cycle:
            time.sleep(0.35 if channel == "wecom" else 1.5)
        sent_any_this_cycle = True

    def is_blocked(resp: dict) -> bool:
        if channel == "wecom":
            return int(resp.get("errcode") or 0) == 60020
        return _is_session_blocked_resp(resp)

    for order in reversed(state["orders"]):
        if session_blocked:
            break
        oid = order.get("id")
        if not oid:
            continue

        status = order.get("status")

        # 1. 取消订单通知
        if status == "cancelled":
            seen_notified.add(oid)
            if oid in seen_cancelled or order.get("hermesCancelNotifiedAt"):
                continue
            sender = ensure_notifier()
            pace_send()
            resp = sender.send_text(format_cancel_message(order))
            if _is_send_ok(resp):
                order["hermesCancelNotifiedAt"] = int(time.time() * 1000)
                seen_cancelled.add(oid)
                changed = True
                notified_now += 1
                LOGGER.info("[CANCEL SENT] 订单 %s (%s) 取消已通过%s通知饼饼！", oid, order.get("dinerName"), sender.name)
            else:
                LOGGER.warning("[WARN] 取消推送返回异常: %s", _describe_send_error(channel, resp))
                if is_blocked(resp):
                    session_blocked = True
            continue

        # 2. 新订单通知
        if oid not in seen_notified and not order.get("hermesNotifiedAt") and status not in ("ready", "done"):
            sender = ensure_notifier()
            pace_send()
            resp = sender.send_text(format_order_message(order))
            if _is_send_ok(resp):
                order["hermesNotifiedAt"] = int(time.time() * 1000)
                seen_notified.add(oid)
                if order.get("editedAt"):
                    order["hermesEditNotifiedAt"] = order["editedAt"]
                    seen_edited[oid] = order["editedAt"]
                changed = True
                notified_now += 1
                LOGGER.info("[SENT] 订单 %s (%s) 已通过%s通知饼饼！", oid, order.get("dinerName"), sender.name)
            else:
                LOGGER.warning("[WARN] 订单推送返回异常: %s", _describe_send_error(channel, resp))
                if is_blocked(resp):
                    session_blocked = True
            continue

        # 3. 订单修改通知（支持多人多次编辑，每次新 editedAt 都会触发一次提醒）
        edited_at = int(order.get("editedAt") or 0)
        last_edit_notified = max(int(order.get("hermesEditNotifiedAt") or 0), int(seen_edited.get(oid) or 0))
        if edited_at > last_edit_notified and status != "done":
            sender = ensure_notifier()
            pace_send()
            resp = sender.send_text(format_edit_message(order))
            if _is_send_ok(resp):
                order["hermesEditNotifiedAt"] = edited_at
                seen_edited[oid] = edited_at
                changed = True
                notified_now += 1
                LOGGER.info("[EDIT SENT] 订单 %s 修改已通过%s通知饼饼！", oid, sender.name)
            else:
                LOGGER.warning("[WARN] 修改推送返回异常: %s", _describe_send_error(channel, resp))
                if is_blocked(resp):
                    session_blocked = True
                    continue

        # 4. 订单评价通知（文字必达 + 尝试逐张发送评价实拍图，单图失败不影响文字送达）
        review = order.get("review")
        if isinstance(review, dict) and oid not in seen_reviewed and not order.get("hermesReviewNotifiedAt"):
            sender = ensure_notifier()
            pace_send()
            resp = sender.send_text(format_review_message(order))
            if _is_send_ok(resp):
                sent_imgs = 0
                photos = review.get("photos") or []
                for idx, photo in enumerate(photos):
                    if not isinstance(photo, dict):
                        continue
                    try:
                        img_bytes = resolve_review_photo_bytes(gh_token, photo)
                        if not img_bytes:
                            continue
                        time.sleep(0.3 if channel == "wecom" else 0.8)
                        img_resp = sender.send_image(img_bytes)
                        if _is_send_ok(img_resp):
                            sent_imgs += 1
                        else:
                            LOGGER.warning(
                                "[WARN] 订单 %s 第 %d 张评价图发送失败（文字已送达）: %s",
                                oid,
                                idx + 1,
                                _describe_send_error(channel, img_resp),
                            )
                    except Exception as img_exc:
                        LOGGER.warning("[WARN] 订单 %s 第 %d 张评价图发送异常（文字已送达）: %s", oid, idx + 1, img_exc)

                order["hermesReviewNotifiedAt"] = int(time.time() * 1000)
                seen_reviewed.add(oid)
                changed = True
                notified_now += 1
                LOGGER.info(
                    "[REVIEW SENT] 订单 %s 评价已通过%s通知饼饼（附带图片成功 %d/%d 张）！",
                    oid,
                    sender.name,
                    sent_imgs,
                    len(photos),
                )
            else:
                LOGGER.warning("[WARN] 评价推送返回异常: %s", _describe_send_error(channel, resp))
                if is_blocked(resp):
                    session_blocked = True

    if changed:
        save_seen_state(seen_notified, seen_cancelled, seen_edited, seen_reviewed)
        if sha:
            try:
                push_cloud_state(gh_token, state, sha)
            except Exception as err:
                LOGGER.warning("[WARN] 回写云端通知状态失败（本地已记录防重复）: %s", err)
    return notified_now, session_blocked, (notifier if channel == "wecom" else None)


def main():
    setup_logging()
    parser = argparse.ArgumentParser(description="饼饼小厨房 -> 企业微信 / Hermes 微信实时订单提醒桥接")
    parser.add_argument("--channel", choices=["wecom", "hermes"], default="", help="指定通道（默认读取 kitchen-notify.json）")
    parser.add_argument("--test", action="store_true", help="立即发送一条测试微信消息确认连通")
    parser.add_argument("--test-image", type=str, default="", help="测试通过当前通道发送一张本地图片")
    parser.add_argument("--once", action="store_true", help="仅检查一次新订单后退出")
    parser.add_argument("--interval", type=int, default=8, help="轮询间隔（秒），默认 8 秒")
    parser.add_argument("--save-wecom", action="store_true", help="保存企业微信凭据到本地配置文件")
    parser.add_argument("--corpid", type=str, default="", help="企业微信 CorpID")
    parser.add_argument("--agentid", type=str, default="", help="企业微信自建应用 AgentId")
    parser.add_argument("--corpsecret", type=str, default="", help="企业微信自建应用 Secret")
    parser.add_argument("--touser", type=str, default="@all", help="企业微信接收成员（默认 @all）")
    parser.add_argument("--api-base", type=str, default="", help="可选企业微信 API 反代地址")
    parser.add_argument("--enable-wecom", action="store_true", help="配合 --save-wecom 立即将默认通道切换为 wecom")
    parser.add_argument("--verify-wecom-callback", action="store_true", help="启动临时企业微信 API 接收 URL 校验服务")
    parser.add_argument("--cb-token", type=str, default="", help="企业微信接收消息 Token")
    parser.add_argument("--cb-aes-key", type=str, default="", help="企业微信接收消息 EncodingAESKey")
    parser.add_argument("--cb-port", type=int, default=18799, help="回调校验服务本地端口，默认 18799")
    args = parser.parse_args()

    if args.verify_wecom_callback:
        if not args.cb_token or not args.cb_aes_key:
            raise SystemExit("请提供 --cb-token 和 --cb-aes-key")
        run_wecom_callback_verifier(args.corpid, args.cb_token, args.cb_aes_key, port=args.cb_port)
        return

    if args.save_wecom:
        cfg = load_notify_config()
        wecom = dict(cfg.get("wecom") or {})
        if args.corpid:
            wecom["corpid"] = args.corpid.strip()
        if args.agentid:
            wecom["agentid"] = int(args.agentid.strip())
        if args.corpsecret:
            wecom["corpsecret"] = args.corpsecret.strip()
        if args.touser:
            wecom["touser"] = args.touser.strip()
        if args.api_base:
            wecom["api_base"] = args.api_base.strip().rstrip("/")
        cfg["wecom"] = wecom
        if args.enable_wecom:
            cfg["channel"] = "wecom"
        save_notify_config(cfg)
        LOGGER.info("已保存企业微信配置到 %s（当前通道: %s）", NOTIFY_CONFIG_FILE, cfg["channel"])
        return

    if args.test_image:
        channel, sender = create_notifier(args.channel)
        img_data = Path(args.test_image).read_bytes()
        resp = sender.send_image(img_data)
        LOGGER.info("%s测试图片发送返回: %s", sender.name, _describe_send_error(channel, resp))
        if not _is_send_ok(resp):
            raise SystemExit(1)
        return

    if args.test:
        channel, sender = create_notifier(args.channel)
        resp = sender.send_text(
            f"🍳 【饼饼小厨房 · {sender.name}通知测试成功！】\n"
            "以后在点菜 App 下单、改单、取消或评价（含实拍图），这里都会秒级推送到你的微信啦~"
        )
        LOGGER.info("%s测试发送返回: %s", sender.name, _describe_send_error(channel, resp))
        if not _is_send_ok(resp):
            raise SystemExit(1)
        return

    if args.once:
        gh_token = get_github_token()
        n, blocked, _ = check_once(gh_token, channel_override=args.channel)
        LOGGER.info("单次检查完成，新通知 %d 条订单事件（blocked=%s）。", n, blocked)
        return

    lock_handle = acquire_singleton_lock()
    if lock_handle is None:
        LOGGER.info("桥接守护进程已在运行中，本次跳过重复启动。")
        return

    active_cfg = load_notify_config()
    active_channel = (args.channel or active_cfg.get("channel") or "hermes").strip().lower()
    poll_interval = max(5, min(int(args.interval or 8), 8))
    LOGGER.info(
        "🍳 饼饼小厨房微信桥接已启动 (pid=%d) | 通道=%s | 监听 %s（每 %ds）...",
        os.getpid(),
        active_channel,
        ORDER_REPO,
        poll_interval,
    )
    gh_token = None
    cached_notifier = None
    blocked_since_mtime = None
    blocked_retry_at = 0.0
    try:
        while True:
            try:
                cur_channel = (args.channel or load_notify_config().get("channel") or "hermes").strip().lower()
                if cur_channel != active_channel:
                    LOGGER.info("[SWITCH] 检测到通知通道已热切换: %s -> %s", active_channel, cur_channel)
                    active_channel = cur_channel
                    cached_notifier = None
                    blocked_since_mtime = None
                    blocked_retry_at = 0.0

                # 若 Hermes 会话处于 prepare failed 退避状态，监测 context-tokens.json 更新则 3 秒内立即唤醒补发
                if blocked_since_mtime is not None:
                    if active_channel == "hermes":
                        cur_mtime = _get_context_token_mtime()
                        if cur_mtime > blocked_since_mtime:
                            LOGGER.info("[WAKE] 检测到微信 context_token 已刷新，立即恢复推送！")
                            blocked_since_mtime = None
                            blocked_retry_at = 0.0
                        elif time.time() < blocked_retry_at:
                            time.sleep(3)
                            continue
                    elif time.time() < blocked_retry_at:
                        time.sleep(5)
                        continue

                if not gh_token:
                    gh_token = get_github_token()
                _, session_blocked, cached_notifier = check_once(
                    gh_token,
                    channel_override=args.channel,
                    cached_notifier=cached_notifier,
                )
                if session_blocked:
                    if active_channel == "hermes":
                        cur_mtime = _get_context_token_mtime()
                        if blocked_since_mtime is None:
                            LOGGER.warning(
                                "[WAIT] 微信 iLink 会话已过期/限流（ret=-2 prepare failed），暂停刷屏并在微信给 Hermes 发任意一句话后自动秒级补发。"
                            )
                        blocked_since_mtime = cur_mtime
                        blocked_retry_at = time.time() + 120
                        time.sleep(3)
                    else:
                        if blocked_since_mtime is None:
                            LOGGER.warning("[WAIT] 企业微信接口暂不可用（如 60020 可信 IP 未放行），60 秒后自动重试。")
                        blocked_since_mtime = time.time()
                        blocked_retry_at = time.time() + 60
                        time.sleep(5)
                    continue
                blocked_since_mtime = None
                blocked_retry_at = 0.0
            except Exception as err:
                LOGGER.warning("[ERR] 轮询异常: %s", err)
                gh_token = None
                cached_notifier = None
            time.sleep(poll_interval)
    finally:
        try:
            lock_handle.close()
        except Exception:
            pass


if __name__ == "__main__":
    main()
