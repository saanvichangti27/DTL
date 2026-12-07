# DTL-XRay — Fracture Model Training (Kaggle Notebook)

Notebook name: **`dtl-fracture-yolo`**
Output: `fracture_best.pt` (YOLOv8s, 1 class `fracture`) + `fracture_metrics.json` + plots.

---

## Before you start

1. Kaggle account is **phone-verified**, so GPU and internet are enabled.
2. **+ Add Input** → attach both datasets:
   - Bone Fracture Detection (YOLOv8, 7 classes: elbow positive, fingers positive, forearm fracture, humerus, humerus fracture, shoulder fracture, wrist positive)
   - GRAZPEDWRI-DX
3. **Settings:** Accelerator → **GPU T4 x2**; Internet → **On**. Don't pick P100: Kaggle's current PyTorch (CUDA 13) no longer supports it.
4. **File → Import Notebook** → upload `dtl-fracture-yolo.ipynb` (same cells as below). Or paste each block below into its own code cell, in order.
5. Run **Cells 1–4 manually** first and check the printed dataset roots and class names. If needed, set `GRAZ_ROOT` / `ROBO_ROOT` by hand in Cell 4.
6. Click **Save Version → Save & Run All (Commit)**. Training then runs in the background for about 3 hours, even if you close the browser.
7. When it is done, open the **Output** tab and download everything in `outputs/`.

---

## Cell 1 — Install
```python
!pip install -q ultralytics==8.3.40
```

## Cell 2 — Imports and settings
```python
import os, json, random, shutil, glob
from pathlib import Path
from collections import defaultdict, Counter

import yaml
import numpy as np
import cv2
import torch
import matplotlib.pyplot as plt
from ultralytics import YOLO

SEED = 42
random.seed(SEED); np.random.seed(SEED); torch.manual_seed(SEED)

DEVICE = 0 if torch.cuda.is_available() else "cpu"
print("GPU:", torch.cuda.get_device_name(0) if torch.cuda.is_available() else "none")

WORK      = Path("/kaggle/working")
OUT       = WORK / "merged"          # merged YOLO dataset (symlinks + labels)
OUTPUTS   = WORK / "outputs"         # files you will download
OUTPUTS.mkdir(exist_ok=True)

# ---- tunable settings ----
IMG_SIZE         = 640
TRAIN_HOURS      = 2.5    # hard time budget for training (ultralytics stops on time)
EPOCHS           = 60     # upper limit; TRAIN_HOURS usually ends it first
BATCH            = 32
GRAZ_MAX_TRAIN   = 8000   # cap GRAZPEDWRI train images (keeps time sane + less child-wrist bias)
GRAZ_MAX_EVAL    = 1500   # cap GRAZ val/test images each
ROBO_OVERSAMPLE  = 2      # repeat elbow/shoulder dataset train images N times
COPY_IMAGES      = False  # True = copy instead of symlink (only if symlinks cause issues)
```

## Cell 3 — Find the datasets
```python
print("Datasets attached:")
for root, dirs, files in os.walk("/kaggle/input"):
    depth = root.count(os.sep) - "/kaggle/input".count(os.sep)
    if depth <= 2:
        print("  " * depth + os.path.basename(root) + "/")
    if depth > 2:
        dirs[:] = []

print("\nYAML files found:")
for y in glob.glob("/kaggle/input/**/*.yaml", recursive=True):
    print(" ", y)
    try:
        print("    names:", yaml.safe_load(open(y)).get("names"))
    except Exception as e:
        print("    (could not read)", e)
```

## Cell 4 — Set the dataset roots (edit if the guesses are wrong)
```python
def guess(keywords):
    for p in glob.glob("/kaggle/input/**/", recursive=True):
        low = p.lower()
        if any(k in low for k in keywords) and p.count("/") <= 6:
            return p
    return None

GRAZ_ROOT = guess(["grazped", "graz"])

# The Bone Fracture dataset ships TWO exports of the same images:
#   BoneFractureYolo8/  and  bone fracture detection.v4-v4.yolov8/
# Use only BoneFractureYolo8, otherwise every image is added twice and
# the same X-ray can land in both train and test.
robo_pref = glob.glob("/kaggle/input/**/BoneFractureYolo8/", recursive=True)
ROBO_ROOT = robo_pref[0] if robo_pref else \
            guess(["bone-fracture", "bone_fracture", "bonefracture", "fracture-detection"])

# >>> If the guesses are wrong, set them manually from Cell 3's output, e.g.:
# GRAZ_ROOT = "/kaggle/input/grazpedwri-dx"
# ROBO_ROOT = "/kaggle/input/bone-fracture-detection-computer-vision-project/BoneFractureYolo8"

print("GRAZ_ROOT:", GRAZ_ROOT)
print("ROBO_ROOT:", ROBO_ROOT)
assert GRAZ_ROOT and ROBO_ROOT and GRAZ_ROOT != ROBO_ROOT, "Set GRAZ_ROOT / ROBO_ROOT manually"
assert not any("v4-v4" in d or d == "BoneFractureYolo8" for d in os.listdir(ROBO_ROOT)), \
       "ROBO_ROOT contains both exports - point it at the BoneFractureYolo8 subfolder"
for s in ["train", "valid", "test"]:
    print(f"  {s:6s} images:", len(glob.glob(f"{ROBO_ROOT}/{s}/images/*")))
```

## Cell 5 — Helper functions
```python
IMG_EXT = {".jpg", ".jpeg", ".png", ".bmp"}

def load_names(yaml_path):
    names = yaml.safe_load(open(yaml_path)).get("names")
    if isinstance(names, dict):
        names = [names[k] for k in sorted(names, key=int)]
    return list(names)

def parse_label_file(path):
    """Return list of (cls, xc, yc, w, h). Converts polygon labels to boxes."""
    out = []
    if not os.path.exists(path):
        return out
    for line in open(path):
        parts = line.strip().split()
        if len(parts) < 5:
            continue
        cls, coords = int(float(parts[0])), list(map(float, parts[1:]))
        if len(coords) == 4:
            xc, yc, w, h = coords
        else:  # polygon -> bbox
            xs, ys = coords[0::2], coords[1::2]
            x1, x2, y1, y2 = min(xs), max(xs), min(ys), max(ys)
            xc, yc, w, h = (x1 + x2) / 2, (y1 + y2) / 2, x2 - x1, y2 - y1
        xc, yc = min(max(xc, 0), 1), min(max(yc, 0), 1)
        w, h = min(max(w, 0), 1), min(max(h, 0), 1)
        if w > 0 and h > 0:
            out.append((cls, xc, yc, w, h))
    return out

# fresh output folders
if OUT.exists():
    shutil.rmtree(OUT)
for s in ["train", "val", "test"]:
    (OUT / "images" / s).mkdir(parents=True, exist_ok=True)
    (OUT / "labels" / s).mkdir(parents=True, exist_ok=True)

records = []

def add_sample(src_img, split, boxes, source, part, copies=1):
    for c in range(copies):
        name = f"{source}_{len(records):06d}"
        dst = OUT / "images" / split / (name + Path(src_img).suffix.lower())
        if COPY_IMAGES:
            shutil.copy(src_img, dst)
        else:
            os.symlink(src_img, dst)
        with open(OUT / "labels" / split / (name + ".txt"), "w") as f:
            for (_, xc, yc, w, h) in boxes:
                f.write(f"0 {xc:.6f} {yc:.6f} {w:.6f} {h:.6f}\n")
        records.append(dict(name=name, img=str(dst), split=split, source=source,
                            part=part, has_fracture=len(boxes) > 0, dup=c > 0))
```

## Cell 6 — Add the elbow / shoulder / wrist dataset (Roboflow, 7 classes)
```python
robo_yamls = [y for y in glob.glob(f"{ROBO_ROOT}/**/*.yaml", recursive=True)
              if "names" in (yaml.safe_load(open(y)) or {})]
assert robo_yamls, "No data.yaml with names found in ROBO_ROOT"
robo_names = load_names(robo_yamls[0])
print("Roboflow classes:", robo_names)

FRACTURE_IDS = {i for i, n in enumerate(robo_names)
                if "fracture" in n.lower() or "positive" in n.lower()}
print("Classes treated as fracture:", [robo_names[i] for i in sorted(FRACTURE_IDS)])

def part_of(class_name):
    n = class_name.lower()
    if "elbow" in n:    return "elbow"
    if "shoulder" in n or "humerus" in n: return "shoulder"
    if "wrist" in n:    return "wrist"
    if "forearm" in n:  return "forearm"
    if "finger" in n:   return "fingers"
    return "unknown"

SPLIT_MAP = {"train": "train", "valid": "val", "val": "val", "test": "test"}
skipped_ambiguous = 0
for img_dir in glob.glob(f"{ROBO_ROOT}/**/images", recursive=True):
    split = SPLIT_MAP.get(Path(img_dir).parent.name.lower())
    if split is None:
        continue
    lbl_dir = Path(img_dir).parent / "labels"
    for img in sorted(Path(img_dir).iterdir()):
        if img.suffix.lower() not in IMG_EXT:
            continue
        boxes = parse_label_file(lbl_dir / (img.stem + ".txt"))
        frac  = [b for b in boxes if b[0] in FRACTURE_IDS]
        other = [b for b in boxes if b[0] not in FRACTURE_IDS]
        if other and not frac:          # e.g. plain "humerus" label -> ambiguous, skip
            skipped_ambiguous += 1
            continue
        part = part_of(robo_names[frac[0][0]]) if frac else "unknown"
        add_sample(str(img), split, frac, "robo", part,
                   copies=ROBO_OVERSAMPLE if split == "train" else 1)

print("Skipped ambiguous images:", skipped_ambiguous)
print(Counter((r["split"], r["part"]) for r in records if r["source"] == "robo" and not r["dup"]))
```

## Cell 7 — Add GRAZPEDWRI-DX (wrist, children)
```python
GRAZ_DEFAULT_NAMES = ["boneanomaly", "bonelesion", "foreignbody", "fracture", "metal",
                      "periostealreaction", "pronatorsign", "softtissue", "text"]
graz_names = GRAZ_DEFAULT_NAMES
for y in glob.glob(f"{GRAZ_ROOT}/**/*.yaml", recursive=True):
    try:
        n = load_names(y)
        if "fracture" in [x.lower() for x in n]:
            graz_names = n; print("GRAZ names from", y); break
    except Exception:
        pass
GRAZ_FRACTURE_ID = [x.lower() for x in graz_names].index("fracture")
print("GRAZ classes:", graz_names, "| fracture id =", GRAZ_FRACTURE_ID)

# index images and labels by filename stem
graz_imgs, graz_lbls = {}, {}
for root, _, files in os.walk(GRAZ_ROOT):
    for f in files:
        p = os.path.join(root, f); stem, ext = os.path.splitext(f)
        if ext.lower() in IMG_EXT:
            graz_imgs.setdefault(stem, p)
        elif ext.lower() == ".txt":
            graz_lbls.setdefault(stem, p)
pairs = {s: (graz_imgs[s], graz_lbls[s]) for s in graz_imgs if s in graz_lbls}
print(f"GRAZ images: {len(graz_imgs)} | labels: {len(graz_lbls)} | paired: {len(pairs)}")
assert len(pairs) > 1000, "Could not pair GRAZ images with YOLO label .txt files - check GRAZ_ROOT"

# split by patient id (first token of filename) so one child never appears in two splits
by_patient = defaultdict(list)
for stem in pairs:
    by_patient[stem.split("_")[0]].append(stem)
patients = sorted(by_patient); random.shuffle(patients)
n = len(patients)
split_of = {p: ("train" if i < 0.7 * n else "val" if i < 0.85 * n else "test")
            for i, p in enumerate(patients)}

graz_split = defaultdict(list)
for p, stems in by_patient.items():
    graz_split[split_of[p]].extend(stems)
caps = {"train": GRAZ_MAX_TRAIN, "val": GRAZ_MAX_EVAL, "test": GRAZ_MAX_EVAL}
for split, stems in graz_split.items():
    random.shuffle(stems)
    for stem in stems[:caps[split]]:
        img, lbl = pairs[stem]
        frac = [b for b in parse_label_file(lbl) if b[0] == GRAZ_FRACTURE_ID]
        add_sample(img, split, frac, "graz", "wrist")

print(Counter((r["split"], r["has_fracture"]) for r in records if r["source"] == "graz"))
```

## Cell 8 — Write `data.yaml` and print a summary
```python
DATA_YAML = OUT / "data.yaml"
yaml.safe_dump({"path": str(OUT), "train": "images/train", "val": "images/val",
                "test": "images/test", "names": {0: "fracture"}}, open(DATA_YAML, "w"))

summary = Counter((r["split"], r["source"], r["has_fracture"]) for r in records)
for k in sorted(summary):
    print(k, summary[k])
print("Total samples:", len(records))
```

## Cell 9 — Visual check (boxes should sit on the fractures)
```python
def show_samples(n=8):
    pos = [r for r in records if r["has_fracture"] and r["split"] == "train" and not r["dup"]]
    picks = random.sample([r for r in pos if r["source"] == "robo"], n // 2) + \
            random.sample([r for r in pos if r["source"] == "graz"], n // 2)
    fig, axes = plt.subplots(2, n // 2, figsize=(4 * n // 2, 8))
    for ax, r in zip(axes.flat, picks):
        img = cv2.cvtColor(cv2.imread(r["img"]), cv2.COLOR_BGR2RGB); H, W = img.shape[:2]
        for (_, xc, yc, w, h) in parse_label_file(OUT / "labels" / "train" / (r["name"] + ".txt")):
            x1, y1 = int((xc - w / 2) * W), int((yc - h / 2) * H)
            x2, y2 = int((xc + w / 2) * W), int((yc + h / 2) * H)
            cv2.rectangle(img, (x1, y1), (x2, y2), (255, 80, 0), 3)
        ax.imshow(img); ax.set_title(f"{r['source']} | {r['part']}"); ax.axis("off")
    plt.tight_layout(); plt.savefig(OUTPUTS / "label_check.png", dpi=80); plt.show()

show_samples()
```

## Cell 10 — Train (skipped automatically if a trained model already exists)
```python
# Kaggle's image has a newer Ray installed, which breaks ultralytics' Ray Tune callback
# ("ray.train._internal.session has no attribute '_get_session'"). We don't use Ray, so turn it off.
from ultralytics import settings
settings.update({"raytune": False})
import ultralytics.utils.callbacks.raytune as _rt
_rt.callbacks = {}

BEST = WORK / "runs" / "fracture" / "weights" / "best.pt"
# If you uploaded a best.pt as an input instead, point BEST at it, e.g.:
# BEST = Path("/kaggle/input/<your-upload>/best.pt")

FORCE_RETRAIN = False   # True = train again even if best.pt already exists

if BEST.exists() and not FORCE_RETRAIN:
    print("Found trained model, SKIPPING training:", BEST)
else:
    model = YOLO("yolov8s.pt")   # COCO-pretrained start
    model.train(
        data=str(DATA_YAML), imgsz=IMG_SIZE, epochs=EPOCHS, time=TRAIN_HOURS,
        patience=15, batch=BATCH, device=DEVICE, workers=4, seed=SEED,
        project=str(WORK / "runs"), name="fracture", exist_ok=True,
        cos_lr=True, close_mosaic=5,
        # X-rays are grayscale: no hue/saturation jitter
        hsv_h=0.0, hsv_s=0.0, hsv_v=0.3,
        degrees=10, translate=0.1, scale=0.4, fliplr=0.5,
        plots=True,
    )
print("Best weights:", BEST, BEST.exists())
assert BEST.exists(), "best.pt not found - training did not finish"
```
> In the training log, check the line `Scanning ... N images, M backgrounds`. N should match the train count from Cell 8. If it says 0 images or corrupt files, set `COPY_IMAGES = True` in Cell 2 and run again.

## Cell 11 — Box accuracy (mAP) on val and test
```python
import gc
# Free the GPU memory still held by the training run (model, optimizer, EMA).
if "model" in globals():
    del model
gc.collect(); torch.cuda.empty_cache()

best_model = YOLO(str(BEST))
metrics = {"box": {}}
for split in ["val", "test"]:
    r = best_model.val(data=str(DATA_YAML), split=split, imgsz=IMG_SIZE,
                       batch=16, device=DEVICE, plots=False, verbose=False)
    torch.cuda.empty_cache()
    metrics["box"][split] = {"mAP50": float(r.box.map50), "mAP50_95": float(r.box.map),
                             "precision": float(r.box.mp), "recall": float(r.box.mr)}
print(json.dumps(metrics["box"], indent=2))
```

## Cell 12 — Pick the "fracture / no fracture" threshold on the validation set
```python
import gc
from sklearn.metrics import roc_auc_score

gc.collect(); torch.cuda.empty_cache()

def load_small(path, max_side=IMG_SIZE):
    """Read an image (BGR) and shrink it so its longest side is IMG_SIZE - the size YOLO
    works at anyway. Guarantees a small input, so predict can never ask for a huge GPU buffer.
    Returns (image or None if unreadable, scale factor)."""
    img = cv2.imread(path)
    if img is None:
        return None, 1.0
    h, w = img.shape[:2]
    s = min(max_side / max(h, w), 1.0)
    if s < 1.0:
        img = cv2.resize(img, (round(w * s), round(h * s)), interpolation=cv2.INTER_LINEAR)
    return img, s

_cpu_model = None
unreadable = []

def _score_paths(paths, device):
    global _cpu_model
    if device == "cpu":
        if _cpu_model is None:
            _cpu_model = YOLO(str(BEST))   # separate copy: the GPU predictor can't switch device
        m = _cpu_model
    else:
        m = best_model
    out = []
    for p in paths:
        img, _ = load_small(p)
        if img is None:                    # broken file/symlink: count it, score as "no fracture"
            unreadable.append(p); out.append(0.0); continue
        with torch.no_grad():
            res = m.predict(source=img, conf=0.01, imgsz=IMG_SIZE, device=device,
                            verbose=False, half=(device != "cpu"))[0]
        out.append(float(res.boxes.conf.max()) if len(res.boxes) else 0.0)
        del res
    return out

def image_scores(split, chunk=8):
    """Predict a few images at a time so GPU memory never builds up.
    If a chunk still runs out of GPU memory, that chunk is redone on the CPU."""
    recs = [r for r in records if r["split"] == split and not r["dup"]]
    scores = []
    for i in range(0, len(recs), chunk):
        paths = [r["img"] for r in recs[i:i + chunk]]
        try:
            scores += _score_paths(paths, DEVICE)
        except torch.cuda.OutOfMemoryError:
            gc.collect(); torch.cuda.empty_cache()
            print(f"  GPU out of memory on chunk {i}, using CPU for it")
            scores += _score_paths(paths, "cpu")
        if i % 400 == 0:
            torch.cuda.empty_cache()
            print(f"  {split}: {i}/{len(recs)}")
    torch.cuda.empty_cache()
    if unreadable:
        print(f"  WARNING: {len(unreadable)} unreadable images so far (scored 0), e.g. {unreadable[:3]}")
    return recs, np.array(scores), np.array([r["has_fracture"] for r in recs], dtype=int)

def binary_stats(y, s, t):
    p = s >= t
    tp, fp = int((p & (y == 1)).sum()), int((p & (y == 0)).sum())
    fn, tn = int((~p & (y == 1)).sum()), int((~p & (y == 0)).sum())
    sens = tp / max(tp + fn, 1); spec = tn / max(tn + fp, 1); prec = tp / max(tp + fp, 1)
    f2 = 5 * prec * sens / max(4 * prec + sens, 1e-9)
    return dict(sensitivity=sens, specificity=spec, precision=prec, f2=f2, tp=tp, fp=fp, fn=fn, tn=tn)

val_recs, val_s, val_y = image_scores("val")
grid = np.round(np.arange(0.05, 0.91, 0.01), 2)
best_t = max(grid, key=lambda t: binary_stats(val_y, val_s, t)["f2"])   # F2 = favours catching fractures
THR = float(best_t)
bands = {"low": [THR, THR + (1 - THR) / 3],
         "medium": [THR + (1 - THR) / 3, THR + 2 * (1 - THR) / 3],
         "high": [THR + 2 * (1 - THR) / 3, 1.0]}

metrics["threshold"] = THR
metrics["confidence_bands"] = bands
metrics["image_level_val"] = {**binary_stats(val_y, val_s, THR), "auc": float(roc_auc_score(val_y, val_s))}
print("Chosen threshold:", THR)
print(json.dumps(metrics["image_level_val"], indent=2))
```

## Cell 13 — Test results per body part
```python
test_recs, test_s, test_y = image_scores("test")
metrics["image_level_test"] = {**binary_stats(test_y, test_s, THR),
                               "auc": float(roc_auc_score(test_y, test_s))}
per_part = {}
parts = np.array([r["part"] for r in test_recs])
for part in sorted(set(parts)):
    m = parts == part
    st = binary_stats(test_y[m], test_s[m], THR)
    per_part[part] = {"n": int(m.sum()), "positives": int(test_y[m].sum()),
                      "sensitivity": st["sensitivity"],
                      "specificity": st["specificity"] if (test_y[m] == 0).any() else None}
metrics["per_part_test"] = per_part
print(json.dumps(metrics["image_level_test"], indent=2))
print(json.dumps(per_part, indent=2))
```
> Elbow and shoulder test images in this dataset are mostly fracture-positive, so for them **sensitivity** is the meaningful number.

## Cell 14 — Heatmap (EigenCAM + glow around detected boxes)
```python
cam_model = YOLO(str(BEST)).model.float().eval().to(DEVICE if DEVICE != "cpu" else "cpu")
CAM_LAYERS = (15, 18, 21)   # YOLOv8 neck outputs P3/P4/P5

def eigencam(img_rgb, size=IMG_SIZE):
    acts = []
    hooks = [cam_model.model[i].register_forward_hook(lambda m, i, o: acts.append(o.detach()))
             for i in CAM_LAYERS]
    x = cv2.resize(img_rgb, (size, size)).astype(np.float32) / 255.0
    x = torch.from_numpy(x).permute(2, 0, 1)[None].to(next(cam_model.parameters()).device)
    try:
        with torch.no_grad():
            cam_model(x)
    finally:
        for h in hooks: h.remove()
    H, W = img_rgb.shape[:2]; total = np.zeros((H, W), np.float32)
    for a in acts:
        a = a[0].float(); C, h, w = a.shape
        flat = a.reshape(C, -1).T; flat = flat - flat.mean(0, keepdim=True)
        _, _, Vt = torch.linalg.svd(flat, full_matrices=False)
        cam = (flat @ Vt[0]).reshape(h, w)
        ref = a.mean(0)
        if ((cam - cam.mean()) * (ref - ref.mean())).sum() < 0:   # fix SVD sign
            cam = -cam
        cam = cv2.resize(cam.clamp(min=0).cpu().numpy(), (W, H))
        total += cam / (cam.max() + 1e-8)
    return total / len(acts)

def fracture_heatmap(img_rgb, boxes_xyxy_conf, cam):
    H, W = img_rgb.shape[:2]; yy, xx = np.mgrid[0:H, 0:W]
    mask = np.zeros((H, W), np.float32)
    for x1, y1, x2, y2, c in boxes_xyxy_conf:
        cx, cy = (x1 + x2) / 2, (y1 + y2) / 2
        sx, sy = max((x2 - x1) * 0.6, 8), max((y2 - y1) * 0.6, 8)
        g = c * np.exp(-0.5 * (((xx - cx) / sx) ** 2 + ((yy - cy) / sy) ** 2))
        mask = np.maximum(mask, g.astype(np.float32))
    heat = mask * (0.5 + 0.5 * cam)
    return heat / heat.max() if heat.max() > 0 else heat

def overlay(img_rgb, heat, alpha_max=0.7):
    color = cv2.applyColorMap((heat * 255).astype(np.uint8), cv2.COLORMAP_INFERNO)[..., ::-1]
    a = (np.clip((heat - 0.1) / 0.9, 0, 1) * alpha_max)[..., None]
    return (img_rgb * (1 - a) + color * a).astype(np.uint8)

# demo on test images with fractures, from several body parts
demo = []
for part in ["wrist", "elbow", "shoulder"]:
    cands = [r for r in test_recs if r["part"] == part and r["has_fracture"]]
    demo += random.sample(cands, min(2, len(cands)))
assert demo, "No fracture-positive test images found for the heatmap demo"
torch.cuda.empty_cache()
fig, axes = plt.subplots(len(demo), 2, figsize=(8, 4 * len(demo)))
for row, r in zip(np.atleast_2d(axes), demo):
    img = cv2.cvtColor(cv2.imread(r["img"]), cv2.COLOR_BGR2RGB)
    small, s = load_small(r["img"])        # predict on the small copy, scale boxes back up
    res = best_model.predict(small, conf=THR, imgsz=IMG_SIZE, device=DEVICE, verbose=False)[0]
    boxes = [(*[v / s for v in b.xyxy[0].tolist()], float(b.conf)) for b in res.boxes]
    heat = fracture_heatmap(img, boxes, eigencam(img))
    row[0].imshow(img); row[0].set_title(f"{r['part']} - original"); row[0].axis("off")
    row[1].imshow(overlay(img, heat)); row[1].axis("off")
    row[1].set_title(f"heatmap | max conf {max([b[4] for b in boxes], default=0):.2f}")
plt.tight_layout(); plt.savefig(OUTPUTS / "sample_heatmaps.png", dpi=80); plt.show()
```

## Cell 15 — Save outputs and clean up
```python
shutil.copy(BEST, OUTPUTS / "fracture_best.pt")
metrics["dataset_counts"] = {f"{k[0]}|{k[1]}|{'frac' if k[2] else 'nofrac'}": v for k, v in summary.items()}
metrics["model"] = {"arch": "yolov8s", "imgsz": IMG_SIZE, "classes": ["fracture"],
                    "cam_layers": list(CAM_LAYERS), "colormap": "INFERNO",
                    "parts_supported": ["wrist", "elbow", "shoulder"]}
json.dump(metrics, open(OUTPUTS / "fracture_metrics.json", "w"), indent=2)

for f in ["results.png", "confusion_matrix.png", "PR_curve.png", "F1_curve.png"]:
    src = WORK / "runs" / "fracture" / f
    if src.exists(): shutil.copy(src, OUTPUTS / f)

# delete the symlinked dataset + extra weights so Kaggle doesn't save GBs of output
shutil.rmtree(OUT, ignore_errors=True)
for f in WORK.glob("*.pt"): f.unlink()
print(sorted(os.listdir(OUTPUTS)))
```

---

## Files to download (Output tab → `outputs/`)

| File | Used for |
|---|---|
| `fracture_best.pt` | Model weights → `backend/models/` |
| `fracture_metrics.json` | Threshold + confidence bands (read by the backend), evaluation numbers |
| `sample_heatmaps.png` | Check that the heatmap looks right |
| `label_check.png` | Check that the training boxes were correct |
| `results.png`, `confusion_matrix.png`, `PR_curve.png`, `F1_curve.png` | Training curves for the report / presentation |

## Troubleshooting

| Problem | Fix |
|---|---|
| `GRAZ_ROOT` / `ROBO_ROOT` is `None` or wrong | Set it manually in Cell 4 using the paths printed in Cell 3 |
| "ROBO_ROOT contains both exports" | Set `ROBO_ROOT` to the `.../BoneFractureYolo8` subfolder, not the dataset's top folder |
| Cell 4 shows 0 images for train/valid/test | `BoneFractureYolo8` has a different layout in your copy; open it in the side panel and point `ROBO_ROOT` at the folder that directly contains `train/`, `valid/`, `test/` |
| "Could not pair GRAZ images with YOLO label .txt files" | That Kaggle copy has no YOLO labels; pick a GRAZPEDWRI-DX copy that includes the `yolov5/labels` folder |
| Training log shows 0 images / corrupt | Set `COPY_IMAGES = True` in Cell 2 |
| `AttributeError: ... ray.train._internal.session ... '_get_session'` after epoch 1 | Ray Tune callback clash; the first lines of Cell 10 disable it. Re-run Cell 10 |
| `no kernel image is available` / CUDA capability error | You picked P100; switch Accelerator to **GPU T4 x2** |
| Out of GPU memory in Cell 10 | Lower `BATCH` to 16 |
| `CUDA out of memory` in Cell 12/13 | Use the chunked `image_scores` in Cell 12 (current version). Cell 10 skips training when `best.pt` already exists, so Run All is safe |
| Want to train again from scratch | Set `FORCE_RETRAIN = True` in Cell 10 |
| Not finished in time | Lower `TRAIN_HOURS` or `GRAZ_MAX_TRAIN` |
