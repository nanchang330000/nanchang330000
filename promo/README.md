# 网上南昌 · 第一版本宣传片

第一版本 V1.0 的 1080p 宣传片，全部游戏镜头来自本地真实运行的游戏画面，配乐为原创合成，无外部素材与版权问题。

## 成片

- 视频：[`output/nanchang-v1-promo.mp4`](output/nanchang-v1-promo.mp4)（1920×1080，25fps，H.264 + AAC 立体声，42.64 秒，约 15 MB）
- 封面：[`output/nanchang-v1-poster.jpg`](output/nanchang-v1-poster.jpg)（1920×1080）
- 分镜联系表：[`output/nanchang-v1-storyboard.jpg`](output/nanchang-v1-storyboard.jpg)
- 发布文案：[`output/nanchang-v1-publish-copy.md`](output/nanchang-v1-publish-copy.md)（标题备选、简介、短文案、话题标签）

## 分镜与时间线

| 时间 | 镜头 | 内容 |
|---|---|---|
| 00:00–00:04 | 片头 | 纸墨品牌卡：网上南昌 / NANCHANG ONLINE，线稿天际线（南昌之星、滕王阁、绳金塔、八一大桥）与江浪入场 |
| 00:04–00:07 | 加载页 | 真实加载页 64% 进度环与四阶段状态：正在进入洪城 |
| 00:07–00:10 | 一江两岸 | 真实 3D 街区奔跑镜头 + 居民 HUD：8.8 × 7.2 公里、9,082 栋建筑、2,123 条道路 |
| 00:10–00:13 | 城市地标 | 南昌之星摩天轮缓慢摇镜 |
| 00:13–00:16 | 老城烟火 | 万寿宫街区牌坊横摇 |
| 00:16–00:19 | 红谷滩 | 绿地双子塔天际线横摇 |
| 00:19–00:21 | 十桥护照 | 八一大桥骑行，盖章 +50 洪城币与任务完成提示 |
| 00:21–00:24 | 赣江游船 | 滕王阁码头「滕王阁号」乘船界面与赣江航线动画 |
| 00:24–00:27 | 城市烟火 | 蛤蟆街夜市摆摊：客人点单、六种小吃上菜、热点倍率提示 |
| 00:27–00:30 | 城市烟花 | 秋水广场赣江上空周末烟花，暗调调色与推近 |
| 00:30–00:37 | 功能一览 | 实拍 UI 面板轮播：十桥护照与文旅套票、校园联赛、信箱、街坊社交、近郊与共创、手机 2D 导览 |
| 00:37–00:43 | 片尾 | 夜色洪城地图 + 主张 + CTA：nanchang330000.com · 第一版本现已开放 |

## 制作原则与取舍

- 全部画面使用真实运行的游戏与界面：19 个原始 WebM 片段由 Playwright 以 1920×1080 录制；新功能面板（套票、联赛、信箱、社交、共创、手机导览）截图为真实组件渲染（缺失的新接口用与集成测试一致的演示数据路由 mock）。
- 游戏画面上叠加统一的暖调电影调色、暗角与底部渐暗，使低多边形黄昏场景更统一，也让字幕清晰可读。
- 标题卡、功能轮播与片尾为 `promo/assets/*.html` 直接用品牌纸墨/夜色系统渲染并录屏，不依赖外部字体文件或图片素材。
- 配乐由 `promo/scripts/make_music.py` 用 numpy 合成：D 宫五声音阶的 Karplus-Strong 拨弦旋律、铺底和声垫、低音与轻量打击，叠加卷积混响与母带软限幅；无采样、无第三方音频。

## 目录

```
promo/
├── README.md
├── assets/
│   ├── intro.html            # 片头动画（纸墨 + 线稿天际线）
│   ├── feature_reel.html     # 功能一览轮播模板
│   └── outro.html            # 片尾 CTA
├── scripts/
│   ├── capture_media.py      # 录制真实游戏视频片段 + 截取 UI 面板与手机导览
│   ├── render_cards.py       # 渲染 HTML 动画卡片与字幕 PNG 叠加层
│   ├── make_music.py         # 原创五声音阶配乐合成
│   └── build_video.py        # 调色、裁剪、字幕、转场、混音与最终封装
└── output/
    ├── nanchang-v1-promo.mp4
    ├── nanchang-v1-poster.jpg
    ├── nanchang-v1-storyboard.jpg
    └── nanchang-v1-publish-copy.md
```

## 重新生成

先在仓库根目录准备：

```bash
# 1) 本地游戏栈（旧接口足够录制，新面板接口由采集脚本 mock）
#    localhost:8088 需要可用
# 2) 启动新版前端（使用当前源码里的加载页、社交、信箱、共创等新界面）
cd web && npx vite --host 127.0.0.1 &
```

然后执行：

```bash
python3 promo/scripts/capture_media.py      # 录制游戏片段 + 截取面板/手机导览（约 3 分钟）
python3 promo/scripts/render_cards.py       # 渲染片头/功能轮播/片尾与字幕叠加层
python3 promo/scripts/make_music.py         # 生成原创配乐 WAV
python3 promo/scripts/build_video.py --force  # 剪辑、调色、转场、混音并输出成片与封面
```

依赖：ffmpeg 8（libx264/aac）、Python 3 + numpy + Pillow、Playwright Chromium、Node/Vite（前端开发服务）。中间文件默认写入 `/tmp/nc-promo-build`，可用 `PROMO_BUILD` 覆盖。

> 为配合宣传片取景，`web/src/game/engine.ts` 增加了 `setView(yaw, pitch, dist)`，并在 `web/src/App.vue` 的自动化入口 `window.__nc` 暴露 `setView`；与既有 `teleportTo` / `previewFireworks` 一样只作为自动化与调试接缝，不影响正常游玩。

## 验证

- `ffprobe`：1920×1080、25fps、H.264 High / AAC 2ch 44.1kHz、42.64 秒、15.3 MB、faststart。
- 音量：`volumedetect` 平均 -17.7 dB，峰值 -1.1 dB，无削波。
- 逐帧抽检 15 个时间点（见 `nanchang-v1-storyboard.jpg`）：片头/加载页/8 个实机或功能镜头/功能轮播/片尾全部正常，无黑帧、无控件遮挡字幕。
- 恢复记录：曾修正 HUD 顶部水印与品牌锁定区重叠、底部交互提示与字幕重叠、夜市等待空档过长的问题后重新采集并合成。
