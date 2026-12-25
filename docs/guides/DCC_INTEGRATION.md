# DCC & CI Pipeline Integration Guide

Connect Blender, Unreal Engine, DaVinci Resolve, and CI build scripts directly to the Beam Suite using `beam` CLI or `Beam MCP` (`127.0.0.1:5080`).

## 1. Blender (Pre-Save Binary Lock)
```python
import subprocess, bpy

def lock_current_blend(workspace):
    rel = bpy.path.relpath(bpy.data.filepath).lstrip("/\\")
    subprocess.run(["beam", "lock", "acquire", workspace, rel], check=True)
```

## 2. Unreal Engine (Editor Utility / CI Build Drop)
```bash
beam lock acquire /proj/MyGame Content/Maps/MainLevel.umap
beam drop /proj/MyGame/Saved/Builds/Windows
```

## 3. DaVinci Resolve (Post-Render Dailies Proxy)
```bash
beam dailies
beam audit verify --json
```

## 4. Headless Linux NAS (TrueNAS / Unraid / Ubuntu)
```bash
docker build -f deploy/docker/Dockerfile -t beam-studio:6.0.0 .
docker run -d --network host -v /mnt/tank/studio:/var/lib/beam-studio beam-studio:6.0.0
```
