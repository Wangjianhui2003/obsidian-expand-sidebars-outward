// Run only in a fresh, isolated test vault created below. No user vault is opened.
const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { once } = require("node:events");
const assert = require("node:assert/strict");

async function run() {
  const executable = process.env.OBSIDIAN_BIN;
  assert(executable, "Set OBSIDIAN_BIN to the Obsidian executable");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "expand-sidebars-outward-"));
  const profile = path.join(dir, "profile");
  const vault = path.join(dir, "vault");
  const config = path.join(vault, ".obsidian");
  const dest = path.join(config, "plugins", "expand-sidebars-outward");
  fs.mkdirSync(dest, { recursive: true });
  fs.mkdirSync(profile);
  for (const file of ["manifest.json", "main.js", "styles.css"]) {
    fs.copyFileSync(path.join(__dirname, "..", file), path.join(dest, file));
  }
  fs.writeFileSync(
    path.join(profile, "obsidian.json"),
    JSON.stringify({
      updateDisabled: true,
      vaults: { aa11bb22cc33dd44: { path: vault, ts: Date.now(), open: true } },
    }),
  );
  fs.writeFileSync(path.join(vault, "Test.md"), "# Test\n\nA line of text in the editor.\n");
  fs.writeFileSync(path.join(config, "community-plugins.json"), '["expand-sidebars-outward"]');
  const child = spawn(
    executable,
    [
      "--user-data-dir=" + profile,
      "--remote-debugging-port=0",
      "--ozone-platform=headless",
      "--screen-info={1920x1080}",
      "--disable-gpu",
      ...process.argv.slice(2),
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  let browser;
  try {
    const endpoint = await new Promise((resolve, reject) => {
      child.on("error", reject);
      child.once("exit", () => reject(Error("Obsidian exited before startup")));
      child.stderr.on("data", (data) => {
        const match = data.toString().match(/DevTools listening on (ws:\/\/\S+)/);
        if (match) resolve(match[1]);
      });
      setTimeout(() => reject(Error("Startup timeout")), 15000).unref();
    });
    browser = await chromium.connectOverCDP(endpoint);
    const ctx = browser.contexts()[0];
    const page = ctx.pages()[0] ?? (await ctx.waitForEvent("page"));
    await page.waitForFunction(() => window.app?.workspace?.layoutReady);
    assert.equal(await page.evaluate(() => app.vault.adapter.getBasePath()), vault);
    const trust = page.getByText("Trust author and enable plugins", { exact: true });
    if (!(await page.evaluate(() => !!app.plugins.plugins["expand-sidebars-outward"]))) {
      await trust.click({ timeout: 6000 });
    }
    await page.waitForFunction(() => app.plugins.plugins["expand-sidebars-outward"]?.root);
    // Exercise the same startup path used after installing and restarting.
    await page.reload();
    await page.waitForFunction(
      () => window.app?.workspace?.layoutReady && app.plugins.plugins["expand-sidebars-outward"]?.root,
    );
    await page.waitForTimeout(1000);
    await test(page);
  } finally {
    await browser?.close();
    if (child.pid && child.exitCode === null && child.signalCode === null) {
      const exit = once(child, "exit");
      child.kill();
      await exit;
    }
    // Electron helpers may still hold profile files briefly on Windows.
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 6, retryDelay: 100 });
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

async function test(p) {
  const pause = (ms = 180) => p.waitForTimeout(ms);
  await p.evaluate(async () => {
    const { workspace: w } = app;
    const { remote, webFrame } = require("electron");
    const win = remote.getCurrentWindow();
    window.test = {
      win,
      webFrame,
      l: w.leftSplit,
      r: w.rightSplit,
      root: w.rootSplit.containerEl,
    };
    if (!app.plugins.plugins["expand-sidebars-outward"]) throw Error("Plugin failed to load");
    await w.getLeaf().openFile(app.vault.getAbstractFileByPath("Test.md"));
    w.leftSplit.collapse();
    w.rightSplit.collapse();
  });
  await pause(450);
  const place = async (x, width) => {
    await p.evaluate(
      ([x, width]) => test.win.setBounds({ x, width, y: 120, height: 740 }),
      [x, width],
    );
    await pause();
  };
  const snap = async () =>
    p.evaluate(() => {
      const { win, root, l, r, webFrame } = test;
      const editor = root.getBoundingClientRect(),
        line = root.querySelector(".cm-line").getBoundingClientRect();
      const z = webFrame.getZoomFactor(),
        bounds = win.getBounds();
      return {
        x: bounds.x,
        w: bounds.width,
        editor: editor.width * z,
        doc: line.width * z,
        docX: bounds.x + line.left * z,
        left: l.collapsed,
        right: r.collapsed,
        locked: root.classList.contains("expand-sidebars-outward-resizing"),
      };
    });
  const stable = (prev, now, position = true) => {
    assert.equal(now.locked, false);
    for (const key of position ? ["editor", "doc", "docX"] : ["editor", "doc"])
      assert(Math.abs(prev[key] - now[key]) <= 1.5, JSON.stringify({ key, prev, now }));
  };
  const toggle = async (side, btn = false) => {
    const before = await snap();
    if (btn)
      await p
        .locator(".sidebar-toggle-button.mod-" + side + " .clickable-icon")
        .click({ timeout: 2000 });
    else {
      const accepted = await p.evaluate(
        (s) => app.commands.executeCommandById("app:toggle-" + s + "-sidebar"),
        side,
      );
      assert(accepted, side + " command unavailable");
    }
    await pause(350);
    const now = await snap();
    assert.notEqual(before[side], now[side], side + " did not toggle");
    return now;
  };
  await place(510, 900);
  const before = await snap();
  console.log("Start", before);
  await p.evaluate(() => {
    test.widths = [];
    test.observer = new ResizeObserver(() =>
      test.widths.push(test.root.getBoundingClientRect().width),
    );
    test.observer.observe(test.root);
    test.frames = [];
    test.dockObserver = new ResizeObserver(() => {
      const { win, root, l, r } = test;
      // ResizeObserver sees the layout before paint. Pair that layout with
      // the actual window origin after the queued move, before the next paint.
      const lineLeft = root.querySelector(".cm-line").getBoundingClientRect().left;
      const frame = {
        windowX: win.getBounds().x,
        left: l.containerEl.getBoundingClientRect().width,
        right: r.containerEl.getBoundingClientRect().width,
      };
      test.frames.push(frame);
      if (app.plugins.plugins["expand-sidebars-outward"].pendingMove) {
        requestAnimationFrame(() => {
          frame.x = win.getBounds().x + lineLeft;
        });
      } else {
        frame.x = frame.windowX + lineLeft;
      }
    });
    test.dockObserver.observe(test.l.containerEl);
    test.dockObserver.observe(test.r.containerEl);
  });
  for (const side of ["left", "right", "left", "right"]) {
    await p.evaluate(() => (test.frames = []));
    const now = await toggle(side, side === "left");
    console.log(side, now);
    stable(before, now);
    const frames = await p.evaluate(() => test.frames);
    assert(frames.some((f) => f[side] > 0 && f[side] < 300), "Missing native animation");
    assert(frames.every((f) => Math.abs(f.x - before.docX) <= 1.5), JSON.stringify(frames));
    if (process.platform === "win32" && side === "left") {
      const positions = new Set([before.x, now.x, ...frames.map((f) => f.windowX)]);
      assert.equal(positions.size, 2, "Window moved mid-animation");
    }
  }
  assert.deepEqual(await snap(), before);
  const widths = await p.evaluate(() => {
    test.observer.disconnect();
    test.dockObserver.disconnect();
    return test.widths;
  });
  console.log("Widths during toggles", widths);
  assert(widths.every((w) => Math.abs(w - before.editor) <= 1));
  await p.evaluate(async () => {
    test.l.expand();
    await new Promise((resolve) => setTimeout(resolve, 60));
    test.l.collapse();
  });
  await pause(350);
  assert.deepEqual(await snap(), before);
  console.log("PASS interrupted left toggle");
  await p.evaluate(() => {
    test.l.expand();
    test.r.expand();
  });
  await pause(350);
  const both = await snap();
  stable(before, both);
  assert(!both.left && !both.right);
  await p.evaluate(() => {
    test.l.collapse();
    test.r.collapse();
  });
  await pause(350);
  assert.deepEqual(await snap(), before);
  console.log("PASS simultaneous toggles");
  const area = await p.evaluate(() =>
    require("electron").remote.screen.getDisplayMatching(test.win.getBounds()).workArea
  );
  for (const [x, w, side] of [
    [area.x + 20, 900, "left"],
    [area.x + area.width - 920, 900, "right"],
    [area.x + 30, area.width - 120, "left"],
  ]) {
    await place(x, w);
    const initial = await snap();
    const expanded = await toggle(side);
    console.log("Edge", initial.x, expanded.x, expanded.w);
    if (w === 900) stable(initial, expanded, false);
    assert(expanded.x >= area.x && expanded.x + expanded.w <= area.x + area.width);
    assert.deepEqual(await toggle(side), initial);
  }
  console.log("PASS edge and limited space");
  await place(510, 900);
  await p.evaluate(() => test.webFrame.setZoomFactor(1.25));
  await pause(350);
  const zoomBase = await snap();
  const zoomed = await toggle("left");
  console.log("Zoom", zoomBase, zoomed);
  stable(zoomBase, zoomed);
  stable(zoomBase, await toggle("left"));
  await p.evaluate(() => test.webFrame.setZoomFactor(1));
  await pause(350);
  console.log("PASS zoom");
  await toggle("left");
  const handle = p.locator(".mod-left-split > .workspace-leaf-resize-handle");
  const box = await handle.boundingBox();
  await p.mouse.move(box.x + box.width / 2, box.y + 200);
  await p.mouse.down();
  await p.mouse.move(box.x + box.width / 2 + 75, box.y + 200, { steps: 10 });
  await p.mouse.up();
  await pause();
  const dragged = await snap();
  console.log("Dragged", dragged);
  assert.equal(dragged.w, 1200);
  assert(dragged.editor < before.editor - 50);
  stable(dragged, await toggle("left"));
  stable(dragged, await toggle("left"));
  await toggle("left");
  console.log("PASS custom width");
  await p.evaluate(() => test.win.maximize());
  await pause(450);
  assert(await p.evaluate(() => test.win.isMaximized()));
  const max = await snap(),
    expandedMax = await toggle("right");
  assert.equal(expandedMax.w, max.w);
  assert(expandedMax.editor < max.editor - 100);
  await toggle("right");
  await p.evaluate(() => test.win.unmaximize());
  await pause(450);
  console.log("PASS maximized");
  await p.evaluate(() => document.documentElement.requestFullscreen());
  await pause(450);
  assert(await p.evaluate(() => !!document.fullscreenElement));
  const full = await snap();
  const expandedFull = await toggle("left");
  assert.equal(full.w, expandedFull.w);
  assert(expandedFull.editor < full.editor - 100);
  await toggle("left");
  await p.evaluate(() => document.exitFullscreen());
  await pause(450);
  console.log("PASS document fullscreen");
  if (process.platform === "win32") {
    await place(510, 900);
    const queued = await p.evaluate(async () => {
      const plugin = app.plugins.plugins["expand-sidebars-outward"];
      test.l.expand();
      await Promise.resolve();
      const pending = !!plugin.pendingMove;
      test.win.setBounds({ ...test.win.getBounds(), x: 530 });
      return pending;
    });
    assert(queued, "Expected a deferred left-edge move");
    await pause(350);
    const manual = await snap();
    assert.equal(manual.x, 530);
    assert.equal(manual.w, 900);
    assert.equal(manual.locked, false);
    console.log("PASS manual move supersedes queued resize");
    await toggle("left");
    await place(510, 900);
    await p.evaluate(async () => {
      test.l.expand();
      await Promise.resolve();
      await app.plugins.disablePlugin("expand-sidebars-outward");
    });
    await pause(350);
    const unloaded = await snap();
    assert.equal(unloaded.x, 510);
    assert.equal(unloaded.w, 900);
    assert.equal(unloaded.locked, false);
    await toggle("left");
    console.log("PASS unload cancels queued resize");
  } else {
    await p.evaluate(() => app.plugins.disablePlugin("expand-sidebars-outward"));
  }
  await pause();
  const prev = await snap();
  const after = await toggle("left");
  assert.equal(after.w, prev.w);
  assert(after.editor < prev.editor - 100);
  console.log("PASS unload");
}
