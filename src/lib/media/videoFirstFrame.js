import { getStoredAdminToken } from '../nas4usbClient.js';
import { attachHlsPlayback } from './hlsPlayer.js';
import { buildMediaStreamUrl } from './streamUrl.js';

const LOAD_TIMEOUT_MS = 20000;

/**
 * @param {EventTarget} target
 * @param {string} eventName
 * @param {number} timeoutMs
 * @param {() => boolean} [isFailed]
 */
function waitForEvent(target, eventName, timeoutMs, isFailed) {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      cleanup();
      reject(new Error('영상 첫 화면을 불러오지 못했습니다.'));
    }, timeoutMs);
    const onEvent = () => {
      cleanup();
      resolve(undefined);
    };
    const onError = () => {
      cleanup();
      reject(new Error('영상 첫 화면을 불러오지 못했습니다.'));
    };
    const cleanup = () => {
      window.clearTimeout(timer);
      target.removeEventListener(eventName, onEvent);
      target.removeEventListener('error', onError);
    };
    if (isFailed?.()) {
      cleanup();
      reject(new Error('영상 첫 화면을 불러오지 못했습니다.'));
      return;
    }
    target.addEventListener(eventName, onEvent, { once: true });
    target.addEventListener('error', onError, { once: true });
  });
}

/**
 * @param {HTMLVideoElement} video
 */
async function ensureDecodedFrame(video) {
  if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
    await waitForEvent(video, 'loadeddata', LOAD_TIMEOUT_MS, () => Boolean(video.error));
  }
  const duration = Number(video.duration);
  const seekTo = Number.isFinite(duration) && duration > 0.25 ? Math.min(0.12, duration / 4) : 0;
  if (seekTo > 0 && Math.abs(video.currentTime - seekTo) > 0.01) {
    const seeked = waitForEvent(video, 'seeked', 8000, () => Boolean(video.error));
    video.currentTime = seekTo;
    await seeked;
  }
  if (!video.videoWidth || !video.videoHeight) {
    await video.play().catch(() => {});
    video.pause();
  }
  if (!video.videoWidth || !video.videoHeight) {
    throw new Error('영상 첫 화면을 표시할 수 없습니다.');
  }
}

/**
 * @param {HTMLVideoElement} video
 * @returns {Promise<string>}
 */
async function frameObjectUrl(video) {
  await ensureDecodedFrame(video);
  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('영상 첫 화면을 표시할 수 없습니다.');
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob((next) => {
      if (next) resolve(next);
      else reject(new Error('영상 첫 화면을 표시할 수 없습니다.'));
    }, 'image/jpeg', 0.86);
  });
  return URL.createObjectURL(blob);
}

/**
 * @param {string} relativePath
 */
async function preparePreview(relativePath) {
  const url = new URL(buildMediaStreamUrl(relativePath, { preview: true }), window.location.origin);
  url.searchParams.set('prepare', '1');
  const headers = {};
  const adminToken = getStoredAdminToken();
  if (adminToken) headers['X-Admin-Token'] = adminToken;
  const response = await fetch(`${url.pathname}${url.search}`, { headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = typeof data.error === 'string' && data.error.trim() ? data.error.trim() : '';
    throw new Error(message || '영상 첫 화면을 불러오지 못했습니다.');
  }
  return data;
}

/**
 * First video frame as an object URL for the explorer preview pane.
 *
 * @param {string} relativePath
 * @returns {Promise<{ url: string, revoke: () => void }>}
 */
export async function resolveVideoFirstFrame(relativePath) {
  const video = document.createElement('video');
  video.muted = true;
  video.defaultMuted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.setAttribute('playsinline', '');
  /** @type {null | (() => void)} */
  let detach = null;

  const cleanup = () => {
    detach?.();
    detach = null;
    video.pause();
    video.removeAttribute('src');
    video.load();
  };

  try {
    video.src = buildMediaStreamUrl(relativePath);
    video.load();
    const url = await frameObjectUrl(video);
    cleanup();
    return { url, revoke: () => URL.revokeObjectURL(url) };
  } catch {
    cleanup();
  }

  try {
    const prepared = await preparePreview(relativePath);
    const previewUrl = buildMediaStreamUrl(relativePath, { preview: true });
    if (prepared?.protocol === 'hls') {
      detach = attachHlsPlayback(video, previewUrl);
    } else {
      video.src = previewUrl;
      video.load();
    }
    const url = await frameObjectUrl(video);
    cleanup();
    return { url, revoke: () => URL.revokeObjectURL(url) };
  } catch (error) {
    cleanup();
    throw error instanceof Error ? error : new Error('영상 첫 화면을 불러오지 못했습니다.');
  }
}
