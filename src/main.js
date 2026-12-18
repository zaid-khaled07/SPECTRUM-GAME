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
const registrationDialog = byId("challenge-registration-dialog");
const resultDialog = byId("challenge-result-dialog");
const challengePanel = byId("challenge-panel");
const challengeReference = byId("challenge-reference");
const challengeReferenceArt = byId("challenge-reference-art");
const challengeReferenceUse = byId("challenge-reference-use");
const challengeNameInput = byId("challenge-player-name");
const challengeDifficultyInput = byId("challenge-difficulty");
const challengeProgress = byId("challenge-progress");
const challengePrompt = byId("challenge-prompt");
const challengeTimer = byId("challenge-timer");
const challengeSubmit = byId("challenge-submit");
const challengeStart = byId("challenge-start");
const leaderboardList = byId("leaderboard-list");
const leaderboardDifficulty = byId("leaderboard-difficulty");
const pregameBoardDifficulty = byId("pregame-board-difficulty");
const pregameLeaderboardList = byId("pregame-leaderboard-list");
const pregameLeaderboardDialog = byId("registration-leaderboard-dialog");
const cameraSetupStatus = byId("camera-setup-status");
const startGameAfterCamera = byId("start-game-after-camera");
let challengeSetupPending = false;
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
const CHALLENGE_STORAGE_KEY = "spectrum-air-drawing-challenge-v1";
const CHALLENGE_REFERENCE_URL = `${import.meta.env.BASE_URL}references/challenge-art.svg`;
let referenceAssetPromise = null;
let referenceSvgSource = "";
const CHALLENGE_LEVELS = {
  easy: { label: "Easy", seconds: 60, prompts: [
    { label: "Circle", art: "circle" }, { label: "Square", art: "square" },
    { label: "Triangle", art: "triangle" }, { label: "Rectangle", art: "rectangle" },
    { label: "Star", art: "star" }, { label: "Heart", art: "heart" },
    { label: "Crescent Moon", art: "crescent-moon" }, { label: "Smiley Face", art: "smiley-face" },
    { label: "Diamond", art: "diamond" }, { label: "Simple Flower", art: "simple-flower" },
  ] },
  medium: { label: "Medium", seconds: 120, prompts: [
    { label: "Butterfly", art: "butterfly" }, { label: "House", art: "house" },
    { label: "Cat Face", art: "cat-face" }, { label: "Ice Cream Cone", art: "ice-cream-cone" },
    { label: "Mushroom", art: "mushroom" }, { label: "Fish", art: "fish" },
    { label: "Simple Tree", art: "simple-tree" }, { label: "Coffee Cup", art: "coffee-cup" },
    { label: "Rocket", art: "rocket" }, { label: "Hot Air Balloon", art: "hot-air-balloon" },
  ] },
  hard: { label: "Hard", seconds: 180, prompts: [
    { label: "Human Face (Simple Outline)", art: "human-face" }, { label: "Bicycle", art: "bicycle" },
    { label: "Detailed Rose", art: "detailed-rose" }, { label: "Lighthouse", art: "lighthouse" },
    { label: "Cartoon Dragon", art: "cartoon-dragon" },
  ] },
};
const challenge = { player: "", difficulty: "easy", prompts: [], index: 0, score: 0, completed: false, running: false, deadline: 0, timerId: null, submitted: false };
let activeChallenge = false;
let selectedLeaderboard = "easy";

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
  sessionStatus.textContent = activeChallenge ? `Challenge ${challenge.index + 1} / ${challenge.prompts.length}` : empty ? "Canvas ready" : "Artwork in progress";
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
  const canvasRect = canvas.getBoundingClientRect();
  if (!canvasRect.width || !canvasRect.height) return;
  // Match MediaPipe's source coordinates to the exact object-fit:cover crop
  // currently visible in the camera preview, then mirror X once like the video.
  const previewRect = cameraPreview.getBoundingClientRect();
  const sourceWidth = tracker.video.videoWidth || 4;
  const sourceHeight = tracker.video.videoHeight || 3;
  const sourceAspect = sourceWidth / sourceHeight;
  const previewAspect = previewRect.width && previewRect.height ? previewRect.width / previewRect.height : sourceAspect;
  let cropLeft = 0, cropTop = 0, visibleWidth = 1, visibleHeight = 1;
  if (sourceAspect > previewAspect) {
    visibleWidth = previewAspect / sourceAspect;
    cropLeft = (1 - visibleWidth) / 2;
  } else if (sourceAspect < previewAspect) {
    visibleHeight = sourceAspect / previewAspect;
    cropTop = (1 - visibleHeight) / 2;
  }
  const handInPreview = data.x >= cropLeft && data.x <= cropLeft + visibleWidth && data.y >= cropTop && data.y <= cropTop + visibleHeight;
  const previewX = Math.min(1, Math.max(0, (data.x - cropLeft) / visibleWidth));
  const previewY = Math.min(1, Math.max(0, (data.y - cropTop) / visibleHeight));
  const x = (1 - previewX) * canvasRect.width;
  const y = previewY * canvasRect.height;
  const stageRect = stage.getBoundingClientRect();
  const stageX = canvasRect.left - stageRect.left + x;
  const stageY = canvasRect.top - stageRect.top + y;
  if (data.visible && handInPreview) moveCursor(stageX, stageY, true);
  else cursor.classList.remove("visible");
  if (data.drawing && data.visible && handInPreview) {
    if (!airDrawing) {
      finishPointerStroke();
      drawing.beginStroke(x, y);
      airDrawing = true;
    } else drawing.moveStroke(x, y);
  } else finishAirStroke();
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
    if(challengeSetupPending){cameraSetupStatus.hidden=true;cameraToggle.hidden=false;}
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
    if (challengeSetupPending) { cameraSetupStatus.hidden = false; cameraToggle.hidden = true; }
    showToast(challengeSetupPending ? "Camera ready. Review your preview, then start the game." : "Hand tracking enabled. Pinch your thumb and index finger to draw.");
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


function readLeaderboards() {
  try {
    const parsed = JSON.parse(localStorage.getItem(CHALLENGE_STORAGE_KEY) || "{}");
    return { easy: Array.isArray(parsed.easy) ? parsed.easy : [], medium: Array.isArray(parsed.medium) ? parsed.medium : [], hard: Array.isArray(parsed.hard) ? parsed.hard : [] };
  } catch { return { easy: [], medium: [], hard: [] }; }
}
function writeLeaderboards(data) { localStorage.setItem(CHALLENGE_STORAGE_KEY, JSON.stringify(data)); }
function renderLeaderboard(level = selectedLeaderboard) {
 selectedLeaderboard=level;
 if(leaderboardDifficulty) leaderboardDifficulty.value=level;
 if(pregameBoardDifficulty) pregameBoardDifficulty.value=level;
 const entries=readLeaderboards()[level].slice().sort((a,b)=>b.score-a.score||a.createdAt-b.createdAt);
 const renderInto=list=>{
  if(!list)return; list.replaceChildren();
  if(!entries.length){const li=document.createElement("li");li.className="leaderboard-empty";li.textContent="No scores yet. Be the first to claim the top spot.";list.append(li);return;}
  entries.slice(0,20).forEach((entry,index)=>{const li=document.createElement("li");li.className="leaderboard-entry";const rank=document.createElement("span");rank.className="leaderboard-rank";rank.textContent=String(index+1).padStart(2,"0");const name=document.createElement("strong");name.className="leaderboard-player";name.textContent=entry.name;const score=document.createElement("span");score.className="leaderboard-score";score.textContent=`${entry.score} pts`;li.append(rank,name,score);list.append(li);});
 };
 renderInto(leaderboardList);renderInto(pregameLeaderboardList);
}
function shuffle(items) {
  const a=[...items]; for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];} return a;
}
function formatTime(seconds) { const v=Math.max(0,Math.ceil(seconds)); return `${String(Math.floor(v/60)).padStart(2,"0")}:${String(v%60).padStart(2,"0")}`; }
function pauseChallengeClock() { if(!challenge.running)return; challenge.running=false; clearInterval(challenge.timerId); challenge.timerId=null; }
function updateChallengeClock() {
  if(!challenge.running||challenge.submitted)return;
  const remaining=Math.max(0,(challenge.deadline-Date.now())/1000);
  challengeTimer.textContent=formatTime(remaining);
  challengeTimer.classList.toggle("timer-warning",remaining<=10);
  if(remaining<=0) submitChallenge(true);
}
function startChallengeClock() {
  pauseChallengeClock(); challenge.deadline=Date.now()+CHALLENGE_LEVELS[challenge.difficulty].seconds*1000;
  challenge.running=true; updateChallengeClock(); challenge.timerId=setInterval(updateChallengeClock,200);
}
function updateChallengeDisplay() {
  const level=CHALLENGE_LEVELS[challenge.difficulty];
  byId("challenge-player-label").textContent=`PLAYER · ${challenge.player.toUpperCase()}`;
  challengeProgress.textContent=`CHALLENGE ${challenge.index+1} / ${challenge.prompts.length} · ${level.label.toUpperCase()}`;
  const currentPrompt=challenge.prompts[challenge.index];
  challengePrompt.textContent=currentPrompt.label;
  challengeReferenceUse.setAttribute("href", `${import.meta.env.BASE_URL}references/challenge-art.svg#${currentPrompt.art}`);
  challengeReferenceArt.setAttribute("aria-label", `${currentPrompt.label} drawing reference`);
  byId("challenge-reference-title").textContent = currentPrompt.label;
  challengeReference.hidden=!activeChallenge;
  challengeTimer.textContent=formatTime(level.seconds); challengeTimer.classList.remove("timer-warning");
  stage.classList.toggle("challenge-active",activeChallenge); challengePanel.hidden=!activeChallenge;
  requestAnimationFrame(() => drawing.resize());
  challengeSubmit.disabled=false; challengeSubmit.hidden=!activeChallenge; sessionStatus.textContent=`Challenge ${challenge.index+1} / ${challenge.prompts.length}`;
}
async function ensureChallengeReferenceAssets() {
  if (!referenceAssetPromise) {
    referenceAssetPromise = fetch(CHALLENGE_REFERENCE_URL)
      .then(async (response) => {
        if (!response.ok) throw new Error("Reference artwork could not be downloaded.");
        const source = await response.text();
        const documentSvg = new DOMParser().parseFromString(source, "image/svg+xml");
        if (documentSvg.querySelector("parsererror")) throw new Error("Reference artwork is not valid SVG.");
        const required = Object.values(CHALLENGE_LEVELS).flatMap((level) => level.prompts.map((prompt) => prompt.art));
        const missing = required.filter((id) => !documentSvg.querySelector(`symbol#${id}`));
        if (missing.length) throw new Error(`Missing reference illustrations: ${missing.join(", ")}`);
        referenceSvgSource = source;
        return source;
      })
      .catch((error) => { referenceAssetPromise = null; referenceSvgSource = ""; throw error; });
  }
  return referenceAssetPromise;
}

function updateRegistrationSummary() {
  const level = CHALLENGE_LEVELS[challengeDifficultyInput.value];
  const count = level.prompts.length;
  byId("challenge-registration-description").textContent = `Enter your name, choose your difficulty, and reproduce ${count} reference drawings using your hand.`;
  byId("challenge-rules-count").textContent = `${count} challenges`;
  byId("challenge-rules-time").textContent = `${level.seconds / 60} min each`;
  byId("challenge-rules-score").textContent = `Up to ${count * 100} points`;
}

async function beginChallengeSession() {
 const player=challengeNameInput.value.trim().replace(/\s+/g," ");
 if(!player){challengeNameInput.setCustomValidity("Enter your name to join the challenge.");challengeNameInput.reportValidity();return;}
 try { await ensureChallengeReferenceAssets(); }
 catch (error) { showToast(error.message || "Reference images are unavailable. Please try again."); return; }
 challengeNameInput.setCustomValidity("");challenge.player=player.slice(0,28);
 challenge.difficulty=byId("challenge-difficulty").value;challenge.prompts=shuffle(CHALLENGE_LEVELS[challenge.difficulty].prompts);
 challenge.index=0;challenge.score=0;challenge.roundScores=[];challenge.completed=false;challenge.submitted=false;activeChallenge=false;challengeSetupPending=true;
 pauseChallengeClock();drawing.clear();closeDialog(registrationDialog);closeDialog(pregameLeaderboardDialog);
 challengePanel.hidden=true;challengeReference.hidden=true;cameraSetupStatus.hidden=true;cameraError.hidden=true;cameraPanel.classList.add("setup-mode");
 renderLeaderboard(challenge.difficulty);switchScreen("studio");
 if(window.innerWidth<=980)openCameraPanel();
 setTimeout(()=>{if(challengeSetupPending)initializeCameraForSetup();},1150);
}
async function initializeCameraForSetup(){
 cameraToggle.disabled=true;cameraToggle.classList.add("loading");cameraToggle.querySelector("span").textContent="Initializing camera…";cameraError.hidden=true;
 try{if(!tracker.isEnabled)await tracker.start();syncCameraUI();cameraSetupStatus.hidden=false;cameraToggle.hidden=true;startGameAfterCamera.disabled=false;showToast("Camera ready. Review your preview, then start the game.");}
 catch(error){cameraSetupStatus.hidden=true;cameraToggle.hidden=false;cameraError.textContent=`${cameraErrorMessage(error)} Use “Retry camera” to try again before starting.`;cameraError.hidden=false;cameraToggle.querySelector("span").textContent="Retry camera";}
 finally{cameraToggle.disabled=false;cameraToggle.classList.remove("loading");}
}
function startPreparedChallenge(){
 if(!challengeSetupPending||!tracker.isEnabled){cameraError.textContent="The camera must be initialized before the game can start. Please retry.";cameraError.hidden=false;cameraSetupStatus.hidden=true;cameraToggle.hidden=false;return;}
 challengeSetupPending=false;activeChallenge=true;cameraSetupStatus.hidden=true;cameraToggle.hidden=false;cameraToggle.querySelector("span").textContent="Disable camera";
 cameraPanel.classList.remove("setup-mode");
 cameraPanel.insertBefore(challengeReference, cameraSetupStatus);
 challengePanel.hidden=false;updateChallengeDisplay();startChallengeClock();
 showToast(`Good luck, ${challenge.player}. Your challenge begins now.`);
}

async function calculateDrawingAccuracy(prompt) {
  if (drawing.isEmpty) return 0;
  const doc = new DOMParser().parseFromString(referenceSvgSource, "image/svg+xml");
  const symbol = doc.querySelector(`symbol#${prompt.art}`);
  if (!symbol) throw new Error(`Missing reference illustration: ${prompt.art}`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="640" height="440" viewBox="0 0 640 440"><defs>${symbol.outerHTML}</defs><use href="#${prompt.art}" xlink:href="#${prompt.art}"/></svg>`;
  const objectUrl = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  const referenceImage = new Image();
  try { referenceImage.src = objectUrl; await referenceImage.decode(); }
  catch (error) { URL.revokeObjectURL(objectUrl); throw error; }
  const width = 160, height = 110;
  const referenceCanvas = document.createElement("canvas");
  const playerCanvas = document.createElement("canvas");
  referenceCanvas.width = playerCanvas.width = width;
  referenceCanvas.height = playerCanvas.height = height;
  const referenceContext = referenceCanvas.getContext("2d", { willReadFrequently: true });
  const playerContext = playerCanvas.getContext("2d", { willReadFrequently: true });
  referenceContext.fillStyle = "#fff";
  referenceContext.fillRect(0, 0, width, height);
  referenceContext.drawImage(referenceImage, 0, 0, width, height);
  URL.revokeObjectURL(objectUrl);
  // Preserve the canvas aspect ratio while fitting it into the reference frame.
  const scale = Math.min(width / canvas.width, height / canvas.height);
  const drawWidth = canvas.width * scale, drawHeight = canvas.height * scale;
  playerContext.drawImage(canvas, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
  const refPixels = referenceContext.getImageData(0, 0, width, height).data;
  const playerPixels = playerContext.getImageData(0, 0, width, height).data;
  const refMask = new Uint8Array(width * height), playerMask = new Uint8Array(width * height);
  for (let i = 0; i < refMask.length; i++) {
    const p = i * 4;
    refMask[i] = refPixels[p] < 100 && refPixels[p + 1] < 100 && refPixels[p + 2] < 100 ? 1 : 0;
    playerMask[i] = playerPixels[p + 3] > 24 ? 1 : 0;
  }
  const expand = (mask) => {
    const output = new Uint8Array(mask.length);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      if (!mask[y * width + x]) continue;
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
        if (dx * dx + dy * dy > 9) continue;
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && nx < width && ny >= 0 && ny < height) output[ny * width + nx] = 1;
      }
    }
    return output;
  };
  const nearReference = expand(refMask), nearPlayer = expand(playerMask);
  let matchedPlayer = 0, matchedReference = 0, playerCount = 0, referenceCount = 0;
  for (let i = 0; i < refMask.length; i++) {
    if (playerMask[i]) { playerCount++; if (nearReference[i]) matchedPlayer++; }
    if (refMask[i]) { referenceCount++; if (nearPlayer[i]) matchedReference++; }
  }
  if (!playerCount || !referenceCount) return 0;
  const precision = matchedPlayer / playerCount;
  const recall = matchedReference / referenceCount;
  const f1 = 2 * precision * recall / (precision + recall || 1);
  const coveragePenalty = Math.min(1, referenceCount / Math.max(referenceCount, playerCount) * 1.1);
  return Math.round(Math.max(0, Math.min(100, f1 * coveragePenalty * 100)));
}

async function submitChallenge(automatic = false) {
  if (!activeChallenge || challenge.submitted || challenge.completed) return;
  challenge.submitted = true;
  pauseChallengeClock();
  finishPointerStroke();
  finishAirStroke();
  drawing.finishStroke();
  challengeSubmit.disabled = true;
  let accuracy = 0;
  try { accuracy = await calculateDrawingAccuracy(challenge.prompts[challenge.index]); }
  catch (error) {
    console.error("Drawing accuracy evaluation failed", error);
    showToast("Drawing evaluation failed. This round receives 0 points.");
  }
  challenge.score += accuracy;
  challenge.roundScores ||= [];
  challenge.roundScores.push({ challenge: challenge.prompts[challenge.index].label, accuracy });
  showToast(`${automatic ? "Time is up. " : ""}Drawing accuracy: ${accuracy}/100.`);
  setTimeout(() => {
    drawing.clear();
    if (challenge.index < challenge.prompts.length - 1) {
      challenge.index++;
      challenge.submitted = false;
      updateChallengeDisplay();
      startChallengeClock();
    } else completeChallengeSession();
  }, 450);
}
function completeChallengeSession() {
  pauseChallengeClock(); challenge.completed=true; challenge.running=false; challengePanel.hidden=true; challengeReference.hidden=true; challengeSubmit.hidden=true;
  const boards=readLeaderboards();
  boards[challenge.difficulty].push({name:challenge.player,score:challenge.score,roundScores:challenge.roundScores||[],createdAt:Date.now()});
  boards[challenge.difficulty].sort((a,b)=>b.score-a.score||a.createdAt-b.createdAt);
  writeLeaderboards(boards); renderLeaderboard(challenge.difficulty);
  byId("challenge-result-title").textContent=`Challenge complete, ${challenge.player}.`;
  byId("challenge-result-score").textContent=`${challenge.score} / ${challenge.prompts.length * 100}`;
  byId("challenge-result-detail").textContent=`${CHALLENGE_LEVELS[challenge.difficulty].label} level · ${challenge.prompts.length} drawings completed`;
  openDialog(resultDialog);
}
function resetSelectedLeaderboard() {
  const level=leaderboardDifficulty.value;
  if(!confirm(`Reset the ${CHALLENGE_LEVELS[level].label} leaderboard? This permanently removes all names and scores for this level only.`))return;
  const boards=readLeaderboards(); boards[level]=[]; writeLeaderboards(boards); renderLeaderboard(level);
  showToast(`${CHALLENGE_LEVELS[level].label} leaderboard reset.`);
}

byId("start-drawing").addEventListener("click",()=>openDialog(registrationDialog));
byId("open-registration-leaderboard").addEventListener("click",()=>{renderLeaderboard(pregameBoardDifficulty.value||"easy");openDialog(pregameLeaderboardDialog);});
pregameBoardDifficulty.addEventListener("change",()=>renderLeaderboard(pregameBoardDifficulty.value));
byId("return-registration").addEventListener("click",()=>closeDialog(pregameLeaderboardDialog));
startGameAfterCamera.addEventListener("click",startPreparedChallenge);
challengeStart.addEventListener("click", beginChallengeSession);
challengeDifficultyInput.addEventListener("change", updateRegistrationSummary);
updateRegistrationSummary();
challengeNameInput.addEventListener("input", () => challengeNameInput.setCustomValidity(""));
challengeSubmit.addEventListener("click", () => submitChallenge(false));
leaderboardDifficulty.addEventListener("change", () => renderLeaderboard(leaderboardDifficulty.value));
byId("reset-leaderboard").addEventListener("click", resetSelectedLeaderboard);
byId("challenge-result-close").addEventListener("click", () => {
  closeDialog(resultDialog); activeChallenge=false; challengePanel.hidden=true; challengeReference.hidden=true; challengeSubmit.hidden=true; stage.classList.remove("challenge-active");
  switchScreen("welcome");
});

byId("home-button").addEventListener("click", () => {
  if(activeChallenge||challengeSetupPending){pauseChallengeClock();activeChallenge=false;challengeSetupPending=false;challengePanel.hidden=true;cameraSetupStatus.hidden=true;cameraToggle.hidden=false;cameraPanel.classList.remove("setup-mode");stage.classList.remove("challenge-active");if(tracker.isEnabled){tracker.stop();syncCameraUI();}}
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
  // Competitive challenge rounds are camera-hand-only; pointer drawing remains
  // available in the regular studio outside an active challenge.
  if (activeChallenge) return;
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
window.addEventListener("beforeunload", () => { pauseChallengeClock(); tracker.destroy(); });

updateBrushSize();
updateSmoothing();
updateCursorSize();
updateWorkspace();
renderLeaderboard("easy");
canvas.tabIndex = 0;
