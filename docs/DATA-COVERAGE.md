# 数据覆盖与门禁

2026-12-25 补数据前后实测对比（`world-build`，由 `python3 scripts/data_coverage.py` 与 `python3 scripts/verify-world.py` 实测）：

> 注：下表是 2026-12-25 补数据前后（`fa6a8d404de5` → `04c2f9bf198e`）的历史快照。2026-12-28 重建的当前世界包为 `world_version=5089923261b1`、`content_version=dbe8b932f644`，共 **11,355 栋建筑**（真实多边形 11,347 / OBB 8）、61 个 POI、89 个有建筑瓦片；高度来源 gba 8,111 / estimate 2,931 / height 112 / levels 190 / override 11，有数据依据 8,424 栋（74.19%）。与下表的历史值（11,378 / 8,443 / 2,935 / 1.52M 三角面 / 10.46 MB GLB）相比，建筑数因后续去重/过滤少 23 栋，GLB 因屋顶、商用立面等细节增长到 17,317,672 字节（2,075,257 三角面）。当前数字以 `world-build/manifest.json` 与 `docs/IMPLEMENTATION.md` 顶部快照为准。

| 指标 | 补数据前（`fa6a8d404de5`） | 补数据后（`04c2f9bf198e`） | 变化 |
|---|---:|---:|---:|
| 核心区（边界矩形）面积 | 63.36 km² | 63.36 km² | — |
| 真实建筑轮廓总数（OSM + GBA LoD1） | 8,446 栋 | **11,378 栋** | +34.7% |
| 真实多边形保留（非 OBB 回退） | 8,438（99.9%） | **11,370（99.9%）** | +2,932 |
| 建筑密度（按边界矩形折算） | 133.3 栋/km² | **179.6 栋/km²** | +34.7% |
| 建筑基底面积 / 覆盖率 | 6.62 km²（10.4%） | **9.08 km²（14.3%）** | +37.2% |
| 平均单栋基底 | 783.6 m² | **797.8 m²** | +1.8% |
| OSM 真实 `height`/`building:levels` | 302 栋（3.6%） | **302 栋（2.6% / 占 9,202 原始 OSM 3.3%）** | 无流失 |
| GlobalBuildingAtlas LoD1 高度（`gba`） | 0 | **8,130 栋（71.5%）** | 新增 |
| 人工覆盖高度（`override`） | 11 栋 | **11 栋（0.1%）** | 无流失 |
| 有数据依据高度合计 | 313（3.7%） | **8,443（74.2%）** | +70.5pp |
| 纯规则估算高度 | 8,133（96.3%） | **2,935（25.8%）** | −70.5pp |
| 有建筑瓦片 / 空瓦片 | 88 / 11 | **89 / 10** | +1 / −1 |
| ≤5 / ≤10 / ≤50 栋瓦片 | 18 / 21 / 42 | **13 / 15 / 26** | 大幅减少稀疏瓦片 |
| 每瓦片建筑中位数 / 最大值 | 61 / 365 | **113 / 392（`t_5_6`）** | 中位数 +85% |
| 坡屋顶占比（`gable` + `hip`） | 23.4% | **28.3%** | +4.9pp |
| 总三角面 / GLB 总体积（89 瓦片 Draco） | 1.24M / 8.22 MB | **1.52M / 10.46 MB** | 最大瓦片 40,082 / 150,000 |

## 补充数据源与许可说明

1. **OpenStreetMap**（`pipeline/data/osm_*.json`）：ODbL-1.0，© OpenStreetMap contributors。
   - 新增 `pipeline/data/osm_functional.json`（可通过 `python3 pipeline/fetch_osm.py --functional-only` 复现）：学校/医院/商场/车站/体育场馆/政务/文化/酒店/宗教古建等 462 个面域与 86 个设施点。
2. **GlobalBuildingAtlas LoD1**（`pipeline/data/gba_buildings.json`，由 `python3 pipeline/fetch_gba.py` 拉取分片 `e115_n30_e120_n25.parquet` row groups 80–83）：
   - `GBA.ODbLPolygon`（OSM 派生轮廓）：ODbL-1.0。
   - `GBA.Height` / `GBA.LoD1`（3 m 分辨率预测高度与 `ours2` 补齐轮廓）：**CC BY-NC 4.0**（非商业使用并署名：Technical University of Munich, zhu-xlab）。
   - 与 OSM 高度标签实测校验：`15–30 m` 档 `MAE=7.7 m`、`bias=-1.5 m`；对比 `levels × 3.2 m` `MAE=5.9 m`；高度优先级严格固定为 `override > osm height > osm levels > gba > estimate`。
   - **说明**：Overture Maps AWS/Azure 源在当前网络环境下实测仅 3.5–15 KB/s，因此改用 Cloudflare CDN 托管的 GlobalBuildingAtlas LoD1 完成合法补齐；数据独立存于 `gba_buildings.json`，不污染 `osm_buildings.json`。

## 功能数据覆盖（补数据前后）

| 功能类别 | 补数据前 | 补数据后 | 门禁下限（`verify-world.py`） |
|---|---:|---:|---:|
| `school`（含 `university`/`kindergarten`/`dormitory`） | 114 | **494** | 450 |
| `hospital` | 19 | **102** | 90 |
| `commercial_mall`（含 `commercial`/`retail`） | 567 | **1,050** | — |
| └ 其中 `mall_tagged`（`pal=mall`） | 29 | **303** | 250 |
| `station`（`train_station`/`transportation`） | 5 | **8** | 8 |
| `sports`（`grandstand`/`sports`） | 5 | **16** | 15 |
| `civic`（`civic`/`government`/`public`） | 43 | **170** | 150 |
| `hotel` | 55 | **94** | — |
| `office` | 64 | **64** | — |
| `industrial`（`industrial`/`warehouse`/`shed`） | 151 | **163** | — |
| `heritage`（`heritage`/`church`/`pavilion`） | 28 | **34** | — |
| **功能建筑合计** | 1,051（12.4%） | **2,195（19.3%）** | 2,000 |
| `landuse.json` 面域总数（类别数） | 2,504（10 类） | **2,814（15 类）** | 动态统计 |

## 门禁调整说明（2026-12-25）

- 全部建筑密度、面积、瓦片填充、功能分类门禁均已按新基线上调（`min_buildings` 8,000→11,000、`min_density` 130→170、`min_footprint_area_m2` 6M→8.5M、`min_footprint_coverage_ratio` 0.08→0.13、`min_tiles_with_buildings` 88→89、`max_empty_building_tiles` 11→10、`max_tiles_le_10_buildings` 21→16、`min_functional_buildings` 1,000→2,000 等）。
- `min_real_height_count=300` 保持不变（实测 302 零流失）；原总分母占比 `min_real_height_ratio=0.03` 会误伤“新增非 OSM 真实轮廓”行为，故替换为更严格的双门禁：`min_osm_height_ratio_of_osm=0.03`（相对 9,202 原始 OSM 实测 3.3%）与 `min_data_backed_height_ratio=0.70`（实测 74.2%，新增 `min_gba_height_count=7,500`）。

## 真实建筑与运行时 infill 分开统计

- `manifest.stats.buildings`、`manifest.data_coverage`、`scripts/data_coverage.py` 和 `verify-world.py` **只统计真实数据源建模建筑**。
- 运行时 `web/src/game/infill.ts:generateInfillBuildings` 生成的低细节填充建筑（默认上限 2,200 栋）**不计入上述任何指标**；`data_coverage.provenance.runtime_infill_included` 固定为 `false`。
- 前端通过 `Engine.infillBuildingCount` 与只读调试接口 `window.__nc.getInventoryStats()` 分开返回 `realBuildings` / `realFootprintPolygons` / `realHeightTags` 与 `runtimeInfillBuildings`（及 `runtimeInfillIncludedInReal: false`、`loadedTiles`）。

## 中景立面分型

集中于 `pipeline/world_model.py` 与纯标准库 `pipeline/glb_writer.py`：
- 学校（`campus` / `campus_brick`）：暖米白教学楼与红砖实验楼，低层配坡屋顶、高层配檐口。
- 医院（`hospital`）：冷白青灰公共医疗立面，檐口/女儿墙与屋顶机房。
- 商场/市集（`mall`）：暖石材/香槟商业裙房配色与檐口。
- 车站（`station`）：冷钢蓝大跨交通大厅立面与屋顶。
- 体育场馆（`sports`）：钢蓝灰大跨看台/场馆配色与双坡屋顶。
