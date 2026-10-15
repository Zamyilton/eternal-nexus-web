// Real headless Chromium smoke for the public landing page.
// Runs on the built Next app, not a mocked React component.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { chromium } from "playwright-core";

const PORT = 3100, origin = `http://127.0.0.1:${PORT}`;
const executablePath = ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium"]
  .find(existsSync);
assert.ok(executablePath, "Browser runner must include Chrome or Chromium");
const server = spawn("npm", ["run", "start", "-w", "@eternal-nexus/web", "--", "-p", String(PORT)], {
  stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32",
  env: { ...process.env, NODE_ENV: "production" },
});
let output = "";
for (const stream of [server.stdout, server.stderr]) stream?.on("data", c => { output += c.toString().slice(0, 800); });
async function up() {
  const until = Date.now() + 45_000;
  while (Date.now() < until) {
    if (server.exitCode !== null) break;
    try { if ((await fetch(origin)).ok) return; } catch {}
    await new Promise(resolve => setTimeout(resolve, 300));
  }
  throw Error("Next web server could not boot: " + output.slice(-1400));
}
let browser;
try {
  await up();
  browser = await chromium.launch({ executablePath, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--autoplay-policy=user-gesture-required"] });
  // Website and account game shell must deliver real documents.
  for (const { name, viewport, isMobile } of [
    { name: "desktop", viewport: { width: 1365, height: 768 }, isMobile: false },
    { name: "phone", viewport: { width: 390, height: 844 }, isMobile: true },
  ]) {
    const page = await browser.newPage({ viewport, isMobile, hasTouch: isMobile });
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.addInitScript(() => {
      const RealAudio = window.Audio;
      window.__musicElements = [];
      function TrackedAudio(...args) {
        const item = new RealAudio(...args);
        window.__musicElements.push(item);
        return item;
      }
      TrackedAudio.prototype = RealAudio.prototype;
      window.Audio = TrackedAudio;
    });
    const response = await page.goto(origin, { waitUntil: "domcontentloaded", timeout: 30000 });
    assert.equal(response?.status(), 200, `${name}: website loads`);
    const toggle = page.locator(".site-sound-toggle");
    await toggle.waitFor({ state: "visible", timeout: 15000 });
    const box = await toggle.boundingBox();
    assert.ok(box && box.x < viewport.width / 2, `${name}: toggle anchored on LEFT side`);
    const active = await toggle.textContent();
    assert.match(active ?? "", /Music on/, `${name}: default music enabled`);
    await toggle.click(); // first gesture, mutes before playback
    assert.match(await toggle.textContent() ?? "", /Music off/, `${name}: click mutes`);
    await page.reload({ waitUntil: "domcontentloaded" });
    await toggle.waitFor();
    // SSR initially renders the default button; account/localStorage preference
    // is restored in a client effect after hydration, especially on phones.
    await page.waitForFunction(
      () => document.querySelector(".site-sound-toggle")?.textContent?.includes("Music off"),
      null, { timeout: 10000 },
    );
    assert.match(await toggle.textContent() ?? "", /Music off/, `${name}: mute persisted after reload`);
    await toggle.click();
    assert.match(await toggle.textContent() ?? "", /Music on/, `${name}: unmute works`);
    await page.waitForFunction(() => window.__musicElements.some(e => e.src.includes("eternal-nexus-main-theme.mp3")), { timeout: 8000 });
    const music = await page.evaluate(() => window.__musicElements.filter(e => e.src.includes("eternal-nexus-main-theme.mp3")).map(e => ({ src: e.src, preload: e.preload })));
    assert.ok(music.length > 0, `${name}: real score assigned to audio element on gesture`);
    assert.equal(music[0].preload, "auto", `${name}: website score can prebuffer`);
    const head = await page.request.head(origin + "/audio/pixabay/eternal-nexus-main-theme.mp3");
    assert.equal(head.status(), 200, `${name}: real main theme is served`);
    assert.match(head.headers()["content-type"] ?? "", /audio|mpeg|octet-stream/i, `${name}: MP3 MIME`);
    if (!isMobile) {
      // Decode the actual uploaded recordings in Chromium's audio engine.
      // This verifies formats, delivery, duration and measured signal energy,
      // but it cannot replace listening on Safari / real speakers.
      const recordingStats = await page.evaluate(async () => {
        const clips = [
          "thunder-clap1.mp3", "thunder2.mp3",
          "dragon-roar-long.mp3", "dragon-wings-flapping.mp3",
          "dragon-roar.mp3", "skeleton1.mp3",
        ];
        const ctx = new AudioContext();
        const results = [];
        for (const filename of clips) {
          const response = await fetch("/audio/pixabay/" + filename);
          if (!response.ok) throw Error(filename + " missing: " + response.status);
          const decoded = await ctx.decodeAudioData(await response.arrayBuffer());
          let total = 0, count = 0, peak = 0;
          const channel = decoded.getChannelData(0);
          for (let j = 0; j < channel.length; j += 53) {
            const val = Math.abs(channel[j]);
            peak = Math.max(peak, val);
            total += val * val;
            count++;
          }
          results.push({ file: filename, seconds: decoded.duration, peak, rms: Math.sqrt(total / Math.max(1, count)) });
        }
        await ctx.close();
        return results;
      });
      for (const result of recordingStats) {
        assert.ok(result.seconds > 0.1 && result.peak > 0.002, `${result.file}: decode yields audible content`);
        console.log(`AUDIO ${result.file} duration=${result.seconds.toFixed(1)}s peak=${result.peak.toFixed(3)} RMS=${result.rms.toFixed(4)}`);
      }
    }
    assert.deepEqual(errors, [], `${name}: no uncaught client exceptions`);
    console.log(`PASS ${name}: website, music first-gesture, persisted toggle, preload, actual MP3 URL`);
    await page.close();
  }
} finally {
  await browser?.close();
  // npm starts a child next-server. Killing npm alone leaves its child and
  // inherited stdout pipes alive, hanging a successful browser smoke run.
  if (server.pid && process.platform !== "win32") {
    try { process.kill(-server.pid, "SIGTERM"); } catch { /* Already closed. */ }
  } else server.kill("SIGTERM");
}
