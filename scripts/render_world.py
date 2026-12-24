#!/usr/bin/env python3
"""Render world tiles and landmark models to PNG for visual review.

Serves the repo over a temporary local HTTP server, draws tiles (GLB + Draco)
or landmark groups (bundled from web/src/game/landmarks.ts with esbuild) in a
headless Chromium WebGL2 context using three.js, and writes screenshots.

Usage:
  python3 scripts/render_world.py --out /tmp/world-shots tile:t_5_4 tile:t_7_4
  python3 scripts/render_world.py --out /tmp/world-shots landmark:lm_tengwangge
  python3 scripts/render_world.py --out /tmp/world-shots bridge:br_bayidaqiao greenery:lawns viaduct:demo
  python3 scripts/render_world.py --out /tmp/world-shots --focus 0,6 --radius 26 --el 24 --az 28 street:close
  python3 scripts/render_world.py --out /tmp/world-shots vehicle:vh_hongcheng_car interior:apt_1802 interior:apt_2802
  python3 scripts/render_world.py --out /tmp/world-shots site:apt_1802 --view street
  python3 scripts/render_world.py --out /tmp/world-shots all
Requires: python playwright + chromium, or Node 22+ with system Chrome/Chromium
(the CDP helper waits for the first rendered frame and rejects blank captures).
"""
from __future__ import annotations

import argparse
import functools
import http.server
import json
import os
import shutil
import socketserver
import subprocess
import sys
import tempfile
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web"
ESBUILD = WEB / "node_modules" / ".bin" / "esbuild"

LANDMARKS = [
    "lm_tengwangge", "lm_qiushui_square", "lm_bayi_square", "lm_bayi_memorial",
    "lm_nc_star", "lm_wanshougong", "lm_shengjinta", "lm_greenland_303",
    "lm_jx_museum", "lm_jx_art_museum", "lm_youmin_temple", "lm_zhongshan_arcade",
]
BRIDGES = ["br_bayidaqiao", "br_chaoyangdaqiao", "br_nanchangdaqiao", "br_honggu_tunnel"]
DEFAULT_TILES = ["t_5_4", "t_7_4", "t_2_2"]

VIEWER = r"""<!doctype html><meta charset="utf-8"><style>
html,body{margin:0;background:#e8dcc8;overflow:hidden}canvas{display:block}
</style><canvas id="c"></canvas>
<script type="importmap">{"imports":{
  "three":"/web/node_modules/three/build/three.module.js",
  "three/addons/":"/web/node_modules/three/examples/jsm/"
}}</script>
<script type="module">
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

const q = new URLSearchParams(location.search);
const mode = q.get('mode') || 'tile';
const id = q.get('id');
const W = 1280, H = 800;
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H, false);
renderer.setPixelRatio(1);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.04;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xcfe0ee);
scene.fog = new THREE.Fog(0xefdcc4, 1200, 4600);
const camera = new THREE.PerspectiveCamera(50, W / H, 1, 12000);
scene.add(new THREE.HemisphereLight(0xe4f1ff, 0xb9a78f, 1.25));
const sun = new THREE.DirectionalLight(0xffe2b8, 2.0);
sun.position.set(6400, 2800, 500);
scene.add(sun);
const fill = new THREE.DirectionalLight(0xbfd8f5, 0.45);
fill.position.set(-1800, 1400, 4200);
scene.add(fill);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(20000, 20000), new THREE.MeshLambertMaterial({ color: 0xd9d0be }));
ground.rotation.x = -Math.PI / 2;
ground.position.y = -0.05;
scene.add(ground);

window.__renderError = '';
window.__renderDone = false;
window.__stats = {};
try {
  const target = new THREE.Group();
  scene.add(target);
  const box = new THREE.Box3();
  if (mode === 'tile') {
    const loader = new GLTFLoader();
    const draco = new DRACOLoader();
    draco.setDecoderPath('/web/public/draco/');
    loader.setDRACOLoader(draco);
    const gltf = await loader.loadAsync(`/world-build/tiles/${id}.glb`);
    target.add(gltf.scene);
    box.setFromObject(gltf.scene);
    let tris = 0, meshes = 0;
    gltf.scene.traverse((o) => {
      if (o.isMesh) {
        meshes++;
        const g = o.geometry;
        tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
      }
    });
    window.__stats = { meshes, tris, box: box.getSize(new THREE.Vector3()).toArray() };
  } else if (mode === 'interior') {
    const mod = await import('/__bundle/landmarks.mjs');
    const suite = id === 'apt_2802';
    const floor = parseInt(q.get('floor') || (suite ? '28' : '18'), 10);
    const built = mod.buildApartmentInterior(floor, suite ? 'suite' : 'classic');
    target.add(built.group);
    box.setFromObject(built.group);
    window.__stats = { box: box.getSize(new THREE.Vector3()).toArray(), variant: suite ? 'suite' : 'classic' };
  } else if (mode === 'vehicle') {
    const mod = await import('/__bundle/landmarks.mjs');
    const kind = q.get('kind') || (id.includes('_car') ? 'car' : id.includes('ganjiang_bike') ? 'bike' : 'ebike');
    const g = mod.buildVehicleModel(kind, id);
    target.add(g);
    g.updateMatrixWorld(true);
    box.setFromObject(g);
    window.__stats = { box: box.getSize(new THREE.Vector3()).toArray() };
  } else if (mode === 'site') {
    const mod = await import('/__bundle/landmarks.mjs');
    const built = mod.buildApartmentSite({ x: 0, z: 0, yaw: 0 });
    target.add(built);
    box.setFromObject(built);
    window.__stats = { box: box.getSize(new THREE.Vector3()).toArray() };
  } else if (mode === 'bridge') {
    const mod = await import('/__bundle/landmarks.mjs');
    const specs = {
      br_bayidaqiao: { span: 720, width: 64 },
      br_chaoyangdaqiao: { span: 640, width: 56 },
      br_nanchangdaqiao: { span: 760, width: 68 },
      br_honggu_tunnel: { span: 620, width: 40 },
    };
    const spec = specs[id] || specs.br_bayidaqiao;
    const g = mod.buildBridge({
      id, name: id, kind: id === 'br_honggu_tunnel' ? 'tunnel' : 'bridge',
      x1: -spec.span / 2, z1: 0, x2: spec.span / 2, z2: 0, half_width: spec.width / 2,
    });
    target.add(g);
    g.updateMatrixWorld(true);
    box.setFromObject(g);
    let tris = 0;
    g.traverse((o) => {
      if (o.isMesh) tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
    });
    window.__stats = {
      meta: g.userData.bridgeMeta, meshes: g.children.length, tris,
      box: box.getSize(new THREE.Vector3()).toArray(),
    };
  } else if (mode === 'crossing') {
    const mod = await import('/__bundle/landmarks.mjs');
    const manifest = await (await fetch('/world-build/manifest.json')).json();
    const bridge = manifest.bridges.find((b) => b.id === id);
    if (!bridge) throw new Error('unknown crossing ' + id);
    const cg = manifest.crossing_geometry;
    const g = mod.buildBridge(bridge, cg, manifest);
    target.add(g);
    const ribbons = mod.buildRoadRibbons(manifest);
    for (const geo of Object.values(ribbons)) {
      const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: 0x55585c, side: THREE.DoubleSide }));
      target.add(mesh);
    }
    const surfaces = mod.buildRoadSurfaces(manifest);
    target.add(surfaces.sidewalk, surfaces.curbs, surfaces.markings);
    const viaducts = mod.buildViaducts(manifest);
    if (viaducts) {
      target.add(new THREE.Mesh(viaducts.deck, new THREE.MeshLambertMaterial({ color: 0x62666a, side: THREE.DoubleSide })));
      target.add(new THREE.Mesh(viaducts.structure, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
      if (viaducts.markings) target.add(new THREE.Mesh(viaducts.markings, new THREE.MeshLambertMaterial({ vertexColors: true })));
    }
    const waterMat = new THREE.MeshLambertMaterial({ color: 0x4b8ab8, side: THREE.DoubleSide, transparent: true, opacity: 0.82 });
    for (const poly of manifest.water.river.polygons) {
      const shape = new THREE.Shape();
      poly.forEach(([x, z], i) => { if (i === 0) shape.moveTo(x, -z); else shape.lineTo(x, -z); });
      const geo = new THREE.ShapeGeometry(shape);
      geo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geo, waterMat);
      mesh.position.y = 0.008;
      target.add(mesh);
    }
    const dx = bridge.x2 - bridge.x1;
    const dz = bridge.z2 - bridge.z1;
    box.setFromObject(g);
    window.__stats = {
      bridge: id, span: Math.round(Math.hypot(dx, dz)),
      west: [bridge.x1, bridge.z1], east: [bridge.x2, bridge.z2],
    };
  } else if (mode === 'greenery') {
    const mod = await import('/__bundle/landmarks.mjs');
    const showcase = mod.buildLawnShowcase();
    target.add(showcase);
    const treeMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const treeGeos = mod.makeTreeGeometries();
    const treeSpots = [[-9.5, 1.2, 1.02, 0.4], [9.6, 1.0, 1.04, 2.2], [1.5, -6.2, 0.94, 4.1]];
    treeSpots.forEach(([x, z, s, r], i) => {
      const mesh = new THREE.Mesh(treeGeos[i % treeGeos.length], treeMat);
      mesh.position.set(x, 0.02, z);
      mesh.scale.set(s, s, s);
      mesh.rotation.y = r;
      target.add(mesh);
    });
    box.setFromObject(target);
    window.__stats = {
      lawns: 1, treeVariants: treeGeos.length,
      box: box.getSize(new THREE.Vector3()).toArray(),
    };
  } else if (mode === 'viaduct') {
    const mod = await import('/__bundle/landmarks.mjs');
    // synthetic raised roads preview: a layer-1 curve, a layer-2 crossing and a surface arterial
    const demo = {
      schema_version: 1, world_version: 't', content_version: 't', generated_at: '', source: 'preview',
      tile_size_m: 800, grid: { cols: 1, rows: 1 }, world_span_m: 600,
      world_span_x_m: 600, world_span_z_m: 600, budgets: {}, stats: {}, tiles: [],
      roads: [
        { class: 'bridge', layer: 1, width: 16, points: [[20, 300], [200, 290], [380, 260], [580, 240]] },
        { class: 'bridge', layer: 2, width: 12, points: [[300, 40], [300, 560]] },
        { class: 'bridge', width: 9, points: [[40, 420], [140, 420]] },
        { class: 'arterial', width: 18, points: [[0, 120], [600, 120]] },
        { class: 'local', width: 8, points: [[300, 0], [300, 600]] },
      ],
      water: { river: { name: 'x', polygons: [] }, lakes: [] }, bridges: [], landmarks: [], spawn: {}, allowed_ids: [], attribution: {},
    };
    const asphalt = mod.createAsphaltTexture();
    const matColors = { arterial: 0x918a7e, local: 0x918a7e, bridge: 0x918a7e, tunnel: 0x5b554e };
    for (const [cls, geo] of Object.entries(mod.buildRoadRibbons(demo))) {
      target.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: matColors[cls], map: asphalt })));
    }
    const surfaces = mod.buildRoadSurfaces(demo);
    target.add(surfaces.sidewalk, surfaces.curbs, surfaces.markings);
    const v = mod.buildViaducts(demo);
    if (v) {
      target.add(new THREE.Mesh(v.deck, new THREE.MeshLambertMaterial({ color: 0x918a7e, map: asphalt })));
      target.add(new THREE.Mesh(v.structure, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
      if (v.markings) {
        target.add(new THREE.Mesh(v.markings, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9 })));
      }
      window.__stats.viaduct = { roads: v.roads, colliders: v.colliders.length, lengthM: Math.round(v.lengthM) };
    }
    box.setFromObject(target);
    window.__stats.box = box.getSize(new THREE.Vector3()).toArray();
  } else if (mode === 'street') {
    const mod = await import('/__bundle/landmarks.mjs');
    // a small synthetic intersection to preview the engine's road, kerb and furniture layers
    const demo = {
      schema_version: 1, world_version: 't', content_version: 't', generated_at: '', source: 'preview',
      tile_size_m: 800, grid: { cols: 1, rows: 1 }, world_span_m: 1000,
      world_span_x_m: 1000, world_span_z_m: 1000, budgets: {}, stats: {}, tiles: [],
      roads: [
        { class: 'arterial', width: 18, points: [[-70, 0], [0, 0], [70, 0]] },
        { class: 'arterial', width: 14, points: [[0, -70], [0, 0]] },
        { class: 'arterial', width: 10, points: [[0, 0], [0, 70]] },
        { class: 'local', width: 8, points: [[-70, 32], [70, 32]] },
      ],
      water: { river: { name: 'x', polygons: [] }, lakes: [] }, bridges: [], landmarks: [], spawn: {}, allowed_ids: [], attribution: {},
    };
    const asphalt = mod.createAsphaltTexture();
    const matColors = { arterial: 0x918a7e, local: 0x918a7e, bridge: 0x918a7e, tunnel: 0x5b554e };
    for (const [cls, geo] of Object.entries(mod.buildRoadRibbons(demo))) {
      const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: matColors[cls], map: asphalt }));
      target.add(mesh);
    }
    const surfaces = mod.buildRoadSurfaces(demo);
    target.add(surfaces.sidewalk, surfaces.curbs, surfaces.markings);
    const streetMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const treeMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const lampGeo = mod.makeLampPoleGeometry();
    const lamps = [[-28, 11, Math.PI / 2], [4, 11, Math.PI / 2], [34, 11, Math.PI / 2], [-12, -11, -Math.PI / 2], [20, -11, -Math.PI / 2]];
    lamps.forEach(([x, z, yaw]) => {
      const mesh = new THREE.Mesh(lampGeo, streetMat);
      mesh.position.set(x, 0.024, z);
      mesh.rotation.y = yaw;
      target.add(mesh);
    });
    const propGeos = mod.makeStreetPropGeometries();
    const props = [
      ['bench', -20, 10.4, Math.PI], ['planter', -7, 10.4, 0], ['bin', 0, 10.4, Math.PI],
      ['bench', 12, 10.4, Math.PI], ['planter', 26, 10.4, 0], ['bin', -34, 10.4, Math.PI],
      ['bench', 8, -10.4, 0], ['planter', -8, -10.4, 0],
    ];
    props.forEach(([kind, x, z, yaw]) => {
      const mesh = new THREE.Mesh(propGeos[kind], streetMat);
      mesh.position.set(x, 0.024, z);
      mesh.rotation.y = yaw;
      target.add(mesh);
    });
    const pitGeo = mod.makeTreePitGeometry();
    const treeGeos = mod.makeTreeGeometries();
    const treeSpots = [[-42, 11.4, 1.0, 0.4, 0], [-14, 11.4, 0.95, 2.1, 1], [18, 11.4, 1.04, 4.0, 2], [-24, -11.4, 1.0, 1.2, 0], [28, -11.4, 0.92, 3.2, 1]];
    treeSpots.forEach(([x, z, s, r, v]) => {
      const tree = new THREE.Mesh(treeGeos[v % treeGeos.length], treeMat);
      tree.position.set(x, 0.024, z);
      tree.scale.set(s, s, s);
      tree.rotation.y = r;
      const pit = new THREE.Mesh(pitGeo, streetMat);
      pit.position.set(x, 0.024, z);
      pit.scale.set(s, s, s);
      target.add(tree, pit);
    });
    box.setFromObject(target);
    window.__stats = {
      roadClasses: Object.keys(mod.buildRoadRibbons(demo)).length,
      sidewalkVerts: surfaces.sidewalk.geometry.attributes.position.count,
      markingVerts: surfaces.markings.geometry.attributes.position.count,
      box: box.getSize(new THREE.Vector3()).toArray(),
    };
  } else {
    const mod = await import('/__bundle/landmarks.mjs');
    let g = null;
    let source = 'procedural';
    const file = mod.LANDMARK_MODEL_FILES && mod.LANDMARK_MODEL_FILES[id];
    if (file) {
      try {
        const res = await fetch(`/web/public/${file}`);
        if (res.ok) {
          const loader = new GLTFLoader();
          const draco = new DRACOLoader();
          draco.setDecoderPath('/web/public/draco/');
          loader.setDRACOLoader(draco);
          const buffer = await res.arrayBuffer();
          const gltf = await loader.parseAsync(buffer, '');
          g = mod.adaptLandmarkModel(gltf.scene);
          if (mod.batchStaticLandmarkMeshes) g = mod.batchStaticLandmarkMeshes(g);
          const hooks = mod.bindLandmarkModelHook ? mod.bindLandmarkModelHook(id, g) : {};
          if (hooks.fountainJets) hooks.fountainJets.visible = q.get('jets') === '1';
          source = 'glb';
        }
      } catch (e) {
        g = null;
      }
    }
    if (!g) {
      g = mod.buildLandmark(id);
      if (!g) throw new Error('no landmark builder ' + id);
    }
    target.add(g);
    g.updateMatrixWorld(true);
    g.traverse((o) => {
      if (!o.isMesh) return;
      for (let p = o; p; p = p.parent) { if (!p.visible) return; }
      o.geometry.computeBoundingBox();
      box.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld));
    });
    let statsTris = 0, statsMeshes = 0;
    g.traverse((o) => {
      if (!o.isMesh) return;
      statsMeshes++;
      statsTris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
    });
    window.__stats = {
      source, meshes: statsMeshes, tris: statsTris,
      box: box.getSize(new THREE.Vector3()).toArray(), min: box.min.toArray(), max: box.max.toArray(),
    };
  }
  if (mode === 'interior') {
    const im = await import('/__bundle/landmarks.mjs');
    scene.background = new THREE.Color(0x141a20);
    scene.fog = null;
    camera.fov = 58;
    camera.near = 0.05;
    camera.far = 80;
    camera.rotation.order = 'YXZ';
    camera.position.set(0.25, 1.52, 2.55);
    camera.rotation.y = 0.05;
    camera.rotation.x = -0.05;
    camera.updateProjectionMatrix();
    scene.add(camera);
    im.buildFirstPersonArms(camera);
  } else if (mode === 'site') {
    camera.fov = 46;
    camera.near = 0.2;
    camera.far = 400;
    if (q.get('view') === 'street') {
      camera.position.set(3.2, 2.0, -7.5);
      camera.lookAt(-3.5, 12, 12);
    } else {
      camera.position.set(26, 24, -26);
      camera.lookAt(-4, 11, 8);
    }
    camera.updateProjectionMatrix();
  } else {
    const center = box.getCenter(new THREE.Vector3());
    const span = box.getSize(new THREE.Vector3());
    if (q.get('fx')) {
      center.set(parseFloat(q.get('fx')), 0, parseFloat(q.get('fz')));
    }
    let radius = Math.max(span.x, span.y, span.z) * 0.62;
    if (q.get('radius')) radius = parseFloat(q.get('radius'));
    const fov = THREE.MathUtils.degToRad(camera.fov);
    const dist = (radius / Math.sin(fov / 2)) * (parseFloat(q.get('zoom')) || 1.0);
    const az = THREE.MathUtils.degToRad(parseFloat(q.get('az') || '35'));
    const el = THREE.MathUtils.degToRad(parseFloat(q.get('el') || '26'));
    camera.position.set(
      center.x + Math.sin(az) * Math.cos(el) * dist,
      Math.max(4, center.y + Math.sin(el) * dist),
      center.z + Math.cos(az) * Math.cos(el) * dist,
    );
    camera.lookAt(center);
    camera.near = Math.max(1, dist / 500);
    camera.far = dist * 12 + 4000;
    camera.updateProjectionMatrix();
  }
} catch (e) {
  window.__renderError = String(e && e.stack || e);
}
renderer.render(scene, camera);
window.__renderDone = true;
</script>"""


class _Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):  # quiet
        pass


def serve(root: Path, bundle: Path) -> tuple[socketserver.TCPServer, int]:
    class Handler(_Handler):
        def do_GET(self):
            if self.path.split("?")[0] == "/__viewer.html":
                body = VIEWER.encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            if self.path.split("?")[0] == "/__bundle/landmarks.mjs":
                body = bundle.read_bytes()
                self.send_response(200)
                self.send_header("Content-Type", "text/javascript; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            return super().do_GET()

        def translate_path(self, path):
            clean = path.split("?")[0].lstrip("/")
            return str(root / clean)

    socketserver.TCPServer.allow_reuse_address = True
    srv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, srv.server_address[1]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="/tmp/world-shots")
    ap.add_argument("--zoom", default="1.0")
    ap.add_argument("--az", default="35")
    ap.add_argument("--el", default="26")
    ap.add_argument("--focus", default="")
    ap.add_argument("--radius", default="")
    ap.add_argument("--view", default="")
    ap.add_argument("--jets", action="store_true", help="show animated fountainJets in landmark GLB previews")
    ap.add_argument("shots", nargs="*", default=["all"])
    args = ap.parse_args()

    shots = []
    for s in args.shots:
        if s == "all":
            shots += [f"tile:{t}" for t in DEFAULT_TILES]
            shots += [f"landmark:{l}" for l in LANDMARKS]
            shots += [f"bridge:{b}" for b in BRIDGES]
            shots += ["greenery:lawns"]
        else:
            shots.append(s)

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    tmp = Path(tempfile.mkdtemp(prefix="nc_render_"))
    bundle = tmp / "landmarks.mjs"
    if any(s.split(":", 1)[0] in ("landmark", "vehicle", "interior", "site", "bridge", "crossing", "greenery", "street", "viaduct") for s in shots):
        entry = tmp / "entry.ts"
        entry.write_text(
            f'export {{ buildRoadRibbons, buildRoadSurfaces, createAsphaltTexture, makeLampPoleGeometry, makeStreetPropGeometries, makeTreePitGeometry }} from {json.dumps(str(WEB / "src/game/streetscape.ts"))};\n'
            f'export {{ buildLandmark }} from {json.dumps(str(WEB / "src/game/landmarks.ts"))};\n'
            f'export {{ LANDMARK_MODEL_FILES, adaptLandmarkModel, batchStaticLandmarkMeshes, bindLandmarkModelHook }} from {json.dumps(str(WEB / "src/game/landmarkModels.ts"))};\n'
            f'export {{ buildBridge }} from {json.dumps(str(WEB / "src/game/bridges.ts"))};\n'
            f'export {{ buildGreenery, buildLawnShowcase }} from {json.dumps(str(WEB / "src/game/greenery.ts"))};\n'
            f'export {{ makeTreeGeometries }} from {json.dumps(str(WEB / "src/game/scenery.ts"))};\n'
            f'export {{ buildVehicleModel }} from {json.dumps(str(WEB / "src/game/vehicleModels.ts"))};\n'
            f'export {{ buildApartmentInterior, buildFirstPersonArms }} from {json.dumps(str(WEB / "src/game/interiorScene.ts"))};\n'
            f'export {{ buildApartmentSite }} from {json.dumps(str(WEB / "src/game/residential.ts"))};\n'
            f'export {{ buildViaducts }} from {json.dumps(str(WEB / "src/game/viaducts.ts"))};\n'
        )
        subprocess.run(
            [str(ESBUILD), str(entry), "--bundle", "--format=esm",
             f"--outfile={bundle}"],
            check=True, cwd=str(WEB),
        )
    if not bundle.exists():
        bundle.write_text("export function buildLandmark(){return null}")

    srv, port = serve(ROOT, bundle)
    base = f"http://127.0.0.1:{port}"
    queries = []
    for shot in shots:
        mode, _, ident = shot.partition(":")
        params = f"mode={mode}&id={ident}&zoom={args.zoom}&az={args.az}&el={args.el}"
        if args.view:
            params += f"&view={args.view}"
        if args.jets:
            params += "&jets=1"
        if args.focus:
            fx, fz = args.focus.split(",")
            params += f"&fx={fx}&fz={fz}&radius={args.radius or '60'}"
        elif mode == "bridge":
            # bridges span 600-900 m; frame the deck and pylons instead of fitting the empty box corners
            params += f"&fx=0&fz=0&radius={300 if ident == 'br_honggu_tunnel' else 360}"
        elif mode == "crossing" and not args.focus:
            manifest = json.loads((ROOT / "world-build/manifest.json").read_text(encoding="utf-8"))
            br = next((b for b in manifest["bridges"] if b["id"] == ident), None)
            if br:
                end = "east" if args.view == "east" else "west"
                params += f"&fx={br['x2' if end == 'east' else 'x1']}&fz={br['z2' if end == 'east' else 'z1']}&radius=260"
        queries.append((shot, mode, ident, params))
    def run_node_helper() -> int:
        node = shutil.which("node") or ""
        helper = Path(__file__).with_name("cdp_shot.mjs")
        if not node:
            print("render_world: install python playwright or Node 22+ for the CDP helper", file=sys.stderr)
            return 1
        argv = [node, str(helper), str(out)]
        for _shot, mode, ident, params in queries:
            argv += [f"{mode}-{ident}.png", f"{base}/__viewer.html?{params}"]
        r = subprocess.run(argv, capture_output=True, text=True, timeout=600)
        if r.stdout:
            print(r.stdout, end="")
        if r.stderr:
            print(r.stderr, file=sys.stderr, end="")
        return r.returncode

    failed = 0
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        sync_playwright = None
    if sync_playwright is None:
        code = run_node_helper()
        srv.shutdown()
        return code
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True, args=[
                "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--enable-unsafe-swiftshader",
            ])
            page = browser.new_page(viewport={"width": 1280, "height": 800})
            for _shot, mode, ident, params in queries:
                page.goto(f"{base}/__viewer.html?{params}", wait_until="load", timeout=60000)
                page.wait_for_function("() => window.__renderDone === true", timeout=60000)
                err = page.evaluate("() => window.__renderError")
                stats = page.evaluate("() => window.__stats")
                spread = page.evaluate("""() => {
                  const c = document.getElementById('c');
                  const s = document.createElement('canvas'); s.width = 64; s.height = 40;
                  const x = s.getContext('2d'); x.drawImage(c, 0, 0, 64, 40);
                  const d = x.getImageData(0, 0, 64, 40).data;
                  let min = 1e9, max = -1e9;
                  for (let i = 0; i < d.length; i += 4) {
                    const v = d[i] + d[i + 1] * 3 + d[i + 2] * 7 + d[i + 3] * 11;
                    if (v < min) min = v; if (v > max) max = v;
                  }
                  return max - min;
                }""")
                blank = spread < 24
                name = f"{mode}-{ident}.png"
                page.screenshot(path=str(out / name))
                status = "FAIL" if (err or blank) else "ok"
                if err or blank:
                    failed += 1
                print(f"{status} {name} blank={blank} {stats} {err[:300] if err else ''}")
            browser.close()
    except Exception as exc:  # playwright installed without a browser binary
        print(f"render_world: playwright unavailable ({str(exc).splitlines()[0]}); falling back to Chrome CDP helper", file=sys.stderr)
        code = run_node_helper()
        srv.shutdown()
        return code
    srv.shutdown()
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
