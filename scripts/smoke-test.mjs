import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright-core";
import { createServer } from "vite";

const artifacts = resolve("test-artifacts");
await mkdir(artifacts, { recursive: true });

const browserCandidates = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
].filter(Boolean);
const executablePath = browserCandidates.find((candidate) => existsSync(candidate));
assert.ok(executablePath, "Chrome or Edge is required to run the browser smoke test.");

const server = await createServer({
  logLevel: "error",
  server: { host: "127.0.0.1", port: 0 },
});
await server.listen();
const address = server.httpServer.address();
const url = `http://127.0.0.1:${address.port}`;
let browser;
let page;
const errors = [];

try {
  browser = await chromium.launch({
    executablePath,
    headless: true,
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      "--autoplay-policy=no-user-gesture-required",
    ],
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
    permissions: ["camera"],
  });
  page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });

  await page.goto(url, { waitUntil: "networkidle" });
  assert.equal(await page.title(), "Spectrum Air Drawing — Create in Thin Air");
  assert.equal(await page.locator("body").getAttribute("data-view"), "welcome");
  assert.equal(await page.locator("body").evaluate((element) => getComputedStyle(element).backgroundColor), "rgb(5, 5, 5)");
  assert.equal(await page.locator(".welcome-copy h1 em").evaluate((element) => getComputedStyle(element).color), "rgb(229, 9, 32)");
  assert.ok(await page.locator(".brand-logo img").first().evaluate((image) => image.complete && image.naturalWidth > 0));
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await page.screenshot({ path: resolve(artifacts, "welcome-desktop.png"), fullPage: true });

  await page.getByRole("button", { name: "How it works" }).click();
  assert.equal(await page.locator("#help-dialog").evaluate((dialog) => dialog.open), true);
  await page.getByRole("button", { name: "Got it" }).click();
  assert.equal(await page.locator("#help-dialog").evaluate((dialog) => dialog.open), false);

  await page.getByRole("button", { name: "Start Drawing" }).click();
  await page.waitForFunction(() => document.body.dataset.view === "studio");
  await page.waitForTimeout(650);
  assert.equal(await page.locator("#studio-screen").isVisible(), true);
  const canvasBox = await page.locator("#drawing-canvas").boundingBox();
  assert.ok(canvasBox.width > 500 && canvasBox.height > 400);
  await page.screenshot({ path: resolve(artifacts, "studio-desktop.png"), fullPage: true });

  const draw = async (offset = 0) => {
    const box = await page.locator("#drawing-canvas").boundingBox();
    const startX = box.x + box.width * 0.3;
    const startY = box.y + box.height * 0.38 + offset;
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX + box.width * 0.22, startY + 70, { steps: 18 });
    await page.mouse.move(startX + box.width * 0.4, startY - 35, { steps: 22 });
    await page.mouse.up();
  };
  const paintedPixels = () => page.locator("#drawing-canvas").evaluate((element) => {
    const data = element.getContext("2d").getImageData(0, 0, element.width, element.height).data;
    let count = 0;
    for (let index = 3; index < data.length; index += 64) if (data[index] > 0) count += 1;
    return count;
  });

  await draw();
  assert.equal(await page.locator("#canvas-stage").evaluate((element) => element.classList.contains("has-drawing")), true);
  assert.ok(await paintedPixels() > 20);
  await page.locator("#undo-button").click();
  assert.equal(await page.locator("#canvas-stage").evaluate((element) => element.classList.contains("has-drawing")), false);
  await page.locator("#redo-button").click();
  assert.equal(await page.locator("#canvas-stage").evaluate((element) => element.classList.contains("has-drawing")), true);

  await page.getByRole("button", { name: "White", exact: true }).click();
  await page.locator("#brush-size").evaluate((element) => {
    element.value = "14";
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
  assert.equal(await page.locator("#brush-size-value").textContent(), "14 px");
  await draw(110);
  const beforeErase = await paintedPixels();
  await page.getByRole("button", { name: "Eraser (E)" }).click();
  await draw(110);
  assert.ok(await paintedPixels() < beforeErase);

  await page.locator("#clear-button").click();
  assert.equal(await page.locator("#clear-dialog").evaluate((dialog) => dialog.open), true);
  await page.getByRole("button", { name: "Keep drawing" }).click();
  assert.equal(await page.locator("#canvas-stage").evaluate((element) => element.classList.contains("has-drawing")), true);
  await page.locator("#clear-button").click();
  await page.getByRole("button", { name: "Clear canvas", exact: true }).last().click();
  assert.equal(await page.locator("#canvas-stage").evaluate((element) => element.classList.contains("has-drawing")), false);

  await page.getByRole("button", { name: "Spectrum red" }).click();
  await draw();
  const downloadPromise = page.waitForEvent("download");
  await page.locator("#save-button").click();
  const download = await downloadPromise;
  assert.match(download.suggestedFilename(), /^spectrum-air-drawing-\d{4}-\d{2}-\d{2}\.png$/);

  await page.locator("#camera-toggle").click();
  await page.waitForFunction(() => document.querySelector("#camera-toggle span")?.textContent === "Disable camera", null, { timeout: 60000 });
  assert.equal(await page.locator("#camera-preview").evaluate((element) => element.classList.contains("is-live")), true);
  assert.equal(await page.locator("#camera-error").isVisible(), false);
  await page.waitForFunction(() => ["READY", "LIVE", "DRAWING"].includes(document.querySelector("#camera-status-badge")?.textContent), null, { timeout: 30000 });
  await page.screenshot({ path: resolve(artifacts, "studio-camera.png"), fullPage: true });
  await page.keyboard.press("Space");
  await page.waitForFunction(() => document.querySelector("#camera-status-badge")?.textContent === "PAUSED");
  await page.keyboard.press("Space");
  await page.locator("#camera-toggle").click();
  assert.equal(await page.locator("#camera-toggle span").textContent(), "Enable camera");
  assert.equal(await page.locator("#webcam").evaluate((video) => video.srcObject === null), true);

  const gestureTest = await page.evaluate(async () => {
    const { HandTracker } = await import("/src/tracking.js");
    const updates = [];
    const instance = new HandTracker(document.createElement("video"), document.createElement("canvas"), (update) => updates.push(update), () => {});
    const landmarks = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.65, z: 0 }));
    landmarks[0] = { x: 0.5, y: 0.8, z: 0 };
    landmarks[9] = { x: 0.5, y: 0.6, z: 0 };
    landmarks[4] = { x: 0.42, y: 0.42, z: 0 };
    landmarks[8] = { x: 0.4, y: 0.4, z: 0 };
    instance.processHand(landmarks);
    const pinch = updates.at(-1);
    for (const tip of [8, 12, 16, 20]) landmarks[tip] = { x: 0.5, y: 0.25, z: 0 };
    landmarks[4] = { x: 0.4, y: 0.45, z: 0 };
    instance.processHand(landmarks);
    const open = updates.at(-1);
    instance.destroy();
    return { pinch, open };
  });
  assert.equal(gestureTest.pinch.drawing, true);
  assert.ok(gestureTest.pinch.x > 0.5 && gestureTest.pinch.x < 0.7);
  assert.equal(gestureTest.open.drawing, false);
  assert.equal(gestureTest.open.gesture, "pause");

  await page.locator("#home-button").click();
  await page.waitForFunction(() => document.body.dataset.view === "welcome");
  await page.waitForTimeout(650);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(250);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await page.screenshot({ path: resolve(artifacts, "welcome-mobile.png"), fullPage: true });
  await page.getByRole("button", { name: "Start Drawing" }).click();
  await page.waitForFunction(() => document.body.dataset.view === "studio");
  await page.waitForTimeout(650);
  assert.equal(await page.evaluate(() => window.scrollY), 0);
  const mobileStage = await page.locator("#canvas-stage").boundingBox();
  const mobileToolbar = await page.locator(".canvas-toolbar").boundingBox();
  assert.ok(mobileStage.y >= 0 && mobileStage.y + mobileStage.height <= 845);
  assert.ok(mobileToolbar.x >= mobileStage.x - 1 && mobileToolbar.x + mobileToolbar.width <= mobileStage.x + mobileStage.width + 1);
  assert.ok(mobileToolbar.y + mobileToolbar.height <= mobileStage.y + mobileStage.height);
  assert.equal(await page.locator("#camera-mobile-toggle").isVisible(), true);
  await page.locator("#camera-mobile-toggle").click();
  assert.equal(await page.locator("#camera-panel").evaluate((element) => element.classList.contains("open")), true);
  assert.equal(await page.locator("#camera-backdrop").isVisible(), true);
  await page.waitForTimeout(400);
  await page.screenshot({ path: resolve(artifacts, "studio-mobile.png"), fullPage: true });
  await page.locator("#close-camera-mobile").click();
  assert.equal(await page.locator("#camera-panel").evaluate((element) => element.classList.contains("open")), false);

  await page.setViewportSize({ width: 1366, height: 768 });
  await page.waitForTimeout(250);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await page.screenshot({ path: resolve(artifacts, "studio-laptop.png"), fullPage: true });

  // Validate the bundled reference artwork and play every challenge in all levels.
  const referenceResponse = await page.request.get(`${url}/references/challenge-art.svg`);
  assert.equal(referenceResponse.status(), 200);
  const referenceSvg = await referenceResponse.text();
  const referenceIds = [...referenceSvg.matchAll(/<symbol id="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(referenceIds.length, 25);
  assert.equal(new Set(referenceIds).size, 25);

  const challengeLevels = [
    { level: "easy", count: 10, seconds: 60 },
    { level: "medium", count: 10, seconds: 120 },
    { level: "hard", count: 5, seconds: 180 },
  ];
  for (const { level, count, seconds } of challengeLevels) {
    if (await page.locator("body").getAttribute("data-view") === "studio") {
      await page.locator("#home-button").click();
    }
    await page.waitForFunction(() => document.body.dataset.view === "welcome");
    await page.getByRole("button", { name: "Start Drawing" }).click();
    await page.locator("#challenge-player-name").fill(`Test ${level}`);
    await page.locator("#challenge-difficulty").selectOption(level);
    assert.equal(await page.locator("#challenge-rules-count").textContent(), `${count} challenges`);
    assert.equal(await page.locator("#challenge-rules-time").textContent(), `${seconds / 60} min each`);
    await page.locator("#challenge-start").click();
    await page.waitForFunction(() => document.body.dataset.view === "studio");
    await page.waitForFunction(() => !document.querySelector("#camera-setup-status").hidden, null, { timeout: 60000 });
    await page.locator("#start-game-after-camera").click();
    await page.waitForFunction(() => !document.querySelector("#challenge-reference").hidden);
    assert.equal(await page.locator("#challenge-submit").isVisible(), true);
    assert.equal(await page.locator("#challenge-reference").evaluate((element) => element.parentElement.id), "camera-panel");
    const challengeGeometry = await page.evaluate(() => {
      const canvas = document.querySelector("#drawing-canvas").getBoundingClientRect();
      const submit = document.querySelector("#challenge-submit").getBoundingClientRect();
      const camera = document.querySelector("#camera-preview").getBoundingClientRect();
      const reference = document.querySelector("#challenge-reference").getBoundingClientRect();
      return { canvas: { x: canvas.x, y: canvas.y, width: canvas.width, height: canvas.height },
        submit: { y: submit.y, height: submit.height }, camera: { x: camera.x, y: camera.y, width: camera.width },
        reference: { x: reference.x, y: reference.y, width: reference.width, height: reference.height } };
    });
    assert.ok(challengeGeometry.canvas.width > challengeGeometry.camera.width * 1.5, "Drawing canvas must be the dominant left section.");
    assert.ok(challengeGeometry.submit.y >= challengeGeometry.canvas.y + challengeGeometry.canvas.height - 2, "Submit must sit below, not over, the canvas.");
    assert.ok(challengeGeometry.reference.y > challengeGeometry.camera.y, "Reference image must sit below the live camera.");

    const seenReferences = new Set();
    for (let index = 0; index < count; index += 1) {
      const reference = await page.locator("#challenge-reference-use").getAttribute("href");
      const artId = reference.split("#").at(-1);
      assert.ok(referenceIds.includes(artId), `Unknown reference illustration: ${artId}`);
      assert.equal(seenReferences.has(artId), false, `Repeated challenge reference: ${artId}`);
      seenReferences.add(artId);
      assert.equal(await page.locator("#challenge-reference").isVisible(), true);
      await page.waitForFunction(() => {
        const element = document.querySelector("#challenge-reference-art use");
        const box = element?.getBBox();
        return box && box.width > 0 && box.height > 0;
      }, null, { timeout: 10000 });

      if (index === 0) {
        // Exercise the countdown's automatic-submit path without waiting real time.
        await page.clock.install({ time: new Date() });
        await page.clock.fastForward((seconds + 1) * 1000);
        await page.clock.fastForward(500);
        await page.waitForFunction(() => document.querySelector("#challenge-progress").textContent.includes("2 /") || document.querySelector("#challenge-result-dialog").open);
        await page.clock.uninstall();
      } else {
        // The competitive round intentionally ignores pointer drawing; with a
        // fake webcam (no real hand landmarks), submit an empty round.
        const box = await page.locator("#drawing-canvas").boundingBox();
        await page.mouse.move(box.x + box.width * 0.24, box.y + box.height * 0.32);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width * 0.62, box.y + box.height * 0.68, { steps: 8 });
        await page.mouse.up();
        assert.equal(await page.locator("#canvas-stage").evaluate((element) => element.classList.contains("has-drawing")), false);
        await page.locator("#challenge-submit").click();
        if (index < count - 1) {
          await page.waitForFunction((previous) => document.querySelector("#challenge-progress").textContent !== previous, await page.locator("#challenge-progress").textContent());
        }
      }
    }
    assert.equal(seenReferences.size, count);
    await page.waitForFunction(() => document.querySelector("#challenge-result-dialog").open);
    assert.equal(await page.locator("#challenge-result-score").textContent(), `0 / ${count * 100}`);
    assert.equal(await page.locator("#challenge-result-detail").textContent(), `${level[0].toUpperCase() + level.slice(1)} level · ${count} drawings completed`);
    await page.locator("#challenge-result-close").click();
    await page.waitForFunction(() => document.body.dataset.view === "welcome");
  }

  assert.deepEqual(errors, [], `Browser errors: ${errors.join("\n")}`);
  console.log("PASS: original studio flows, all 25 reference illustrations, randomized non-repeating challenge progression, per-level timers, manual/automatic submission, final scoring, and responsive layouts.");
  console.log(`Screenshots: ${artifacts}`);
} catch (error) {
  if (page) await page.screenshot({ path: resolve(artifacts, "failure.png"), fullPage: true }).catch(() => {});
  console.error(error);
  if (errors.length) console.error("Browser errors:", errors);
  process.exitCode = 1;
} finally {
  await browser?.close();
  await server.close();
}
