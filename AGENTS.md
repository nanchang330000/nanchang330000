# AGENTS.md — 网上南昌

- **门禁政策**：调整 `scripts/verify-world.py` 的 `GATES` 阈值必须在提交说明中给出实测数据与理由；禁止用降低门禁来让回归通过。
- **结构约定**：建筑分类、层高、风格与屋型映射集中在 `pipeline/world_model.py`，不要散落 `if/else`；`pipeline/glb_writer.py` 保持仅依赖标准库（+ 离线 `@gltf-transform/cli` Draco）。
- **地标与视觉回归**：新增或改动 Blender GLB 时保留 `web/src/game/landmarks.ts` 程序化回退；改模型后同步 `content/landmark_colliders.json`，并用 `render_world.py` 逐张核对轮廓、屋型、立面与真实建筑辨识度（改前基线可留 `/tmp/nc-before/`）：
  - `python3 scripts/render_world.py --out /tmp/world-shots all`
  - `python3 scripts/render_world.py --out /tmp/world-shots landmark:<id>`
  - `python3 scripts/render_world.py --out /tmp/world-shots --zoom 0.45 --el 28 --az 28 tile:t_5_4`
- **数据与版权**：`pipeline/data/` 为 OpenStreetMap 数据（© OpenStreetMap contributors, ODbL）；重抓走 `python3 pipeline/fetch_osm.py`（常用命令见 `Makefile`）。
