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

    # 2. 打包 OTA 热更新包
    ota_name = f"bundle-v{version}.zip"
    ota_path = os.path.join(DOCS_OTA_DIR, ota_name)
    with zipfile.ZipFile(ota_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for root, _, files in os.walk(DIST_DIR):
            for fn in files:
                full = os.path.join(root, fn)
                rel = os.path.relpath(full, DIST_DIR).replace("\\", "/")
                zf.write(full, rel)
    ota_mb = os.path.getsize(ota_path) / (1024.0 * 1024.0)
    print(f"[OK] 已生成 OTA 热更新包: {ota_path} ({ota_mb:.2f} MB)")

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

    # 4. 写入双端安装引导页 docs/index.html（保留 #setup= 邀请链接透传）
    landing_html = f"""<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>饼饼小厨房 · Android &amp; iOS 安装页</title>
  <link rel="icon" type="image/png" href="./app/icon-192.png" />
  <link rel="apple-touch-icon" sizes="180x180" href="./app/apple-touch-icon.png" />
  <script>
    if (location.hash && location.hash.indexOf('setup=') !== -1) {{
      location.replace('./app/' + location.search + location.hash);
    }}
  </script>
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
      margin-bottom: 18px;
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
    <img class="logo" src="./app/icon-192.png" alt="饼饼小厨房" />
    <h1>饼饼小厨房</h1>
    <div class="sub-title">49 道手绘私房菜 · 搞搞帮厨 &amp; 九月试吃</div>
    <div id="ver" class="pill">v{version} · 支持免重装热更新</div>

    <a id="apkBtn" class="btn" href="https://fastly.jsdelivr.net/gh/KnoWsea/bingbing-kitchen@main/docs/releases/{apk_name}">
      Android 下载安装 APK（国内高速）
    </a>
    <div class="tip">
      <strong>安卓安装提示：</strong><br />
      点击上方红色按钮直接下载安装（约 8 MB）；安装后可在 App「设置 → 检查更新」免重装秒级热更新菜谱与新功能。
    </div>

    <a class="btn btn-ios" href="./app/">
      iPhone / iPad / 网页直接打开
    </a>
    <div class="tip">
      <strong>苹果手机添加到桌面：</strong><br />
      用 <strong>Safari</strong> 点击上方绿色按钮打开 → 点底部「分享」→「添加到主屏幕」，即可全屏使用并显示搞搞与九月图标。
    </div>

    <div class="mirrors">
      <a id="mirrorPages" class="sub" href="./releases/{apk_name}">备用线路 1（Pages 直下）</a>
      <a id="mirrorRel" class="sub" href="https://github.com/KnoWsea/bingbing-kitchen/releases">备用线路 2（GitHub Releases）</a>
    </div>
  </div>
  <script>
    fetch('./version.json?t=' + Date.now()).then(r => r.json()).then(d => {{
      if (d.appVersion) {{
        document.getElementById('ver').textContent = 'v' + d.appVersion + ' · 49 道私房菜 + 搞搞九月';
      }}
      if (d.androidDownloadUrl) {{
        document.getElementById('apkBtn').href = d.androidDownloadUrl;
      }}
    }}).catch(() => {{}});
  </script>
</body>
</html>
"""
    with open(os.path.join(DOCS_DIR, "index.html"), "w", encoding="utf-8") as f:
        f.write(landing_html)

    # 5. 写入 docs/version.json
    ver_parts = [int(p) for p in re.findall(r"\d+", version)[:3]]
    while len(ver_parts) < 3:
        ver_parts.append(0)
    ver_code = ver_parts[0] * 100 + ver_parts[1] * 10 + ver_parts[2]
    manifest = {
        "appVersion": version,
        "versionCode": ver_code,
        "bundleVersion": version,
        "bundleUrl": f"ota/{ota_name}",
        "bundleUrls": [
            f"https://fastly.jsdelivr.net/gh/KnoWsea/bingbing-kitchen@main/docs/ota/{ota_name}",
            f"https://gcore.jsdelivr.net/gh/KnoWsea/bingbing-kitchen@main/docs/ota/{ota_name}",
            f"https://knowsea.github.io/bingbing-kitchen/ota/{ota_name}",
        ],
        "androidDownloadUrl": f"https://fastly.jsdelivr.net/gh/KnoWsea/bingbing-kitchen@main/docs/releases/{apk_name}",
        "androidDownloadUrls": [
            f"https://fastly.jsdelivr.net/gh/KnoWsea/bingbing-kitchen@main/docs/releases/{apk_name}",
            f"https://gcore.jsdelivr.net/gh/KnoWsea/bingbing-kitchen@main/docs/releases/{apk_name}",
            f"https://knowsea.github.io/bingbing-kitchen/releases/{apk_name}",
            f"https://gh-proxy.com/https://github.com/KnoWsea/bingbing-kitchen/releases/download/v{apk_ver}/{apk_name}",
        ],
        "iosDownloadUrl": "https://knowsea.github.io/bingbing-kitchen/app/",
        "appUrl": "https://knowsea.github.io/bingbing-kitchen/app/",
        "releaseTitle": "日历选时间 · 取消订单微信通知 · 弹窗秒更",
        "releaseNotes": [
            "下单支持日历选日期与餐次，订单页精简为纯点单记录并新增「取消订单」双通道微信通知",
            "设置页大幅精简并支持更清晰的 Token 校验提示，新增打开自动检测与顶部弹窗一键热更新",
        ],
        "updatedAt": datetime.datetime.now().astimezone().isoformat(timespec="seconds"),
        "dishCount": 49,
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
