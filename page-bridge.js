// page-bridge.js — Runs in the page's own world (MAIN), where the player's
// methods can be called. Reads the state of the player at each media event and
// sends it to content.js (section 3). Decides nothing and saves nothing.
(() => {
  'use strict';

  // Mirrored in resume.js, which runs in the extension's world.
  const PLAYER_EVENT = 'yt-resume:player';
  const MEDIA_EVENTS = ['emptied', 'loadedmetadata', 'timeupdate', 'seeking', 'seeked', 'pause', 'ended'];

  let unreadableReported = false;

  function text(value) {
    return typeof value === 'string' && value !== '' ? value : null;
  }

  function readPlayback(player) {
    let data = null;
    let error = null;
    try {
      data = player.getVideoData();
    } catch (caught) {
      error = caught;
    }
    const playback = {
      videoId: text(data?.video_id),
      playbackId: text(data?.cpn),
      live: typeof data?.isLive === 'boolean' ? data.isLive : null
    };
    return { playback, error };
  }

  function relay(event) {
    const video = event.target;
    if (!(video instanceof HTMLVideoElement)) return;
    const player = video.closest('#movie_player');
    if (!player) return;

    const { playback, error } = readPlayback(player);
    if (event.type === 'loadedmetadata' && !unreadableReported
        && Object.values(playback).includes(null)) {
      unreadableReported = true;
      console.error('[yt-resume] Could not read the video from the YouTube player', error ?? playback);
    }
    document.dispatchEvent(new CustomEvent(PLAYER_EVENT, {
      detail: JSON.stringify({
        type: event.type,
        ...playback,
        ad: player.classList.contains('ad-showing'),
        position: video.currentTime,
        duration: Number.isFinite(video.duration) ? video.duration : null
      })
    }));
  }

  // Media events do not bubble, so they are taken in the capture phase.
  for (const type of MEDIA_EVENTS) document.addEventListener(type, relay, true);
})();
