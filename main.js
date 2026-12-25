"use strict";

const { Plugin, Notice } = require("obsidian");

// All native window coordinates are device-independent pixels. Retain the
// unclamped bounds so that opening a dock near an edge is reversible.
function planBounds(bounds, area, minimum, left, right, previous) {
  const base =
    previous && previous.target.x === bounds.x && previous.target.width === bounds.width
      ? previous.ideal
      : bounds;
  const ideal = { x: base.x - left, width: base.width + left + right };
  // Don't drag a window spanning multiple monitors onto a single display.
  const low = Math.min(bounds.x, area.x);
  const high = Math.max(bounds.x + bounds.width, area.x + area.width);
  const width = Math.max(minimum, Math.min(high - low, ideal.width));
  const x = Math.max(low, Math.min(high - width, ideal.x));
  return { ideal, target: { ...bounds, x, width } };
}

function dockWidth(dock) {
  return dock.containerEl.getBoundingClientRect().width;
}

function widthAnimation(dock) {
  return dock.containerEl.getAnimations().find(({ effect, playState }) =>
    playState === "running" &&
    effect?.target === dock.containerEl &&
    effect.getTiming().iterations === 1 &&
    effect.getKeyframes().some((frame) => "width" in frame)
  );
}

class ExpandSidebarsOutward extends Plugin {
  onload() {
    this.stopped = false;
    this.app.workspace.onLayoutReady(() => {
      if (this.stopped) return;
      try {
        const electron = require("electron");
        this.remote = electron.remote ?? require("@electron/remote");
        this.win = this.remote.getCurrentWindow();
        this.frame = electron.webFrame;
        this.windows = process.platform === "win32";
        this.bindLayout();
        this.registerEvent(this.app.workspace.on("layout-change", () => this.bindLayout()));
      } catch (error) {
        this.reportError(error);
      }
    });
  }

  bindLayout() {
    const { leftSplit, rightSplit, rootSplit } = this.app.workspace;
    if (
      this.docks &&
      this.docks[0] === leftSplit &&
      this.docks[1] === rightSplit &&
      this.root === rootSplit?.containerEl
    )
      return;
    this.disconnect();
    if (!leftSplit?.containerEl || !rightSplit?.containerEl || !rootSplit?.containerEl) return;

    this.docks = [leftSplit, rightSplit];
    this.root = rootSplit.containerEl;
    this.view = this.root.ownerDocument.defaultView;
    this.rememberLayout();

    // Observe native buttons, commands and programmatic toggles without
    // patching Obsidian's methods. Width-only changes (dragging) set a new baseline.
    this.mutations = new MutationObserver(() => this.checkDocks());
    this.sizes = new ResizeObserver(() => this.checkDocks());
    for (const dock of this.docks) {
      this.mutations.observe(dock.containerEl, {
        attributes: true,
        attributeFilter: ["class", "style"],
      });
      this.sizes.observe(dock.containerEl);
    }
    this.sizes.observe(this.root);
  }

  rememberLayout() {
    this.collapsed = this.docks.map((d) => d.collapsed);
    this.widths = this.docks.map(dockWidth);
    this.editorWidth = this.root.getBoundingClientRect().width;
  }

  checkDocks() {
    const changed = this.docks.map((d, i) => d.collapsed !== this.collapsed[i]);
    if (!this.motion && !changed.some(Boolean)) {
      this.rememberLayout();
      return;
    }
    try {
      const win = this.win;
      if (changed.some(Boolean)) {
        if (
          win.isDestroyed() ||
          win.isFullScreen() ||
          win.isMaximized() ||
          win.isMinimized() ||
          !win.isResizable() ||
          this.root.ownerDocument.fullscreenElement
        ) {
          this.previous = null;
          this.releaseWidth();
          return;
        }

        // A second toggle can arrive before the queued move. Its baseline
        // must include the space we've already reserved in the layout.
        if (this.pendingMove) this.commitMove();
        const bounds = win.getBounds();
        const sides = changed.map((toggle, i) => toggle || this.motion?.sides[i]);
        const motion = {
          bounds, sides,
          area: this.remote.screen.getDisplayMatching(bounds).workArea,
          minimum: win.getMinimumSize()[0],
          zoom: this.frame.getZoomFactor(),
        };
        const animations = this.docks.map((dock, i) => sides[i] && widthAnimation(dock));
        if (this.windows && sides[0]) {
          const last = animations[0]?.effect.getKeyframes().at(-1)?.width;
          motion.reserved = this.motion?.reserved ?? this.widths[0];
          motion.left = this.docks[0].collapsed ? motion.reserved :
            (last?.endsWith("px") ? parseFloat(last) : dockWidth(this.docks[0]));
        }
        this.holdWidth();
        this.motion = motion;
        // Also settle cancelled animations and ones whose final frame doesn't resize.
        Promise.allSettled(animations.filter(Boolean).map((a) => a.finished)).then(() => {
          if (this.motion !== motion) return;
          motion.settling = true;
          this.checkDocks();
          if (this.motion !== motion) return;
          this.motion = null;
          if (!this.pendingMove) this.waitForResize();
        });
      }

      // Closing docks are marked collapsed before their width reaches zero.
      // Follow the measured width before paint, rounding absolute values to
      // prevent drift at fractional zoom. Cache Electron queries per toggle.
      const { bounds, sides, area, minimum, zoom } = this.motion;
      const deltas = this.docks.map((dock, i) =>
        sides[i] ? Math.round(dockWidth(dock) * zoom) - Math.round(this.widths[i] * zoom) : 0
      );
      // Windows can present the old surface at the new x before Chromium
      // repaints. Reserve space once and let the native dock animate inside it.
      const motion = this.motion;
      if (motion.reserved !== undefined) {
        const width = dockWidth(this.docks[0]);
        const left = motion.settling ? width : motion.left;
        deltas[0] = Math.round(left * zoom) - Math.round(motion.reserved * zoom);
        motion.reserved = left;
        this.root.style.setProperty("--expand-sidebars-outward-gap", left - width + "px");
      }
      if (!deltas[0] && !deltas[1]) return;
      this.previous = planBounds(bounds, area, minimum, deltas[0], deltas[1], this.previous);
      const { target } = this.previous;
      if (target.x !== bounds.x || target.width !== bounds.width) {
        if (this.pendingMove) {
          this.pendingMove.target = target;
        } else if (motion.reserved !== undefined && target.x !== bounds.x && this.release) {
          this.queueMove(bounds, target);
        } else {
          win.setBounds(target, false);
        }
        this.motion.bounds = target;
      }
    } catch (error) {
      this.releaseWidth();
      this.previous = null;
      this.reportError(error);
    } finally {
      this.rememberLayout();
    }
  }

  // Move as close to paint as possible. Growing needs the wider viewport
  // before paint or the right side gets clipped. Shrinking can use the old
  // viewport to paint the narrower layout before moving the native window.
  queueMove(bounds, target) {
    const move = { bounds, target };
    this.pendingMove = move;
    // A toggle may itself run inside rAF. A fresh observer gets an initial
    // notification at layout even if the editor's locked width hasn't changed.
    move.observer = new ResizeObserver(() => {
      move.observer.disconnect();
      const apply = () => {
        if (this.pendingMove !== move) return;
        try {
          this.commitMove();
          if (!this.motion) this.waitForResize();
        } catch (error) {
          this.releaseWidth();
          this.previous = null;
          this.reportError(error);
        }
      };
      if (move.target.width < bounds.width) {
        move.timer = this.view.setTimeout(apply, 0);
      } else {
        apply();
      }
    });
    move.observer.observe(this.root);
  }

  cancelMove() {
    if (!this.pendingMove) return;
    this.pendingMove.observer.disconnect();
    this.view.clearTimeout(this.pendingMove.timer);
    this.pendingMove = null;
  }

  commitMove() {
    const { bounds, target } = this.pendingMove;
    this.cancelMove();
    const win = this.win;
    const current = win.getBounds();
    if (current.x !== bounds.x || current.y !== bounds.y ||
        current.width !== bounds.width || current.height !== bounds.height) {
      this.previous = null;
      this.releaseWidth();
      return;
    }
    win.setBounds(target, false);
  }

  waitForResize() {
    if (!this.release) return;
    this.view.addEventListener("resize", this.release, { once: true });
    this.timer = this.view.setTimeout(this.release, 80);
  }

  holdWidth() {
    this.releaseWidth();
    if (this.editorWidth <= 0) return;
    this.root.style.setProperty("--expand-sidebars-outward-width", this.editorWidth + "px");
    this.root.classList.add("expand-sidebars-outward-resizing");
    this.release = () => this.releaseWidth();
  }

  releaseWidth() {
    this.cancelMove();
    this.motion = null;
    if (!this.release) return;
    this.view.clearTimeout(this.timer);
    this.view.removeEventListener("resize", this.release);
    this.root.classList.remove("expand-sidebars-outward-resizing");
    this.root.style.removeProperty("--expand-sidebars-outward-width");
    this.root.style.removeProperty("--expand-sidebars-outward-gap");
    this.release = null;
  }

  reportError(error) {
    console.error("Expand Sidebars Outward", error);
    if (!this.warned)
      new Notice("Expand Sidebars Outward 无法调整当前窗口，请检查 Obsidian 桌面版及窗口管理器。");
    this.warned = true;
  }

  disconnect() {
    this.mutations?.disconnect();
    this.sizes?.disconnect();
    this.releaseWidth();
    this.docks = null;
    this.previous = null;
  }

  onunload() {
    this.stopped = true;
    this.disconnect();
  }
}

module.exports = ExpandSidebarsOutward;
