import { FilesetResolver, HandLandmarker } from "@mediapipe/tasks-vision";

const clamp = (value, minimum = 0, maximum = 1) => Math.min(maximum, Math.max(minimum, value));
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export class HandTracker {
  constructor(video, overlay, onUpdate, onStatus) {
    this.video = video;
    this.overlay = overlay;
    this.overlayCtx = overlay.getContext("2d");
    this.onUpdate = onUpdate;
    this.onStatus = onStatus;
    this.baseUrl = import.meta.env.BASE_URL;
    this.stream = null;
    this.landmarker = null;
    this.vision = null;
    this.frameId = null;
    this.enabled = false;
    this.starting = false;
    this.paused = false;
    this.suspended = false;
    this.smoothing = 0.62;
    this.lastVideoTime = -1;
    this.lastFrameTime = 0;
    this.fps = 0;
    this.cursor = null;
    this.pinch = 1;
    this.drawing = false;
    this.lostAt = 0;
    this.hadHand = false;
    this.lastGesture = "";
  }

  get isEnabled() {
    return this.enabled;
  }

  get isPaused() {
    return this.paused;
  }

  async start() {
    if (this.enabled || this.starting) return;
    this.starting = true;
    this.onStatus("loading", "REQUESTING CAMERA");

    try {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        throw new Error("Camera access requires a secure connection. Open this app on localhost or HTTPS.");
      }

      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: "user",
          width: { ideal: 960 },
          height: { ideal: 720 },
          frameRate: { ideal: 30, max: 60 },
        },
      });
      this.video.srcObject = this.stream;
      await this.video.play();
      this.resizeOverlay();
      this.onStatus("loading", "LOADING VISION ENGINE");

      await this.ensureModel();
      this.enabled = true;
      this.starting = false;
      this.lastVideoTime = -1;
      this.cursor = null;
      this.drawing = false;
      this.lostAt = 0;
      this.hadHand = false;
      this.lastGesture = "";
      this.onStatus("searching", "SHOW YOUR HAND");
      this.frameId = requestAnimationFrame(this.processFrame);
    } catch (error) {
      this.starting = false;
      this.releaseStream();
      this.onStatus("error", "CAMERA UNAVAILABLE");
      throw error;
    }
  }

  async ensureModel() {
    if (this.landmarker) return;
    this.vision = await FilesetResolver.forVisionTasks(`${this.baseUrl}mediapipe`);
    const options = {
      baseOptions: {
        modelAssetPath: `${this.baseUrl}models/hand_landmarker.task`,
        delegate: "GPU",
      },
      runningMode: "VIDEO",
      numHands: 1,
      minHandDetectionConfidence: 0.48,
      minHandPresenceConfidence: 0.48,
      minTrackingConfidence: 0.48,
    };

    try {
      this.landmarker = await HandLandmarker.createFromOptions(this.vision, options);
    } catch {
      this.landmarker = await HandLandmarker.createFromOptions(this.vision, {
        ...options,
        baseOptions: { ...options.baseOptions, delegate: "CPU" },
      });
    }
  }

  stop(silent = false) {
    this.enabled = false;
    this.starting = false;
    this.paused = false;
    this.suspended = false;
    this.drawing = false;
    this.hadHand = false;
    this.cursor = null;
    if (this.frameId !== null) cancelAnimationFrame(this.frameId);
    this.frameId = null;
    this.releaseStream();
    this.clearOverlay();
    this.onUpdate({ visible: false, drawing: false, paused: false });
    if (!silent) this.onStatus("off", "CAMERA OFF");
  }

  releaseStream() {
    if (this.stream) this.stream.getTracks().forEach((track) => track.stop());
    this.stream = null;
    this.video.pause();
    this.video.srcObject = null;
  }

  setSmoothing(value) {
    this.smoothing = clamp(value);
  }

  setSuspended(value) {
    this.suspended = value;
    if (value) {
      this.drawing = false;
      this.onUpdate({ visible: false, drawing: false, paused: this.paused });
    }
  }

  togglePause() {
    if (!this.enabled) return false;
    this.paused = !this.paused;
    this.drawing = false;
    this.onStatus(this.paused ? "paused" : this.hadHand ? "tracking" : "searching", this.paused ? "TRACKING PAUSED" : this.hadHand ? "HAND DETECTED" : "SHOW YOUR HAND");
    this.onUpdate({ visible: this.hadHand && !this.suspended, drawing: false, paused: this.paused });
    return this.paused;
  }

  processFrame = (now) => {
    if (!this.enabled) return;

    if (this.video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && this.video.currentTime !== this.lastVideoTime) {
      this.lastVideoTime = this.video.currentTime;
      if (this.lastFrameTime) {
        const instantFps = 1000 / (now - this.lastFrameTime);
        this.fps = this.fps ? this.fps * 0.85 + instantFps * 0.15 : instantFps;
      }
      this.lastFrameTime = now;

      try {
        const result = this.landmarker.detectForVideo(this.video, now);
        if (result.landmarks.length) {
          this.processHand(result.landmarks[0]);
        } else {
          this.processNoHand(now);
        }
      } catch (error) {
        console.error("Hand tracking frame failed", error);
        this.onStatus("error", "TRACKING ERROR");
        this.stop(true);
        this.onStatus("error", "TRACKING ERROR");
      }
    }

    this.frameId = requestAnimationFrame(this.processFrame);
  };

  processNoHand(now) {
    const justLost = this.hadHand || this.drawing || !this.lostAt;
    if (!this.lostAt) this.lostAt = now;
    // End the stroke once on loss; reacquisition starts cleanly without a bridge.
    this.hadHand = false;
    this.drawing = false;
    this.cursor = null;
    this.pinch = 1;
    this.lastGesture = "";
    if (justLost) {
      this.clearOverlay();
      this.onStatus(this.paused ? "paused" : "searching", this.paused ? "TRACKING PAUSED" : "SHOW YOUR HAND");
      this.onUpdate({ visible: false, drawing: false, paused: this.paused, lostFor: now - this.lostAt });
    }
  }

  processHand(landmarks) {
    this.lostAt = 0;
    this.hadHand = true;
    const index = landmarks[8];
    const thumb = landmarks[4];
    const wrist = landmarks[0];
    const middleBase = landmarks[9];
    const handScale = clamp(distance(wrist, middleBase), 0.08, 0.45);
    const rawPinch = distance(index, thumb) / handScale;
    const fingertipAverage = [8, 12, 16, 20].reduce((sum, tipIndex) => sum + distance(wrist, landmarks[tipIndex]) / handScale, 0) / 4;
    const openHand = fingertipAverage > 1.62;
    // Use the full normalized frame; avoid the previous artificial crop and drift.
    const targetX = clamp(index.x);
    const targetY = clamp(index.y);

    if (!this.cursor) {
      this.cursor = { x: targetX, y: targetY };
      this.pinch = rawPinch;
    } else {
      const delta = Math.hypot(targetX - this.cursor.x, targetY - this.cursor.y);
      // Adaptive filtering damps landmark jitter but follows fast intentional movement.
      const movement = delta < 0.0012 ? 0 : delta;
      const baseAlpha = 0.78 - this.smoothing * 0.16;
      const movementBoost = clamp(movement * 6, 0, 0.20);
      const positionAlpha = Math.min(0.97, baseAlpha + movementBoost);
      const pinchAlpha = 0.72;
      this.cursor.x += (targetX - this.cursor.x) * positionAlpha;
      this.cursor.y += (targetY - this.cursor.y) * positionAlpha;
      this.pinch += (rawPinch - this.pinch) * pinchAlpha;
    }

    if (this.paused || this.suspended || openHand) {
      this.drawing = false;
    } else if (!this.drawing && this.pinch < 0.42) {
      this.drawing = true;
    } else if (this.drawing && this.pinch > 0.58) {
      this.drawing = false;
    }

    const gesture = this.paused ? "paused" : openHand ? "pause" : this.drawing ? "drawing" : "hover";
    if (gesture !== this.lastGesture) {
      this.lastGesture = gesture;
      const status = this.paused ? "paused" : openHand ? "paused" : this.drawing ? "drawing" : "tracking";
      const label = this.paused ? "TRACKING PAUSED" : openHand ? "OPEN HAND · PAUSED" : this.drawing ? "PINCH · DRAWING" : "HAND DETECTED";
      this.onStatus(status, label);
    }

    this.drawOverlay(landmarks, this.drawing && !this.paused && !this.suspended);
    this.onUpdate({
      visible: !this.suspended,
      drawing: this.drawing && !this.paused && !this.suspended,
      paused: this.paused,
      x: this.cursor.x,
      y: this.cursor.y,
      gesture,
      fps: Math.round(this.fps),
    });
  }

  resizeOverlay() {
    const width = this.video.videoWidth || 640;
    const height = this.video.videoHeight || 480;
    if (this.overlay.width !== width || this.overlay.height !== height) {
      this.overlay.width = width;
      this.overlay.height = height;
    }
  }

  drawOverlay(landmarks, drawing) {
    this.resizeOverlay();
    const ctx = this.overlayCtx;
    const width = this.overlay.width;
    const height = this.overlay.height;
    ctx.clearRect(0, 0, width, height);
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "rgba(229, 9, 32, 0.78)";
    ctx.lineWidth = Math.max(2, width / 320);
    ctx.shadowColor = "#E50920";
    ctx.shadowBlur = 5;

    for (const connection of HandLandmarker.HAND_CONNECTIONS) {
      const start = landmarks[connection.start];
      const end = landmarks[connection.end];
      ctx.beginPath();
      ctx.moveTo(start.x * width, start.y * height);
      ctx.lineTo(end.x * width, end.y * height);
      ctx.stroke();
    }

    ctx.shadowBlur = 0;
    for (let index = 0; index < landmarks.length; index += 1) {
      const point = landmarks[index];
      ctx.beginPath();
      ctx.arc(point.x * width, point.y * height, index === 8 ? 5 : 3, 0, Math.PI * 2);
      ctx.fillStyle = index === 8 || index === 4 ? "#E50920" : "rgba(255, 255, 255, 0.9)";
      ctx.fill();
    }

    const index = landmarks[8];
    const thumb = landmarks[4];
    ctx.beginPath();
    ctx.arc(index.x * width, index.y * height, drawing ? 17 : 12, 0, Math.PI * 2);
    ctx.strokeStyle = drawing ? "#FFFFFF" : "#E50920";
    ctx.lineWidth = 2;
    ctx.stroke();

    if (drawing) {
      ctx.beginPath();
      ctx.moveTo(index.x * width, index.y * height);
      ctx.lineTo(thumb.x * width, thumb.y * height);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.8)";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.restore();
  }

  clearOverlay() {
    this.overlayCtx.clearRect(0, 0, this.overlay.width, this.overlay.height);
  }

  destroy() {
    this.stop(true);
    this.landmarker?.close();
    this.landmarker = null;
  }
}
