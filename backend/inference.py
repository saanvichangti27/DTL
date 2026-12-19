"""Fracture detection (YOLOv8) + colour heatmap (EigenCAM masked by detected boxes).

Drop `fracture_best.pt` and `fracture_metrics.json` (from the Kaggle notebook) into
backend/models/ and restart. Until then, if AI_DEMO_MODE is on, a clearly-labelled
demo result is returned so the rest of the app can be built and tested.
"""
import hashlib
import json
import logging
import threading
from typing import Any

import cv2
import numpy as np

import config

log = logging.getLogger("dtl.inference")

CAM_LAYERS = (15, 18, 21)  # YOLOv8 neck outputs P3/P4/P5
IMG_SIZE = 640


# ---------------------------------------------------------------- image helpers
def decode_image(data: bytes) -> np.ndarray:
    """Bytes -> RGB uint8, downscaled so the longest side <= MAX_IMAGE_SIDE."""
    arr = np.frombuffer(data, np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)  # also converts 16-bit / grayscale to 8-bit BGR
    if img is None:
        from io import BytesIO
        from PIL import Image
        try:
            img = cv2.cvtColor(np.array(Image.open(BytesIO(data)).convert("RGB")), cv2.COLOR_RGB2BGR)
        except Exception as e:
            raise ValueError("Unsupported or corrupt image file") from e
    h, w = img.shape[:2]
    scale = config.MAX_IMAGE_SIDE / max(h, w)
    if scale < 1:
        img = cv2.resize(img, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)
    return cv2.cvtColor(img, cv2.COLOR_BGR2RGB)


def encode_jpg(img_rgb: np.ndarray, quality=92) -> bytes:
    ok, buf = cv2.imencode(".jpg", cv2.cvtColor(img_rgb, cv2.COLOR_RGB2BGR),
                           [cv2.IMWRITE_JPEG_QUALITY, quality])
    return buf.tobytes()


def heat_to_rgba_png(heat: np.ndarray, alpha_max=0.85) -> bytes:
    """Transparent PNG of the heatmap only (frontend stacks it on the X-ray)."""
    color = cv2.applyColorMap((heat * 255).astype(np.uint8), cv2.COLORMAP_INFERNO)  # BGR
    alpha = (np.clip((heat - 0.1) / 0.9, 0, 1) * 255 * alpha_max).astype(np.uint8)
    ok, buf = cv2.imencode(".png", np.dstack([color, alpha]))
    return buf.tobytes()


def overlay(img_rgb: np.ndarray, heat: np.ndarray, alpha_max=0.7) -> np.ndarray:
    color = cv2.applyColorMap((heat * 255).astype(np.uint8), cv2.COLORMAP_INFERNO)[..., ::-1]
    a = (np.clip((heat - 0.1) / 0.9, 0, 1) * alpha_max)[..., None]
    return (img_rgb * (1 - a) + color * a).astype(np.uint8)


def box_glow(shape, boxes) -> np.ndarray:
    """Soft Gaussian glow around each box, scaled by its confidence."""
    H, W = shape[:2]
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    mask = np.zeros((H, W), np.float32)
    for b in boxes:
        cx, cy = (b["x1"] + b["x2"]) / 2, (b["y1"] + b["y2"]) / 2
        sx, sy = max((b["x2"] - b["x1"]) * 0.6, 8), max((b["y2"] - b["y1"]) * 0.6, 8)
        g = b["conf"] * np.exp(-0.5 * (((xx - cx) / sx) ** 2 + ((yy - cy) / sy) ** 2))
        mask = np.maximum(mask, g)
    return mask


def combine_heat(mask: np.ndarray, cam: np.ndarray) -> np.ndarray:
    heat = mask * (0.5 + 0.5 * cam)
    return heat / heat.max() if heat.max() > 0 else heat


# ---------------------------------------------------------------- analyzer
class FractureAnalyzer:
    def __init__(self):
        self._lock = threading.Lock()
        self._loaded = False
        self.model = None       # ultralytics YOLO (for predict)
        self.cam_model = None   # raw DetectionModel (for EigenCAM hooks)
        self.device = "cpu"
        self.metrics: dict[str, Any] = {}
        self.threshold = config.DEFAULT_THRESHOLD
        self.bands = None
        self.load_error: str | None = None

    # ---- loading
    def load(self):
        with self._lock:
            if self._loaded:
                return
            self._loaded = True
            if config.FRACTURE_METRICS.exists():
                try:
                    self.metrics = json.loads(config.FRACTURE_METRICS.read_text())
                    self.threshold = float(self.metrics.get("threshold", self.threshold))
                    self.bands = self.metrics.get("confidence_bands")
                except Exception as e:
                    log.warning("Could not read metrics json: %s", e)
            if not config.FRACTURE_WEIGHTS.exists():
                self.load_error = f"weights not found at {config.FRACTURE_WEIGHTS}"
                log.warning("Fracture model %s", self.load_error)
                return
            try:
                import torch
                from ultralytics import YOLO
                self.device = "cuda" if torch.cuda.is_available() else "cpu"
                self.model = YOLO(str(config.FRACTURE_WEIGHTS))
                self.cam_model = YOLO(str(config.FRACTURE_WEIGHTS)).model.float().eval().to(self.device)
                log.info("Fracture model loaded on %s (threshold %.2f)", self.device, self.threshold)
            except Exception as e:
                self.model = self.cam_model = None
                self.load_error = f"failed to load model: {e}"
                log.exception("Fracture model load failed")

    @property
    def mode(self) -> str:
        self.load()
        if self.model is not None:
            return "model"
        return "demo" if config.AI_DEMO_MODE else "unavailable"

    def status(self) -> dict:
        return {"mode": self.mode, "threshold": self.threshold, "error": self.load_error,
                "device": self.device}

    # ---- helpers
    def band(self, score: float) -> str | None:
        if score < self.threshold:
            return None
        if self.bands:
            for name in ("high", "medium", "low"):
                lo, _ = self.bands[name]
                if score >= lo:
                    return name
        step = (1 - self.threshold) / 3
        return "high" if score >= self.threshold + 2 * step else "medium" if score >= self.threshold + step else "low"

    def _eigencam(self, img_rgb: np.ndarray) -> np.ndarray:
        import torch
        acts = []
        hooks = [self.cam_model.model[i].register_forward_hook(lambda m, i, o: acts.append(o.detach()))
                 for i in CAM_LAYERS]
        x = cv2.resize(img_rgb, (IMG_SIZE, IMG_SIZE)).astype(np.float32) / 255.0
        x = torch.from_numpy(x).permute(2, 0, 1)[None].to(self.device)
        try:
            with torch.no_grad():
                self.cam_model(x)
        finally:
            for h in hooks:
                h.remove()
        H, W = img_rgb.shape[:2]
        total = np.zeros((H, W), np.float32)
        for a in acts:
            a = a[0].float()
            C, h, w = a.shape
            flat = a.reshape(C, -1).T
            flat = flat - flat.mean(0, keepdim=True)
            _, _, Vt = torch.linalg.svd(flat, full_matrices=False)
            cam = (flat @ Vt[0]).reshape(h, w)
            ref = a.mean(0)
            if ((cam - cam.mean()) * (ref - ref.mean())).sum() < 0:
                cam = -cam
            cam = cv2.resize(cam.clamp(min=0).cpu().numpy(), (W, H))
            total += cam / (cam.max() + 1e-8)
        return total / len(acts)

    # ---- main entry
    def analyze(self, img_rgb: np.ndarray, body_part: str) -> tuple[dict, np.ndarray]:
        """Returns (finding dict, heat map HxW in [0,1])."""
        mode = self.mode
        if mode == "model":
            return self._analyze_model(img_rgb, body_part)
        if mode == "demo":
            return self._analyze_demo(img_rgb, body_part)
        raise RuntimeError("AI model is not available yet")

    def _analyze_model(self, img_rgb, body_part):
        H, W = img_rgb.shape[:2]
        with self._lock:
            res = self.model.predict(cv2.cvtColor(img_rgb, cv2.COLOR_RGB2BGR), conf=0.01,
                                     imgsz=IMG_SIZE, device=self.device, verbose=False)[0]
            all_boxes = [{"x1": float(b.xyxy[0][0]), "y1": float(b.xyxy[0][1]),
                          "x2": float(b.xyxy[0][2]), "y2": float(b.xyxy[0][3]),
                          "conf": float(b.conf)} for b in res.boxes]
            score = max((b["conf"] for b in all_boxes), default=0.0)
            shown = sorted([b for b in all_boxes if b["conf"] >= self.threshold],
                           key=lambda b: -b["conf"])[:5]
            heat = combine_heat(box_glow(img_rgb.shape, shown), self._eigencam(img_rgb)) if shown \
                else np.zeros((H, W), np.float32)
        return self._finding(score, shown, body_part, W, H, demo=False), heat

    def _analyze_demo(self, img_rgb, body_part):
        """Simulated result for demos without a trained model (always flagged demo=True).

        Deterministic per image: about 2/3 of images come out "positive", and the box is
        placed on the bone (bright, edge-rich area away from the borders and L/R markers)
        so the heatmap looks plausible. It is not a diagnosis of anything.
        """
        H, W = img_rgb.shape[:2]
        digest = int(hashlib.md5(img_rgb[::16, ::16].tobytes()).hexdigest(), 16)
        has = digest % 3 != 0
        score = 0.45 + (digest % 50) / 100 if has else 0.04 + (digest % 15) / 100

        # Bone map: bright pixels (bone is white on X-ray) weighted by edge strength (cortex).
        gray = cv2.cvtColor(img_rgb, cv2.COLOR_RGB2GRAY)
        gray = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8)).apply(gray).astype(np.float32) / 255
        s = max(min(H, W) / 100, 2)
        smooth = cv2.GaussianBlur(gray, (0, 0), s)
        edges = np.hypot(cv2.Sobel(smooth, cv2.CV_32F, 1, 0), cv2.Sobel(smooth, cv2.CV_32F, 0, 1))
        edges /= edges.max() + 1e-8
        otsu, _ = cv2.threshold((smooth * 255).astype(np.uint8), 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
        bone = np.clip((smooth - otsu / 255 * 0.8) * 4, 0, 1)
        texture = cv2.GaussianBlur(edges * (0.3 + bone), (0, 0), s * 4)

        boxes = []
        if has:
            yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
            centre = np.exp(-0.5 * (((xx / W - 0.5) / 0.28) ** 2 + ((yy / H - 0.5) / 0.28) ** 2))
            m = int(0.1 * min(H, W))
            border = np.zeros((H, W), np.float32)
            border[m:H - m, m:W - m] = 1
            score_map = texture * centre * border
            # pick one of the strongest candidates (varies per image, always on bone)
            flat = score_map.ravel()
            top = np.argpartition(flat, -400)[-400:]
            top = top[flat[top] >= flat.max() * 0.8]
            cy, cx = divmod(int(top[digest % len(top)]), W)
            side = min(H, W) * (0.13 + (digest // 11 % 6) / 100)
            bw, bh = side * (1.0 + (digest // 13 % 4) / 10), side
            x1, y1 = max(cx - bw / 2, 0), max(cy - bh / 2, 0)
            boxes = [{"x1": x1, "y1": y1, "x2": min(x1 + bw, W - 1), "y2": min(y1 + bh, H - 1),
                      "conf": min(score, 0.97)}]

        heat = combine_heat(box_glow(img_rgb.shape, boxes), texture / (texture.max() + 1e-8)) \
            if boxes else np.zeros((H, W), np.float32)
        return self._finding(min(score, 0.97), boxes, body_part, W, H, demo=True), heat

    def _finding(self, score, boxes, body_part, W, H, demo):
        part = config.BODY_PARTS.get(body_part, body_part)
        has = bool(boxes)
        return {
            "has_fracture": has,
            "label": f"Possible fracture — {part}" if has else "No fracture detected by AI",
            "score": round(float(score), 4),
            "band": self.band(score) if has else None,
            "threshold": self.threshold,
            "boxes": [{k: round(v, 2) if k != "conf" else round(v, 4) for k, v in b.items()} for b in boxes],
            "image_width": W,
            "image_height": H,
            "body_part": body_part,
            "demo": demo,
            "model": "yolov8s-fracture" + ("-DEMO" if demo else ""),
        }


analyzer = FractureAnalyzer()
