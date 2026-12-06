@echo off
chcp 65001 >nul
title 饼饼小厨房 - Hermes 微信订单提醒桥接
echo ======================================================
echo   饼饼小厨房 - Hermes 默认微信 Bot 实时订单转发已启动
echo   保持本窗口打开，有人点菜会第一时间发到你的微信！
echo ======================================================
python -X utf8 "%~dp0scripts\hermes_order_bridge.py" --interval 15
pause
