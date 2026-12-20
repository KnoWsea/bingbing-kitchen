# -*- coding: utf-8 -*-
"""
饼饼小厨房资源优化、OTA 打包与 GitHub Pages 双端安装页发布脚本:
1. covers: 把 49 张手绘菜品封面批量压缩为 512x512 WebP
2. docs <ver>:
   - 同步 dist/ -> docs/app/ (iOS / Web PWA)
   - 生成 docs/ota/bundle-v<ver>.zip (Android 原生免重装极速热更新包)
   - 若已编译 APK，同步至 docs/releases/bingbing-kitchen-v<ver>.apk
   - 写入双端安装引导页 docs/index.html 与 docs/version.json
"""
import datetime
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import zipfile

REPO_ROOT = r"C:\Users\admin\bingbing-kitchen"
ARTIFACT_DIR = r"C:\Users\admin\.gemini\antigravity-cli\brain\499d997c-eca1-4be2-a32a-30058d239051"
PUBLIC_DISHES = os.path.join(REPO_ROOT, "public", "dishes")
DIST_DIR = os.path.join(REPO_ROOT, "dist")
DOCS_DIR = os.path.join(REPO_ROOT, "docs")
DOCS_APP_DIR = os.path.join(DOCS_DIR, "app")
DOCS_OTA_DIR = os.path.join(DOCS_DIR, "ota")
DOCS_RELEASES_DIR = os.path.join(DOCS_DIR, "releases")
APK_DEBUG_PATH = os.path.join(REPO_ROOT, "android", "app", "build", "outputs", "apk", "debug", "app-debug.apk")
BASELINE_FILE = os.path.join(REPO_ROOT, "scripts", ".apk_baseline_hashes.json")
OTA_EXCLUDE_NAMES = {"icon-source.png", "icon-512.png", "apple-touch-icon.png", "icon-192.png", "favicon.svg"}


def _sha256_file(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def _is_always_in_delta(rel: str) -> bool:
    low = rel.lower()
    if low in ("index.html", "sw.js", "manifest.webmanifest"):
        return True
    if low.startswith("assets/") and (low.endswith(".js") or low.endswith(".css")):
        return True
    return False


def _ver_code(ver: str) -> int:
    parts = [int(p) for p in re.findall(r"\d+", ver)[:3]]
    while len(parts) < 3:
        parts.append(0)
    return parts[0] * 100 + parts[1] * 10 + parts[2]


def optimize_dish_covers():
    os.makedirs(PUBLIC_DISHES, exist_ok=True)
    by_id = {}
    for fn in os.listdir(ARTIFACT_DIR):
        m = re.match(r"^(d\d\d)_.*\.(jpg|jpeg|png|webp)$", fn, re.I)
        if not m:
            continue
        did = m.group(1).lower()
        full = os.path.join(ARTIFACT_DIR, fn)
        mtime = os.path.getmtime(full)
        if did not in by_id or mtime > by_id[did][0]:
            by_id[did] = (mtime, full)

    missing = [f"d{i:02d}" for i in range(1, 50) if f"d{i:02d}" not in by_id]
    if missing:
        print(f"[WARN] 尚缺 {len(missing)} 张菜品封面: {missing}")

    total_kb = 0.0
    converted = 0
    for i in range(1, 50):
        did = f"d{i:02d}"
        if did not in by_id:
            continue
        src = by_id[did][1]
        dst = os.path.join(PUBLIC_DISHES, f"{did}.webp")
        cmd = [
            "ffmpeg", "-y", "-loglevel", "error",
            "-i", src,
            "-vf", "scale=512:512:force_original_aspect_ratio=increase,crop=512:512",
            "-c:v", "libwebp", "-quality", "84",
            dst,
        ]
        subprocess.run(cmd, check=True)
        total_kb += os.path.getsize(dst) / 1024.0
        converted += 1

    print(f"[OK] 已优化 {converted}/49 张菜品手绘封面 -> {PUBLIC_DISHES} ({total_kb/1024:.2f} MB)")
    return converted, missing


def sync_docs(version: str = "1.1.1", apk_version: str | None = None):
    if not os.path.isdir(DIST_DIR):
        raise SystemExit("dist/ 不存在，请先运行 npm run build")

    apk_ver = apk_version or version
    os.makedirs(DOCS_DIR, exist_ok=True)
    os.makedirs(DOCS_OTA_DIR, exist_ok=True)
    os.makedirs(DOCS_RELEASES_DIR, exist_ok=True)

    # 1. 同步 Web / iOS PWA
    if os.path.exists(DOCS_APP_DIR):
        shutil.rmtree(DOCS_APP_DIR)
    shutil.copytree(DIST_DIR, DOCS_APP_DIR)

    # 2. 打包瘦身全量 OTA 热更新包（剔除无用原图与网页大图标，兼容老 APK）+ 极速增量差量包（~140KB）
    ota_name = f"bundle-v{version}.zip"
    ota_path = os.path.join(DOCS_OTA_DIR, ota_name)
    cur_hashes: dict[str, str] = {}
    with zipfile.ZipFile(ota_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for root, _, files in os.walk(DIST_DIR):
            for fn in files:
                if fn in OTA_EXCLUDE_NAMES:
                    continue
                full = os.path.join(root, fn)
                rel = os.path.relpath(full, DIST_DIR).replace("\\", "/")
                cur_hashes[rel] = _sha256_file(full)
                zf.write(full, rel)
    ota_mb = os.path.getsize(ota_path) / (1024.0 * 1024.0)
    print(f"[OK] 已生成瘦身全量 OTA 包: {ota_path} ({ota_mb:.2f} MB)")

    apk_code = _ver_code(apk_ver)
    if apk_ver == version:
        baseline = {"apkVersion": apk_ver, "apkVersionCode": apk_code, "files": cur_hashes}
        with open(BASELINE_FILE, "w", encoding="utf-8") as bf:
            json.dump(baseline, bf, ensure_ascii=False, indent=2)
    else:
        if os.path.isfile(BASELINE_FILE):
            with open(BASELINE_FILE, "r", encoding="utf-8") as bf:
                baseline = json.load(bf)
        else:
            baseline = {"apkVersion": apk_ver, "apkVersionCode": apk_code, "files": {}}

    base_files: dict[str, str] = baseline.get("files", {})
    delta_base_code = int(baseline.get("apkVersionCode", apk_code))
    delta_name = f"delta-v{version}.zip"
    delta_path = os.path.join(DOCS_OTA_DIR, delta_name)
    delta_count = 0
    with zipfile.ZipFile(delta_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as dzf:
        for root, _, files in os.walk(DIST_DIR):
            for fn in files:
                if fn in OTA_EXCLUDE_NAMES:
                    continue
                full = os.path.join(root, fn)
                rel = os.path.relpath(full, DIST_DIR).replace("\\", "/")
                if _is_always_in_delta(rel) or base_files.get(rel) != cur_hashes.get(rel):
                    dzf.write(full, rel)
                    delta_count += 1
    delta_kb = os.path.getsize(delta_path) / 1024.0
    print(f"[OK] 已生成极速增量 OTA 包: {delta_path} ({delta_kb:.1f} KB, {delta_count} files, baseCode={delta_base_code})")

    # 3. 同步 Android APK 到 docs/releases/（仅在未显式指定旧版 APK 或目标文件尚不存在时复制）
    apk_name = f"bingbing-kitchen-v{apk_ver}.apk"
    apk_dst = os.path.join(DOCS_RELEASES_DIR, apk_name)
    if os.path.isfile(APK_DEBUG_PATH) and (apk_ver == version or not os.path.isfile(apk_dst)):
        shutil.copy2(APK_DEBUG_PATH, apk_dst)
        apk_mb = os.path.getsize(apk_dst) / (1024.0 * 1024.0)
        print(f"[OK] 已同步 Android APK: {apk_dst} ({apk_mb:.2f} MB)")
    elif os.path.isfile(apk_dst):
        apk_mb = os.path.getsize(apk_dst) / (1024.0 * 1024.0)
        print(f"[OK] 保留已发布 Android APK: {apk_dst} ({apk_mb:.2f} MB)")

    # 4. 写入双端安装引导页 docs/index.html（支持 #setup=BBK1:... 自动免填配置，不抢跳，Android/iOS 均友好）
    landing_html = f"""<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>饼饼小厨房 · Android &amp; iOS 安装页</title>
  <link rel="icon" type="image/png" href="./app/icon-192.png?v=2" />
  <link rel="apple-touch-icon" sizes="180x180" href="./app/apple-touch-icon.png?v=2" />
  <style>
    * {{ box-sizing: border-box; }}
    body {{
      margin: 0;
      font-family: -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif;
      background-color: #FFF9F1;
      background-image:
        linear-gradient(90deg, rgba(217, 83, 79, 0.06) 50%, transparent 50%),
        linear-gradient(rgba(217, 83, 79, 0.06) 50%, transparent 50%);
      background-size: 26px 26px;
      color: #3D261C;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
      padding: 20px;
    }}
    .card {{
      background: #FFFCF8;
      border: 1.5px solid #EFE0CF;
      border-radius: 28px;
      padding: 28px 22px 24px;
      max-width: 400px;
      width: 100%;
      text-align: center;
      box-shadow: 0 10px 28px rgba(122, 74, 42, 0.10);
    }}
    .logo {{
      width: 92px;
      height: 92px;
      border-radius: 22px;
      border: 2px solid #F2DFC5;
      box-shadow: 0 6px 14px rgba(122, 74, 42, 0.12);
      margin-bottom: 12px;
    }}
    h1 {{ margin: 0 0 6px; font-size: 22px; font-weight: 800; letter-spacing: -0.02em; }}
    .sub-title {{ font-size: 12px; color: #8C705F; font-weight: 700; margin-bottom: 12px; }}
    .pill {{
      display: inline-block;
      background: #FFF0ED;
      color: #C43E3A;
      border: 1px solid #F8C6BF;
      border-radius: 99px;
      padding: 4px 13px;
      font-size: 12px;
      font-weight: 800;
      margin-bottom: 14px;
    }}
    .setup-badge {{
      display: none;
      background: #E8F9F0;
      border: 1px solid #B5E8CE;
      color: #1F7A50;
      border-radius: 14px;
      padding: 10px 12px;
      font-size: 12px;
      font-weight: 700;
      line-height: 1.5;
      text-align: left;
      margin-bottom: 14px;
    }}
    .setup-badge.show {{ display: block; }}
    .setup-copy-btn {{
      margin-top: 6px;
      display: inline-block;
      background: #fff;
      border: 1px solid #96DBB8;
      color: #1F7A50;
      border-radius: 10px;
      padding: 4px 10px;
      font-size: 11px;
      font-weight: 800;
      cursor: pointer;
    }}
    a.btn {{
      display: block;
      background: #D9534F;
      color: #fff;
      text-decoration: none;
      font-weight: 800;
      padding: 13.5px 14px;
      border-radius: 16px;
      box-shadow: 0 4px 0 #B53B38;
      margin-bottom: 12px;
      font-size: 14.5px;
      transition: transform 0.1s ease;
    }}
    a.btn:active {{ transform: translateY(2px); }}
    a.btn-ios {{
      background: #2E9E6B;
      box-shadow: 0 4px 0 #1F7A50;
    }}
    .tip {{
      font-size: 12px;
      color: #7D6354;
      line-height: 1.65;
      background: #FFF7EC;
      border: 1px solid #F1DFC7;
      border-radius: 14px;
      padding: 11px 13px;
      text-align: left;
      margin: 4px 0 14px;
    }}
    .mirrors {{
      display: flex;
      justify-content: center;
      gap: 14px;
      flex-wrap: wrap;
      margin-top: 4px;
    }}
    a.sub {{ color: #8C705F; font-size: 12px; font-weight: 700; text-decoration: none; }}
    a.sub:hover {{ color: #C43E3A; }}
  </style>
</head>
<body>
  <div class="card">
    <img class="logo" src="./app/icon-192.png?v=2" alt="饼饼小厨房" />
    <h1>饼饼小厨房</h1>
    <div class="sub-title">50 道手绘私房菜 · 搞搞帮厨 &amp; 九月试吃</div>
    <div id="ver" class="pill">v{version} · 支持免重装热更新</div>

    <div id="setupBadge" class="setup-badge">
      <div id="setupBadgeText">✅ 已附带家庭专属配置（免填 Token），下载安装或直接打开即可共享点单！</div>
      <button id="copySetupBtn" type="button" class="setup-copy-btn">复制激活口令（备用）</button>
    </div>

    <div id="harmonyBanner" class="setup-badge" style="background:#EEF5FF;border-color:#BBD6FB;color:#275394;">
      📱 检测到纯血鸿蒙系统：无需下载 APK，点击下方绿色按钮并用 <strong>华为浏览器「添加至桌面」</strong> 即可全屏使用并自动免填 Token！
    </div>

    <div id="blocksContainer" style="display:flex;flex-direction:column;">
      <div id="apkBlock">
        <a id="apkBtn" class="btn" href="https://gh-proxy.org/https://raw.githubusercontent.com/KnoWsea/bingbing-kitchen/main/docs/releases/{apk_name}">
          Android / 鸿蒙 4 及以下 · 下载 APK
        </a>
        <div class="tip">
          <strong>安卓 / 鸿蒙 4 及以下：</strong><br />
          点击上方红色按钮直接下载安装（内置自动更新与免填配置）；安装完打开 App 即可自动激活！
        </div>
      </div>

      <div id="webBlock">
        <a id="iosBtn" class="btn btn-ios" href="./app/">
          鸿蒙 5/6 · iPhone / iPad · 网页桌面版
        </a>
        <div class="tip">
          <strong>华为鸿蒙 5 / 6（纯血鸿蒙）：</strong><br />
          用 <strong>华为浏览器</strong> 点上方绿色按钮打开 → 点底部菜单（∷）→「添加至桌面」，即可免装 APK 全屏使用并自动同步最新版。<br />
          <strong>苹果 iPhone / iPad：</strong><br />
          用 <strong>Safari</strong> 点上方绿色按钮打开 → 点底部「分享」→「添加到主屏幕」。
        </div>
      </div>
    </div>

    <div class="mirrors">
      <a id="mirrorPages" class="sub" href="./releases/{apk_name}">备用线路 1（Pages 直下）</a>
      <a id="mirrorRel" class="sub" href="https://github.com/KnoWsea/bingbing-kitchen/releases">备用线路 2（GitHub Releases）</a>
    </div>
  </div>
  <script>
    (function () {{
      var ua = navigator.userAgent || '';
      var isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      var isHarmonyNext = /OpenHarmony|ArkWeb|HarmonyOS/i.test(ua) && !/Android/i.test(ua);
      var blocksContainer = document.getElementById('blocksContainer');
      var webBlock = document.getElementById('webBlock');
      var apkBlock = document.getElementById('apkBlock');
      var harmonyBanner = document.getElementById('harmonyBanner');

      if (isHarmonyNext || isIOS) {{
        blocksContainer.insertBefore(webBlock, apkBlock);
      }}
      if (isHarmonyNext && harmonyBanner) {{
        harmonyBanner.classList.add('show');
      }}

      var hash = location.hash || '';
      var m = hash.match(/setup=([^&]+)/);
      var setupCode = m ? decodeURIComponent(m[1]) : '';
      var apkBtn = document.getElementById('apkBtn');
      var iosBtn = document.getElementById('iosBtn');
      var badge = document.getElementById('setupBadge');
      var badgeText = document.getElementById('setupBadgeText');
      var copyBtn = document.getElementById('copySetupBtn');

      function copyStr(text) {{
        if (!text) return;
        if (navigator.clipboard && navigator.clipboard.writeText) {{
          navigator.clipboard.writeText(text).catch(function () {{}});
        }}
        try {{
          var ta = document.createElement('textarea');
          ta.value = text;
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          document.body.removeChild(ta);
        }} catch (e) {{}}
      }}

      if (setupCode) {{
        badge.classList.add('show');
        iosBtn.href = './app/#setup=' + encodeURIComponent(setupCode);
        iosBtn.addEventListener('click', function () {{
          copyStr(setupCode);
        }});
        apkBtn.addEventListener('click', function () {{
          copyStr(setupCode);
          badgeText.textContent = '✅ 已自动复制家庭免配置口令到剪贴板！安装完打开 App 会自动激活，无需手填 Token。';
        }});
        copyBtn.addEventListener('click', function () {{
          copyStr(setupCode);
          copyBtn.textContent = '✓ 已复制激活口令';
        }});
      }}

      fetch('./version.json?t=' + Date.now()).then(function (r) {{ return r.json(); }}).then(function (d) {{
        if (d.appVersion) {{
          document.getElementById('ver').textContent = 'v' + d.appVersion + ' · 50 道私房菜 + 搞搞九月';
        }}
        if (d.androidDownloadUrl) {{
          apkBtn.href = d.androidDownloadUrl;
        }}
      }}).catch(function () {{}});
    }})();
  </script>
</body>
</html>
"""
    with open(os.path.join(DOCS_DIR, "index.html"), "w", encoding="utf-8") as f:
        f.write(landing_html)

    # 5. 写入 docs/version.json
    ver_code = _ver_code(version)
    raw_ota = f"https://raw.githubusercontent.com/KnoWsea/bingbing-kitchen/main/docs/ota/{ota_name}"
    raw_delta = f"https://raw.githubusercontent.com/KnoWsea/bingbing-kitchen/main/docs/ota/{delta_name}"
    raw_apk = f"https://raw.githubusercontent.com/KnoWsea/bingbing-kitchen/main/docs/releases/{apk_name}"
    rel_apk = f"https://github.com/KnoWsea/bingbing-kitchen/releases/download/v{apk_ver}/{apk_name}"
    manifest = {
        "appVersion": version,
        "versionCode": ver_code,
        "apkVersionCode": apk_code,
        "bundleVersion": version,
        "bundleUrl": f"ota/{ota_name}",
        "bundleUrls": [
            f"https://gh-proxy.com/{raw_ota}",
            f"https://edgeone.gh-proxy.com/{raw_ota}",
            f"https://gh-proxy.org/{raw_ota}",
            f"https://knowsea.github.io/bingbing-kitchen/ota/{ota_name}",
            f"https://hk.gh-proxy.com/{raw_ota}",
        ],
        "deltaBundleUrl": f"ota/{delta_name}",
        "deltaBundleUrls": [
            f"https://gh-proxy.com/{raw_delta}",
            f"https://edgeone.gh-proxy.com/{raw_delta}",
            f"https://gh-proxy.org/{raw_delta}",
            f"https://knowsea.github.io/bingbing-kitchen/ota/{delta_name}",
            f"https://hk.gh-proxy.com/{raw_delta}",
        ],
        "deltaBaseVersionCode": delta_base_code,
        "androidDownloadUrl": f"https://gh-proxy.com/{raw_apk}",
        "androidDownloadUrls": [
            f"https://gh-proxy.com/{raw_apk}",
            f"https://edgeone.gh-proxy.com/{raw_apk}",
            f"https://gh-proxy.org/{raw_apk}",
            f"https://knowsea.github.io/bingbing-kitchen/releases/{apk_name}",
            f"https://hk.gh-proxy.com/{raw_apk}",
            f"https://gh-proxy.com/{rel_apk}",
        ],
        "iosDownloadUrl": "https://knowsea.github.io/bingbing-kitchen/app/",
        "appUrl": "https://knowsea.github.io/bingbing-kitchen/app/",
        "releaseTitle": "极速更新引擎上线：3 节点并发竞速 + 增量差量包 + 慢速自动切换",
        "releaseNotes": [
            "升级手机端原生更新引擎：OTA 热更新支持 3 节点直连并发竞速、低速自动熔断切节点，并复用本地已有菜品图片",
            "剔除更新包内 1.1 MB 无用大图，后续加新菜热更新体积从 2.81 MB 骤降至约 150 KB，1～2 秒极速完成（本次需覆盖安装一次 v1.3.16 新包启用新引擎）",
        ],
        "updatedAt": datetime.datetime.now().astimezone().isoformat(timespec="seconds"),
        "dishCount": 50,
    }
    with open(os.path.join(DOCS_DIR, "version.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)

    print(f"[OK] 已更新双端安装页、PWA 与 version.json -> {DOCS_DIR} (v{version})")


if __name__ == "__main__":
    mode = sys.argv[1] if len(sys.argv) > 1 else "docs"
    if mode in ("covers", "all"):
        optimize_dish_covers()
    if mode in ("docs", "all"):
        ver = sys.argv[2] if len(sys.argv) > 2 else "1.2.0"
        apk_ver = sys.argv[3] if len(sys.argv) > 3 else None
        sync_docs(ver, apk_ver)
