import { useEffect, useRef, useState } from 'react';

/**
 * @param {number} seconds
 */
function formatClock(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

/**
 * Compact explorer preview player. Playback starts only when the user presses play.
 *
 * @param {{ src: string, name?: string }} props
 */
export default function PreviewAudioPlayer({ src, name = '' }) {
  const audioRef = useRef(/** @type {HTMLAudioElement | null} */ (null));
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState('');

  useEffect(() => {
    const audio = audioRef.current;
    setPlaying(false);
    setCurrent(0);
    setDuration(0);
    setError('');
    return () => {
      audio?.pause();
    };
  }, [src]);

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio || error) return;
    if (audio.paused) {
      void audio.play().then(() => setPlaying(true)).catch(() => {
        setError('이 음원을 재생할 수 없습니다.');
        setPlaying(false);
      });
      return;
    }
    audio.pause();
    setPlaying(false);
  };

  return (
    <div className="file-preview-pane__audio">
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onLoadedMetadata={(event) => {
          const next = event.currentTarget.duration;
          setDuration(Number.isFinite(next) ? next : 0);
        }}
        onTimeUpdate={(event) => setCurrent(event.currentTarget.currentTime || 0)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onError={() => {
          setPlaying(false);
          setError('이 음원을 재생할 수 없습니다.');
        }}
      />
      <div className="file-preview-pane__audio-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="currentColor">
          <path d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z" />
        </svg>
      </div>
      {name ? <p className="file-preview-pane__audio-name" title={name}>{name}</p> : null}
      {error ? (
        <p className="file-preview-pane__caption">{error}</p>
      ) : (
        <div className="file-preview-pane__audio-controls">
          <button
            type="button"
            className="file-preview-pane__audio-play"
            onClick={togglePlay}
            aria-label={playing ? '일시정지' : '재생'}
            title={playing ? '일시정지' : '재생'}
          >
            {playing ? '일시정지' : '재생'}
          </button>
          <input
            type="range"
            min="0"
            max={duration > 0 ? duration : 0}
            step="0.1"
            value={Math.min(current, duration || 0)}
            disabled={!(duration > 0)}
            aria-label="재생 위치"
            onChange={(event) => {
              const audio = audioRef.current;
              const next = Number(event.target.value);
              setCurrent(next);
              if (audio) audio.currentTime = next;
            }}
          />
          <span className="file-preview-pane__audio-time">
            {formatClock(current)} / {formatClock(duration)}
          </span>
        </div>
      )}
    </div>
  );
}
