import { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import { getStoredAdminToken } from '../../lib/nas4usbClient.js';
import { isIosWebKit } from '../../lib/media/iosPlayback.js';
import { buildMediaStreamUrl } from '../../lib/media/streamUrl.js';

/**
 * @param {string} relativePath
 */
async function prepareCompatiblePreview(relativePath) {
  const url = new URL(buildMediaStreamUrl(relativePath, { preview: true }), window.location.origin);
  url.searchParams.set('prepare', '1');
  const headers = {};
  const adminToken = getStoredAdminToken();
  if (adminToken) headers['X-Admin-Token'] = adminToken;
  const response = await fetch(`${url.pathname}${url.search}`, { headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = typeof data.error === 'string' && data.error.trim() ? data.error.trim() : '';
    throw new Error(message || '이 영상을 재생할 수 없습니다.');
  }
  return data;
}

/**
 * Attach HLS without starting playback. The preview waits for the play button.
 * @param {HTMLVideoElement} video
 * @param {string} url
 * @param {() => void} onFatalError
 */
function attachPreviewHls(video, url, onFatalError) {
  video.setAttribute('playsinline', '');
  if (isIosWebKit() || !Hls.isSupported()) {
    video.src = url;
    video.load();
    const onError = () => onFatalError();
    video.addEventListener('error', onError);
    return () => {
      video.removeEventListener('error', onError);
      video.pause();
      video.removeAttribute('src');
      video.load();
    };
  }

  const hls = new Hls({
    enableWorker: false,
    lowLatencyMode: false,
    startPosition: 0,
    liveSyncMode: 'buffered',
    liveDurationInfinity: false,
    maxBufferLength: 30,
    progressive: true,
  });
  let destroyed = false;
  hls.attachMedia(video);
  hls.on(Hls.Events.MEDIA_ATTACHED, () => {
    if (!destroyed) hls.loadSource(url);
  });
  hls.on(Hls.Events.ERROR, (_event, data) => {
    if (destroyed || !data?.fatal) return;
    if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
      hls.startLoad();
      return;
    }
    if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
      hls.recoverMediaError();
      return;
    }
    onFatalError();
  });

  return () => {
    destroyed = true;
    video.pause();
    hls.destroy();
    video.removeAttribute('src');
    video.load();
  };
}

/**
 * Explorer preview player for every supported video extension.
 * Playback starts only when the user presses play.
 *
 * @param {{ relativePath: string, name?: string }} props
 */
export default function PreviewVideoPlayer({ relativePath, name = '' }) {
  const videoRef = useRef(/** @type {HTMLVideoElement | null} */ (null));
  const detachRef = useRef(/** @type {null | (() => void)} */ (null));
  const phaseRef = useRef(/** @type {'native' | 'converting' | 'converted'} */ ('native'));
  const activeRef = useRef(true);
  const [src, setSrc] = useState(() => buildMediaStreamUrl(relativePath));
  const [hls, setHls] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    activeRef.current = true;
    phaseRef.current = 'native';
    setSrc(buildMediaStreamUrl(relativePath));
    setHls(false);
    setNote('');
    setError('');
    return () => {
      activeRef.current = false;
      detachRef.current?.();
      detachRef.current = null;
      videoRef.current?.pause();
    };
  }, [relativePath]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !hls || !src || error) return undefined;
    detachRef.current?.();
    video.pause();
    video.removeAttribute('src');
    video.load();
    detachRef.current = attachPreviewHls(video, src, () => {
      setError('이 영상을 재생할 수 없습니다.');
      setNote('');
    });
    return () => {
      detachRef.current?.();
      detachRef.current = null;
    };
  }, [error, hls, src]);

  const handleError = () => {
    if (!activeRef.current || error || hls || phaseRef.current === 'converting') return;
    if (phaseRef.current === 'converted') {
      setError('이 영상을 재생할 수 없습니다.');
      setNote('');
      return;
    }
    phaseRef.current = 'converting';
    setNote('호환 형식으로 변환하는 중…');
    void prepareCompatiblePreview(relativePath)
      .then((prepared) => {
        if (!activeRef.current) return;
        const previewUrl = buildMediaStreamUrl(relativePath, { preview: true });
        phaseRef.current = 'converted';
        if (prepared?.protocol === 'hls') {
          setHls(true);
          setSrc(`${previewUrl}&hls=index.m3u8`);
        } else {
          setSrc(previewUrl);
        }
        setNote('');
      })
      .catch((err) => {
        if (!activeRef.current) return;
        setError(err instanceof Error ? err.message : '이 영상을 재생할 수 없습니다.');
        setNote('');
      });
  };

  return (
    <div className="file-preview-pane__media file-preview-pane__video">
      {error ? (
        <p className="file-preview-pane__empty">{error}</p>
      ) : (
        <video
          ref={videoRef}
          className="file-preview-pane__video-player"
          src={hls ? undefined : src}
          controls
          playsInline
          preload="metadata"
          title={name}
          onError={handleError}
        />
      )}
      {note ? <p className="file-preview-pane__caption">{note}</p> : null}
    </div>
  );
}
