# 饼饼小厨房 (Bingbing Kitchen) 设计系统

> 生成时间: 2026-12-06
> 美学方向: 暖光日系绘本家庭厨房（Warm Sunlit Bistro & Illustrated Home Kitchen）

## 设计方向

- **风格**：灵感直接源自暖阳木桌、红白格子桌布、奶油色萌系瓷碗与热气袅袅的绘本美食插画。
- **调性**：温暖治愈、食欲满满、像翻开一本私房手绘家庭食谱，而非冰冷的商业外卖 SaaS。
- **差异化**：
  - 顶部带极淡的红白暖阳格子餐布装饰边（Gingham Accent Strip）；
  - 每道菜都有统一绘本画风的手绘独立封面图，配合分类双栏丝滑点菜；
  - 专属「今天吃啥」摇一摇/一键智能配菜（自动按 1大荤+1小荤+1素+1汤 黄金比例配好！）；
  - 大厨接单看板与双向订单状态流转（`已下单 → 大厨接单 → 备菜中 → 开饭啦`）。

## 配色方案

| 用途 | 颜色 | CSS 变量 |
|------|------|----------|
| 主色（番茄暖红） | `#D9534F` / `#C43E3A` | `--primary` / `--primary-dark` |
| 主色浅底 | `#FFF1EE` | `--primary-soft` |
| 强调色（焦糖蜂蜜橙） | `#E8922D` | `--accent` |
| 强调浅底 | `#FFF6E5` | `--accent-soft` |
| 页面底色（奶油黄油纸） | `#FFF9F1` | `--bg-cream` |
| 卡片底色 | `#FFFFFF` | `--bg-card` |
| 浅木色描边 | `#EFE0CF` | `--border-soft` |
| 主文字（深焙胡桃棕） | `#3D261C` | `--ink-main` |
| 次文字（暖拿铁棕） | `#7D6354` | `--ink-muted` |
| 成功/开饭绿 | `#2E9E6B` | `--success` |

## 字体与图标

- **字体**：圆润高可读中文栈 `"Nunito", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif`，数字统一 `tabular-nums`。
- **图标**：统一使用 `lucide-react` 线稿图标（绝不用杂乱 emoji 当 UI 图标）。

## 间距、圆角与动效

- 卡片圆角 `20px`，按钮圆角 `14px~16px`，图片封面圆角 `16px`。
- 贴纸微压感按钮动效 `140ms ease-out`，遵循 `prefers-reduced-motion`。
- 移动端触摸目标 ≥ `44x44px`，无横向溢出。
