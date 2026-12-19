// Audio reading player: a quiet "Listen" line that opens play/pause, a progress bar and time left.

function formatTime(seconds) {
  const s = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function minutesLabel(seconds) {
  return Math.max(1, Math.ceil((Number(seconds) || 0) / 60));
}

function duckedVolume(volume, ducked) {
  return ducked ? volume / 3 : volume;
}

if (typeof module !== "undefined") module.exports = { formatTime, minutesLabel, duckedVolume };

(function () {
  if (typeof document === "undefined") return;
  const root = document.querySelector(".reading-player");
  if (!root) return;
  const open = root.querySelector(".reading-open");
  const controls = root.querySelector(".reading-controls");
  const toggle = root.querySelector(".reading-toggle");
  const seek = root.querySelector(".reading-seek");
  const left = root.querySelector(".reading-left");
  const status = root.querySelector('[role="status"]');
  const audio = root.querySelector("audio");
  const total = Number(root.dataset.seconds) || 0;

  const duck = (on) => document.dispatchEvent(new CustomEvent("teddywrites:duck", { detail: { on } }));
  const duration = () => (Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : total);
  const render = () => {
    const playing = !audio.paused;
    const label = playing ? "Pause reading" : "Play reading";
    toggle.setAttribute("aria-label", label);
    toggle.title = label;
    toggle.setAttribute("aria-pressed", String(playing));
    root.classList.toggle("is-playing", playing);
    const d = duration();
    if (!seek.matches(":active")) seek.value = d ? String(Math.round((audio.currentTime / d) * 1000)) : "0";
    seek.setAttribute("aria-valuetext", `${formatTime(audio.currentTime)} of ${formatTime(d)}`);
    left.textContent = `−${formatTime(d - audio.currentTime)}`;
  };

  open.addEventListener("click", () => {
    const opening = controls.hidden;
    controls.hidden = !opening;
    open.setAttribute("aria-expanded", String(opening));
    if (opening) {
      audio.preload = "metadata";
      toggle.focus();
    }
    render();
  });
  toggle.addEventListener("click", async () => {
    if (!audio.paused) { audio.pause(); return; }
    try {
      await audio.play();
      status.textContent = "";
    } catch (error) {
      if (error.name !== "AbortError") status.textContent = "The reading could not load. Try again.";
    }
  });
  seek.addEventListener("input", () => {
    const d = duration();
    if (d) audio.currentTime = (Number(seek.value) / 1000) * d;
    render();
  });
  audio.addEventListener("play", () => { duck(true); render(); });
  audio.addEventListener("pause", () => { duck(false); render(); });
  audio.addEventListener("ended", () => { duck(false); render(); });
  audio.addEventListener("timeupdate", render);
  audio.addEventListener("loadedmetadata", render);
  audio.addEventListener("error", () => { status.textContent = "The reading is unavailable right now."; duck(false); render(); });
  window.addEventListener("pagehide", () => audio.pause());
  render();
})();
