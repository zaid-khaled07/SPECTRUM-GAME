import { DrawingCanvas } from "./drawing.js";
import { HandTracker } from "./tracking.js";

const byId = (id) => document.getElementById(id);
const welcomeScreen = byId("welcome-screen");
const studioScreen = byId("studio-screen");
const stage = byId("canvas-stage");
const canvas = byId("drawing-canvas");
const curtain = byId("transition-curtain");
const cursor = byId("brush-cursor");
const cameraPanel = byId("camera-panel");
const cameraBackdrop = byId("camera-backdrop");
const cameraToggle = byId("camera-toggle");
const cameraPreview = byId("camera-preview");
const cameraError = byId("camera-error");
const cameraBadge = byId("camera-status-badge");
const previewState = byId("preview-state");
const helpDialog = byId("help-dialog");
const clearDialog = byId("clear-dialog");
const sizeInput = byId("brush-size");
const sizeOutput = byId("brush-size-value");
const sizePreview = byId("size-preview");
const customColor = byId("custom-color");
const smoothingInput = byId("smoothing");
const smoothingOutput = byId("smoothing-value");
const inputMode = byId("input-mode");
const sessionStatus = byId("session-status");
const toolButtons = [...document.querySelectorAll("[data-tool]")];
const colorButtons = [...document.querySelectorAll("[data-color]")];

let transitioning = false;
let activePointerId = null;
let airDrawing = false;
let toastTimer = null;

const drawing = new DrawingCanvas(canvas, updateWorkspace);

function showToast(message) {
  const toast = byId("toast");
  toast.querySelector("span").textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2800);
}

function updateWorkspace() {
  const empty = drawing.isEmpty;
  stage.classList.toggle("has-drawing", !empty);
  byId("undo-button").disabled = !drawing.canUndo;
  byId("redo-button").disabled = !drawing.canRedo;
  byId("clear-button").disabled = empty;
  sessionStatus.textContent = empty ? "Canvas ready" : "Artwork in progress";
  if (!tracker?.isEnabled) inputMode.textContent = "Mouse & touch ready";
}

function updateCursorSize() {
  const diameter = drawing.tool === "eraser" ? Math.max(16, drawing.size * 2.2) : Math.max(14, drawing.size * 1.65);
  cursor.style.width = `${diameter}px`;
  cursor.style.height = `${diameter}px`;
  const previewSize = Math.max(3, Math.min(15, drawing.size * 0.55));
  sizePreview.style.width = `${previewSize}px`;
  sizePreview.style.height = `${previewSize}px`;
  sizePreview.style.flexBasis = `${previewSize}px`;
  sizePreview.style.background = drawing.tool === "eraser" ? "#FFFFFF" : drawing.color;
}

function moveCursor(x, y, visible = true) {
  cursor.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`;
  cursor.classList.toggle("visible", visible);
}

function finishPointerStroke(event) {
  if (activePointerId === null || (event && event.pointerId !== activePointerId)) return;
  drawing.finishStroke();
  if (canvas.hasPointerCapture(activePointerId)) canvas.releasePointerCapture(activePointerId);
  activePointerId = null;
  tracker.setSuspended(false);
  cursor.classList.remove("drawing");
  updateInputMode();
}

function finishAirStroke() {
  if (!airDrawing) return;
  drawing.finishStroke();
  airDrawing = false;
  cursor.classList.remove("drawing");
}

function updateInputMode() {
  if (!tracker.isEnabled) {
    inputMode.textContent = "Mouse & touch ready";
  } else if (tracker.isPaused) {
    inputMode.textContent = "Hand tracking paused";
  } else {
    inputMode.textContent = activePointerId !== null ? "Pointer input active" : airDrawing ? "Drawing with your hand" : "Show your hand to draw";
  }
}

const tracker = new HandTracker(byId("webcam"), byId("tracking-overlay"), handleTrackingUpdate, handleTrackingStatus);

function handleTrackingUpdate(data) {
  if (document.body.dataset.view !== "studio") return;

  if (data.visible) {
    const rect = stage.getBoundingClientRect();
    moveCursor(data.x * rect.width, data.y * rect.height, true);
  } else {
    cursor.classList.remove("visible");
  }

  if (data.drawing) {
    const rect = stage.getBoundingClientRect();
    const x = data.x * rect.width;
    const y = data.y * rect.height;
    if (!airDrawing) {
      finishPointerStroke();
      drawing.beginStroke(x, y);
      airDrawing = true;
    } else {
      drawing.moveStroke(x, y);
    }
  } else {
    finishAirStroke();
  }

  cursor.classList.toggle("drawing", data.drawing);
  updateInputMode();
}

function handleTrackingStatus(status, label) {
  cameraBadge.className = "status-badge";
  if (status !== "off") cameraBadge.classList.add(status);
  const labels = {
    off: "OFF",
    loading: "LOADING",
    searching: "READY",
    tracking: "LIVE",
    drawing: "DRAWING",
    paused: "PAUSED",
    error: "ERROR",
  };
  cameraBadge.textContent = labels[status] || status.toUpperCase();
  previewState.textContent = label;
  if (status === "error") {
    if (cameraError.hidden) {
      cameraError.textContent = "Tracking stopped unexpectedly. Check your camera connection and try again.";
      cameraError.hidden = false;
    }
    cameraToggle.disabled = false;
    cameraToggle.classList.remove("loading");
    syncCameraUI();
  }
  updateInputMode();
}

async function switchScreen(target) {
  if (transitioning || document.body.dataset.view === target) return;
  transitioning = true;
  const outgoing = target === "studio" ? welcomeScreen : studioScreen;
  const incoming = target === "studio" ? studioScreen : welcomeScreen;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const swapDelay = reducedMotion ? 10 : 500;
  const finishDelay = reducedMotion ? 20 : 1080;

  curtain.classList.remove("leaving");
  curtain.classList.add("entering");
  setTimeout(() => {
    outgoing.hidden = true;
    incoming.hidden = false;
    document.body.dataset.view = target;
    window.scrollTo(0, 0);
    incoming.scrollTop = 0;
    if (target === "welcome") {
      byId("toast").classList.remove("show");
      clearTimeout(toastTimer);
    }
    if (target === "studio") {
      requestAnimationFrame(() => {
        drawing.resize();
        updateCursorSize();
        canvas.focus({ preventScroll: true });
      });
    } else {
      cursor.classList.remove("visible");
    }
    curtain.classList.remove("entering");
    curtain.classList.add("leaving");
  }, swapDelay);

  setTimeout(() => {
    curtain.classList.remove("leaving");
    transitioning = false;
    byId("start-drawing").disabled = false;
  }, finishDelay);
}

function setTool(tool) {
  drawing.setTool(tool);
  toolButtons.forEach((button) => {
    const active = button.dataset.tool === tool;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  updateCursorSize();
  updateInputMode();
}

function setColor(color, sourceButton = null) {
  drawing.setColor(color);
  customColor.value = color;
  colorButtons.forEach((button) => {
    const active = button === sourceButton;
    button.classList.toggle("selected", active);
    button.setAttribute("aria-pressed", String(active));
  });
  customColor.classList.toggle("selected", sourceButton === null);
  setTool("pen");
  updateCursorSize();
}

function updateRange(input) {
  const progress = ((Number(input.value) - Number(input.min)) / (Number(input.max) - Number(input.min))) * 100;
  input.style.setProperty("--range-progress", `${progress}%`);
}

function updateBrushSize() {
  const size = Number(sizeInput.value);
  drawing.setSize(size);
  sizeOutput.value = `${size} px`;
  updateRange(sizeInput);
  updateCursorSize();
}

function updateSmoothing() {
  const value = Number(smoothingInput.value);
  tracker.setSmoothing(value / 100);
  smoothingOutput.value = value < 34 ? "Responsive" : value > 75 ? "Silky" : "Balanced";
  updateRange(smoothingInput);
}

function openCameraPanel() {
  cameraPanel.classList.add("open");
  cameraBackdrop.hidden = false;
  byId("camera-mobile-toggle").setAttribute("aria-expanded", "true");
}

function closeCameraPanel() {
  cameraPanel.classList.remove("open");
  cameraBackdrop.hidden = true;
  byId("camera-mobile-toggle").setAttribute("aria-expanded", "false");
}

function syncCameraUI() {
  const enabled = tracker.isEnabled;
  cameraToggle.classList.toggle("is-on", enabled);
  cameraToggle.querySelector("span").textContent = enabled ? "Disable camera" : "Enable camera";
  cameraToggle.querySelector("use").setAttribute("href", enabled ? "#icon-camera-off" : "#icon-camera");
  cameraPreview.classList.toggle("is-live", enabled);
  if (!enabled) cursor.classList.remove("visible");
  updateInputMode();
}

function cameraErrorMessage(error) {
  if (error?.name === "NotAllowedError" || error?.name === "SecurityError") {
    return "Camera access was denied. Allow camera permission in your browser settings, then try again.";
  }
  if (error?.name === "NotFoundError" || error?.name === "OverconstrainedError") {
    return "No webcam was found. Connect a camera and try again.";
  }
  if (error?.name === "NotReadableError") {
    return "Your camera is unavailable or being used by another app. Close the other app and try again.";
  }
  return error?.message || "The camera could not be started. Please try again.";
}

async function toggleCamera() {
  if (tracker.isEnabled) {
    finishAirStroke();
    tracker.stop();
    syncCameraUI();
    showToast("Camera turned off.");
    return;
  }

  cameraToggle.disabled = true;
  cameraToggle.classList.add("loading");
  cameraToggle.querySelector("span").textContent = "Starting camera…";
  cameraError.hidden = true;
  try {
    await tracker.start();
    syncCameraUI();
    showToast("Hand tracking enabled. Pinch your thumb and index finger to draw.");
  } catch (error) {
    cameraError.textContent = cameraErrorMessage(error);
    cameraError.hidden = false;
    handleTrackingStatus("error", "CAMERA UNAVAILABLE");
    syncCameraUI();
  } finally {
    cameraToggle.disabled = false;
    cameraToggle.classList.remove("loading");
    if (!tracker.isEnabled) cameraToggle.querySelector("span").textContent = "Try camera again";
  }
}

async function saveArtwork() {
  if (drawing.isEmpty) {
    showToast("Draw something first, then save your artwork.");
    return;
  }
  const saveButton = byId("save-button");
  saveButton.disabled = true;
  try {
    const blob = await drawing.toBlob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const date = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `spectrum-air-drawing-${date}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("Artwork saved as a PNG.");
  } catch {
    showToast("Your artwork could not be saved. Please try again.");
  } finally {
    saveButton.disabled = false;
  }
}

function openDialog(dialog) {
  if (!dialog.open) dialog.showModal();
}

function closeDialog(dialog) {
  if (dialog.open) dialog.close();
}

byId("start-drawing").addEventListener("click", () => switchScreen("studio"));
byId("home-button").addEventListener("click", () => {
  finishPointerStroke();
  finishAirStroke();
  if (tracker.isEnabled) {
    tracker.stop();
    syncCameraUI();
  }
  closeCameraPanel();
  switchScreen("welcome");
});
byId("welcome-guide").addEventListener("click", () => openDialog(helpDialog));
byId("help-button").addEventListener("click", () => openDialog(helpDialog));
byId("save-button").addEventListener("click", saveArtwork);
byId("clear-button").addEventListener("click", () => openDialog(clearDialog));
byId("confirm-clear").addEventListener("click", () => {
  finishPointerStroke();
  finishAirStroke();
  drawing.clear();
  closeDialog(clearDialog);
  showToast("Canvas cleared.");
});

document.querySelectorAll("[data-close-dialog]").forEach((button) => {
  button.addEventListener("click", () => closeDialog(button.closest("dialog")));
});

[helpDialog, clearDialog].forEach((dialog) => {
  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) closeDialog(dialog);
  });
});

toolButtons.forEach((button) => button.addEventListener("click", () => setTool(button.dataset.tool)));
colorButtons.forEach((button) => button.addEventListener("click", () => setColor(button.dataset.color, button)));
customColor.addEventListener("input", () => setColor(customColor.value));
sizeInput.addEventListener("input", updateBrushSize);
smoothingInput.addEventListener("input", updateSmoothing);
byId("undo-button").addEventListener("click", () => drawing.undo());
byId("redo-button").addEventListener("click", () => drawing.redo());
cameraToggle.addEventListener("click", toggleCamera);
byId("camera-mobile-toggle").addEventListener("click", openCameraPanel);
byId("close-camera-mobile").addEventListener("click", closeCameraPanel);
cameraBackdrop.addEventListener("click", closeCameraPanel);

canvas.addEventListener("pointerenter", (event) => {
  if (event.pointerType === "touch" || activePointerId !== null) return;
  const rect = canvas.getBoundingClientRect();
  moveCursor(event.clientX - rect.left, event.clientY - rect.top);
});

canvas.addEventListener("pointerdown", (event) => {
  if (activePointerId !== null || (event.pointerType === "mouse" && event.button !== 0)) return;
  event.preventDefault();
  finishAirStroke();
  activePointerId = event.pointerId;
  canvas.setPointerCapture(event.pointerId);
  tracker.setSuspended(true);
  const rect = canvas.getBoundingClientRect();
  const x = event.clientX - rect.left;
  const y = event.clientY - rect.top;
  moveCursor(x, y);
  cursor.classList.add("drawing");
  drawing.beginStroke(x, y);
  updateInputMode();
});

canvas.addEventListener("pointermove", (event) => {
  const rect = canvas.getBoundingClientRect();
  const x = event.clientX - rect.left;
  const y = event.clientY - rect.top;
  if (event.pointerType !== "touch") moveCursor(x, y);
  if (event.pointerId !== activePointerId) return;
  event.preventDefault();
  const events = event.getCoalescedEvents?.() || [event];
  for (const point of events) drawing.moveStroke(point.clientX - rect.left, point.clientY - rect.top);
});

canvas.addEventListener("pointerup", finishPointerStroke);
canvas.addEventListener("pointercancel", finishPointerStroke);
canvas.addEventListener("lostpointercapture", (event) => {
  if (event.pointerId === activePointerId) finishPointerStroke(event);
});
canvas.addEventListener("pointerleave", () => {
  if (activePointerId === null && !airDrawing) cursor.classList.remove("visible");
});
canvas.addEventListener("contextmenu", (event) => event.preventDefault());

document.addEventListener("keydown", (event) => {
  if (helpDialog.open || clearDialog.open) return;
  const target = event.target;
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement || target.isContentEditable) return;

  const modifier = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();
  if (modifier && key === "z") {
    event.preventDefault();
    if (event.shiftKey) drawing.redo();
    else drawing.undo();
    return;
  }
  if (modifier && key === "y") {
    event.preventDefault();
    drawing.redo();
    return;
  }
  if (modifier && key === "s") {
    event.preventDefault();
    saveArtwork();
    return;
  }
  if (modifier || event.altKey) return;

  if (key === "b") setTool("pen");
  else if (key === "e") setTool("eraser");
  else if (key === "[") {
    sizeInput.value = String(Math.max(1, drawing.size - 1));
    updateBrushSize();
  } else if (key === "]") {
    sizeInput.value = String(Math.min(32, drawing.size + 1));
    updateBrushSize();
  } else if (key === "h") openDialog(helpDialog);
  else if (event.code === "Space" && tracker.isEnabled) {
    event.preventDefault();
    const paused = tracker.togglePause();
    showToast(paused ? "Hand tracking paused." : "Hand tracking resumed.");
  }
});

const resizeObserver = new ResizeObserver(() => {
  drawing.resize();
  updateCursorSize();
});
resizeObserver.observe(stage);

window.addEventListener("resize", () => {
  drawing.resize();
  if (window.innerWidth > 980) closeCameraPanel();
});
window.addEventListener("blur", () => {
  finishPointerStroke();
  finishAirStroke();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    finishPointerStroke();
    finishAirStroke();
    tracker.setSuspended(true);
  } else {
    tracker.setSuspended(false);
  }
});
window.addEventListener("beforeunload", () => tracker.destroy());

updateBrushSize();
updateSmoothing();
updateCursorSize();
updateWorkspace();
canvas.tabIndex = 0;
