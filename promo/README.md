# 网上南昌 · v2.0 宣传片

v2.0 的 1080p 宣传片，全部 3D 镜头与 UI 面板截图来自构建后的 `web/dist` 与本地 `world-build/`（`/api/v1/*` 由采集脚本 mock），配乐由 `scripts/make_music.py` 原创合成。

## 成片

- 视频：[`output/nanchang-v2-promo.mp4`](output/nanchang-v2-promo.mp4)（1920×1080，30 fps，H.264 + AAC，37.27 秒，18,229,625 字节，约 17.4 MB）
- 封面：[`output/nanchang-v2-poster.jpg`](output/nanchang-v2-poster.jpg)（218 KB）
- 分镜联系表：[`output/nanchang-v2-storyboard.jpg`](output/nanchang-v2-storyboard.jpg)（282 KB）
- 发布文案：[`output/nanchang-v2-publish-copy.md`](output/nanchang-v2-publish-copy.md)

## 目录

```text
promo/
├── README.md
├── assets/
│   ├── intro_v2.html         # v2.0 片头卡片
│   ├── feature_reel_v2.html  # v2.0 功能轮播模板（6 页）
│   └── outro_v2.html         # v2.0 片尾 CTA
├── scripts/
│   ├── capture_v2.py         # 用 web/dist + world-build 抓取 7 张 3D 静帧与 6 张面板截图
│   ├── build_v2_promo.py     # Ken Burns 动效、调色、字幕、转场、混音与导出
│   └── make_music.py         # 原创 D 宫五声音阶配乐合成（build_v2_promo.py 调用）
└── output/
    ├── nanchang-v2-promo.mp4
    ├── nanchang-v2-poster.jpg
    ├── nanchang-v2-storyboard.jpg
    └── nanchang-v2-publish-copy.md
```

## 重新生成

先确保 `web/dist` 与 `world-build/` 已构建完成，然后执行：

```bash
python3 promo/scripts/capture_v2.py      # 抓取 3D 静帧与 UI 面板（默认写入 /tmp/nc-promo-v2）
python3 promo/scripts/build_v2_promo.py  # 合成配乐、渲染片头/轮播/片尾并导出成片与封面
```

依赖：ffmpeg（libx264 / aac）、Python 3 + numpy + Pillow、Playwright Chromium。中间目录可通过 `PROMO_V2_WORK` 环境变量覆盖。
