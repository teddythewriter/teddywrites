(() => {
  const player = document.querySelector('.ambient-player');
  if (!player) return;
  const audio = player.querySelector('audio');
  const button = player.querySelector('button');
  const volume = player.querySelector('input');
  const status = player.querySelector('[role="status"]');
  const level = player.querySelector('.ambient-level');
  const key = 'teddywrites-rain';
  let wanted = false;
  // The reader's own volume. While an audio reading plays, the rain sits at a third of it.
  let userVolume = .2;
  let ducked = false;
  const apply = () => { audio.volume = ducked ? userVolume / 3 : userVolume; };
  let saved = {};
  try { saved = JSON.parse(sessionStorage.getItem(key)) || {}; } catch (_) {}
  userVolume = Number.isFinite(saved.volume) ? Math.max(0, Math.min(1, saved.volume)) : .2;
  apply();
  volume.value = Math.round(userVolume * 100);
  const persist = () => {
    try { sessionStorage.setItem(key, JSON.stringify({ playing: wanted, volume: userVolume })); } catch (_) {}
  };
  const render = () => {
    const muted = Number(volume.value) === 0;
    volume.setAttribute('aria-valuetext', muted ? 'muted' : `${volume.value} percent`);
    level.textContent = muted ? 'muted' : `${volume.value}%`;
    player.classList.toggle('is-muted', muted);
    const label = audio.paused ? 'Play rain' : muted ? 'Pause rain (muted)' : 'Pause rain';
    button.setAttribute('aria-label', label);
    button.title = label;
    button.setAttribute('aria-pressed', String(!audio.paused));
    player.classList.toggle('is-playing', !audio.paused);
  };
  const play = async () => {
    try {
      await audio.play();
      if (!wanted || document.hidden) audio.pause();
      status.textContent = '';
    } catch (error) {
      if (error.name !== 'AbortError') {
        status.textContent = error.name === 'NotAllowedError' ? 'Press Play rain to resume.' : 'Rain could not load. Press Play rain to retry.';
      }
    }
    render();
  };
  button.addEventListener('click', () => {
    wanted = audio.paused;
    if (wanted) play(); else audio.pause();
    persist();
  });
  volume.addEventListener('input', () => {
    userVolume = Number(volume.value) / 100;
    apply();
    render();
    persist();
  });
  document.addEventListener('teddywrites:duck', event => { ducked = Boolean(event.detail && event.detail.on); apply(); });
  audio.addEventListener('play', render);
  audio.addEventListener('pause', render);
  audio.addEventListener('error', () => { status.textContent = 'Rain is unavailable. Please try again later.'; render(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) audio.pause(); else if (wanted) play();
  });
  window.addEventListener('pagehide', () => { persist(); audio.pause(); });
  window.addEventListener('pageshow', event => { if (event.persisted && wanted && !document.hidden) play(); });
  player.hidden = false;
  render();
  // Resume only a previously opted-in session; never start for first-time visitors.
  wanted = saved.playing === true && !(navigator.connection && navigator.connection.saveData);
  if (wanted && !document.hidden) play();
})();
