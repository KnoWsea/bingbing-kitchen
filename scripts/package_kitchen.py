# -*- coding: utf-8 -*-
"""
饼饼小厨房资源优化与 GitHub Pages 打包脚本:
1. 把 49 张手绘菜品封面批量缩放压缩为 512x512 WebP (约 35~50KB/张，全套 49 道菜仅 ~2MB，手机秒开!)
2. 从 public/favicon.svg 生成 180/192/512 PWA & iOS 桌面图标
3. 同步 dist/ -> docs/app/，并写入 docs/index.html 自动跳转与 docs/version.json
"""
import datetime
import json
import os
import re
import shutil
import subprocess
import sys
import fitz

REPO_ROOT = r"C:\Users\admin\bingbing-kitchen"
ARTIFACT_DIR = r"C:\Users\admin\.gemini\antigravity-cli\brain\499d997c-eca1-4be2-a32a-30058d239051"
PUBLIC_DISHES = os.path.join(REPO_ROOT, "public", "dishes")
PUBLIC_DIR = os.path.join(REPO_ROOT, "public")
DIST_DIR = os.path.join(REPO_ROOT, "dist")
DOCS_DIR = os.path.join(REPO_ROOT, "docs")
DOCS_APP_DIR = os.path.join(DOCS_DIR, "app")


def optimize_dish_covers():
    os.makedirs(PUBLIC_DISHES, exist_ok=True)
    # 按 d01..d49 从 artifact 目录挑最新生成的原图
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
        # 使用 ffmpeg 缩放至 512x512 并编码高质量 WebP（清晰且体积极小）
        cmd = [
            "ffmpeg", "-y", "-loglevel", "error",
            "-i", src,
            "-vf", "scale=512:512:force_original_aspect_ratio=increase,crop=512:512",
            "-c:v", "libwebp", "-quality", "84",
            dst,
        ]
        subprocess.run(cmd, check=True)
        sz_kb = os.path.getsize(dst) / 1024.0
        total_kb += sz_kb
        converted += 1

    print(f"[OK] 已优化 {converted}/49 张菜品手绘封面 -> {PUBLIC_DISHES} (总计 {total_kb/1024:.2f} MB, 均值 {total_kb/max(1,converted):.1f} KB)")
    return converted, missing


def ensure_pwa_icons():
    svg_path = os.path.join(PUBLIC_DIR, "favicon.svg")
    with open(svg_path, "rb") as f:
        svg_bytes = f.read()
    for name, sz in (("apple-touch-icon.png", 180), ("icon-192.png", 192), ("icon-512.png", 512)):
        doc = fitz.open(stream=svg_bytes, filetype="svg")
        pix = doc[0].get_pixmap(matrix=fitz.Matrix(sz / 512.0, sz / 512.0), alpha=False)
        pix.save(os.path.join(PUBLIC_DIR, name))
        doc.close()
    print("[OK] 生成 PWA & iOS 桌面图标完成。")


def sync_docs(version: str = "1.0.0"):
    if not os.path.isdir(DIST_DIR):
        raise SystemExit("dist/ 不存在，请先运行 npm run build")
    os.makedirs(DOCS_DIR, exist_ok=True)
    if os.path.exists(DOCS_APP_DIR):
        shutil.rmtree(DOCS_APP_DIR)
    shutil.copytree(DIST_DIR, DOCS_APP_DIR)

    # 根路径自动跳转 ./app/，手机访问根域名或 /app/ 都能直接进厨房
    redirect_html = """<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="refresh" content="0; url=./app/" />
  <title>饼饼小厨房</title>
  <script>location.replace('./app/' + location.search + location.hash);</script>
</head>
<body>正在打开饼饼小厨房...</body>
</html>
"""
    with open(os.path.join(DOCS_DIR, "index.html"), "w", encoding="utf-8") as f:
        f.write(redirect_html)

    manifest = {
        "appVersion": version,
        "updatedAt": datetime.datetime.now().astimezone().isoformat(timespec="seconds"),
        "appUrl": "https://knowsea.github.io/bingbing-kitchen/app/",
        "dishCount": 49,
    }
    with open(os.path.join(DOCS_DIR, "version.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)

    print(f"[OK] 已同步 PWA 站点至 {DOCS_APP_DIR} (v{version})")


if __name__ == "__main__":
    mode = sys.argv[1] if len(sys.argv) > 1 else "all"
    if mode in ("covers", "all"):
        optimize_dish_covers()
    if mode in ("icons", "all"):
        ensure_pwa_icons()
    if mode in ("docs", "all"):
        sync_docs(sys.argv[2] if len(sys.argv) > 2 else "1.0.0")
