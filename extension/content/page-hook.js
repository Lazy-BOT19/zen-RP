(function () {
  'use strict';
  if (window.__zenRpPageHookInstalled) return;
  window.__zenRpPageHookInstalled = true;

  const CHANNEL = '__ZEN_RP_MEDIA_SESSION__';

  function serializeArtwork(artworkList) {
    if (!artworkList || !artworkList.length) return [];
    const items = [];
    for (let i = 0; i < artworkList.length; i++) {
      const item = artworkList[i];
      if (!item || !item.src) continue;
      items.push({
        src: String(item.src),
        sizes: item.sizes ? String(item.sizes) : '',
        type: item.type ? String(item.type) : '',
      });
    }
    return items;
  }

  function serializeMetadata(meta) {
    if (!meta) return null;
    return {
      title: meta.title ? String(meta.title) : '',
      artist: meta.artist ? String(meta.artist) : '',
      album: meta.album ? String(meta.album) : '',
      artwork: serializeArtwork(meta.artwork),
    };
  }

  function emit(kind, payload) {
    try {
      window.postMessage(
        {
          channel: CHANNEL,
          kind,
          payload,
          timestamp: Date.now(),
        },
        '*'
      );
    } catch {
      // Ignore postMessage failures in sandboxed frames
    }
  }

  try {
    const msProto = window.MediaSession && window.MediaSession.prototype;
    if (!msProto) return;

    // Hook MediaSession.prototype.metadata setter
    const metaDesc = Object.getOwnPropertyDescriptor(msProto, 'metadata');
    if (metaDesc && metaDesc.set && metaDesc.configurable) {
      Object.defineProperty(msProto, 'metadata', {
        configurable: true,
        enumerable: metaDesc.enumerable,
        get: metaDesc.get,
        set(value) {
          metaDesc.set.call(this, value);
          emit('metadata', serializeMetadata(value));
        },
      });
    }

    // Hook MediaSession.prototype.playbackState setter
    const stateDesc = Object.getOwnPropertyDescriptor(msProto, 'playbackState');
    if (stateDesc && stateDesc.set && stateDesc.configurable) {
      Object.defineProperty(msProto, 'playbackState', {
        configurable: true,
        enumerable: stateDesc.enumerable,
        get: stateDesc.get,
        set(value) {
          stateDesc.set.call(this, value);
          emit('playbackState', String(value || 'none'));
        },
      });
    }

    // Hook MediaSession.prototype.setPositionState
    if (typeof msProto.setPositionState === 'function') {
      const origSetPos = msProto.setPositionState;
      msProto.setPositionState = function (state) {
        const result = origSetPos.apply(this, arguments);
        if (state && typeof state === 'object') {
          emit('positionState', {
            duration: typeof state.duration === 'number' ? state.duration : null,
            playbackRate: typeof state.playbackRate === 'number' ? state.playbackRate : 1,
            position: typeof state.position === 'number' ? state.position : 0,
            updatedAt: Date.now(),
          });
        } else {
          emit('positionState', null);
        }
        return result;
      };
    }

    // Emit any already-populated MediaSession state
    if (navigator.mediaSession) {
      if (navigator.mediaSession.metadata) {
        emit('metadata', serializeMetadata(navigator.mediaSession.metadata));
      }
      if (navigator.mediaSession.playbackState) {
        emit('playbackState', String(navigator.mediaSession.playbackState));
      }
    }
  } catch {
    // Never break host pages
  }
})();
