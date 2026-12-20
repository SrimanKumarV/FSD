import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square, Pause, Play, Trash2, Send, Loader2, Download } from 'lucide-react';
import toast from 'react-hot-toast';
import { api } from '../../utils/api';

function selectSupportedAudioMime() {
  if (typeof MediaRecorder === 'undefined') return { mime: '', ext: 'webm' };
  const candidates = [
    { mime: 'audio/webm;codecs=opus', ext: 'webm' },
    { mime: 'audio/webm', ext: 'webm' },
    { mime: 'audio/ogg;codecs=opus', ext: 'ogg' },
    { mime: 'audio/mp4', ext: 'm4a' }
  ];
  for (const c of candidates) {
    if (typeof MediaRecorder.isTypeSupported !== 'function' || MediaRecorder.isTypeSupported(c.mime)) {
      return c;
    }
  }
  return { mime: '', ext: 'webm' };
}

export const VoiceNoteRecorder = ({ onSendVoiceNote, onCancel, onRecordingChange }) => {
  const [status, setStatus] = useState('recording'); // recording | paused | preview | uploading | error
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [levels, setLevels] = useState(new Array(18).fill(18));

  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const blobRef = useRef(null);
  const extRef = useRef('webm');
  const mimeRef = useRef('audio/webm');
  const timerRef = useRef(null);
  const audioCtxRef = useRef(null);
  const animFrameRef = useRef(null);

  const stopTracksAndAudio = () => {
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
    if (animFrameRef.current) { cancelAnimationFrame(animFrameRef.current); animFrameRef.current = null; }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    let mounted = true;

    const initRecorder = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!mounted) {
          stream.getTracks().forEach(t => t.stop());
          return;
        }
        streamRef.current = stream;

        const { mime, ext } = selectSupportedAudioMime();
        extRef.current = ext;
        mimeRef.current = mime || 'audio/webm';

        const recorder = mime
          ? new MediaRecorder(stream, { mimeType: mime })
          : new MediaRecorder(stream);
        recorderRef.current = recorder;
        chunksRef.current = [];

        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
        };

        recorder.onstop = () => {
          const blob = new Blob(chunksRef.current, { type: mimeRef.current.split(';')[0] || 'audio/webm' });
          blobRef.current = blob;
          const url = URL.createObjectURL(blob);
          setPreviewUrl(url);
          setStatus('preview');
          stopTracksAndAudio();
          onRecordingChange?.(false);
        };

        recorder.start(250);
        onRecordingChange?.(true);

        timerRef.current = setInterval(() => {
          setElapsedSeconds(s => s + 1);
        }, 1000);

        // Live Web Audio waveform visualization
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          source.connect(analyser);
          const dataArray = new Uint8Array(analyser.frequencyBinCount);

          const renderWave = () => {
            if (!mounted) return;
            analyser.getByteFrequencyData(dataArray);
            const bars = [];
            for (let i = 0; i < 18; i++) {
              const v = dataArray[i] || 0;
              bars.push(Math.max(12, Math.min(100, Math.round((v / 255) * 100))));
            }
            setLevels(bars);
            animFrameRef.current = requestAnimationFrame(renderWave);
          };
          animFrameRef.current = requestAnimationFrame(renderWave);
        }
      } catch (err) {
        toast.error('Microphone permission denied or unavailable.');
        onRecordingChange?.(false);
        onCancel?.();
      }
    };

    initRecorder();

    return () => {
      mounted = false;
      stopTracksAndAudio();
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      onRecordingChange?.(false);
    };
  }, []);

  const handlePauseResume = () => {
    const rec = recorderRef.current;
    if (!rec) return;
    if (rec.state === 'recording' && typeof rec.pause === 'function') {
      rec.pause();
      if (timerRef.current) clearInterval(timerRef.current);
      setStatus('paused');
    } else if (rec.state === 'paused' && typeof rec.resume === 'function') {
      rec.resume();
      timerRef.current = setInterval(() => setElapsedSeconds(s => s + 1), 1000);
      setStatus('recording');
    }
  };

  const handleStopToPreview = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };

  const handleUploadAndSend = async () => {
    if (!blobRef.current) return;
    setStatus('uploading');
    setUploadProgress(0);

    try {
      const fileName = `voice-note-${Date.now()}.${extRef.current}`;
      const file = new File([blobRef.current], fileName, {
        type: (mimeRef.current || 'audio/webm').split(';')[0]
      });
      const formData = new FormData();
      formData.append('file', file);

      const res = await api.post('/upload', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        onUploadProgress: (evt) => {
          if (evt.total) {
            setUploadProgress(Math.round((evt.loaded * 100) / evt.total));
          }
        }
      });

      await onSendVoiceNote({
        fileUrl: res.data.url,
        fileName: res.data.fileName || fileName,
        fileType: 'audio',
        fileSize: res.data.fileSize || file.size,
        mimeType: res.data.mimeType || file.type,
        durationSeconds: elapsedSeconds
      });
    } catch (err) {
      setStatus('error');
      toast.error(err.response?.data?.message || 'Voice note upload failed. Retry?');
    }
  };

  const formatSecs = (s) => `${Math.floor(s / 60).toString().padStart(2, '0')}:${(s % 60).toString().padStart(2, '0')}`;

  return (
    <div className="w-full flex flex-col sm:flex-row sm:items-center gap-2.5 p-2.5 rounded-2xl bg-red-50/90 dark:bg-gray-800 border border-red-200 dark:border-gray-700">
      <div className="flex items-center gap-2.5 flex-1 min-w-0">
        <button
          type="button"
          onClick={() => {
            stopTracksAndAudio();
            onRecordingChange?.(false);
            onCancel?.();
          }}
          title="Cancel voice note"
          className="p-2 rounded-xl text-red-600 hover:bg-red-100 dark:hover:bg-red-900/30"
        >
          <Trash2 className="w-4 h-4" />
        </button>

        {status === 'recording' || status === 'paused' ? (
          <>
            <span className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${status === 'recording' ? 'bg-red-500 animate-pulse' : 'bg-amber-500'}`} />
            <span className="text-xs font-mono font-bold text-gray-800 dark:text-gray-200 w-11 flex-shrink-0">
              {formatSecs(elapsedSeconds)}
            </span>
            <div className="flex items-center gap-0.5 h-7 flex-1 overflow-hidden">
              {levels.map((lvl, idx) => (
                <div
                  key={idx}
                  className="flex-1 bg-primary-500 dark:bg-primary-400 rounded-full transition-all duration-75"
                  style={{ height: `${Math.max(15, lvl)}%` }}
                />
              ))}
            </div>
          </>
        ) : previewUrl ? (
          <audio src={previewUrl} controls className="h-8 flex-1 min-w-0" />
        ) : null}
      </div>

      <div className="flex items-center gap-2 justify-end">
        {(status === 'recording' || status === 'paused') && (
          <>
            <button
              type="button"
              onClick={handlePauseResume}
              title={status === 'paused' ? 'Resume' : 'Pause'}
              className="p-2 rounded-xl bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-200 shadow-sm"
            >
              {status === 'paused' ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={handleStopToPreview}
              title="Preview voice note"
              className="p-2 rounded-xl bg-amber-500 text-white shadow-sm"
            >
              <Square className="w-4 h-4" />
            </button>
          </>
        )}

        {status === 'preview' && (
          <button
            type="button"
            onClick={handleUploadAndSend}
            className="px-3.5 py-2 rounded-xl bg-primary-600 hover:bg-primary-700 text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm"
          >
            <Send className="w-3.5 h-3.5" /> Send ({formatSecs(elapsedSeconds)})
          </button>
        )}

        {status === 'uploading' && (
          <span className="text-xs font-semibold text-primary-600 dark:text-primary-400 flex items-center gap-1.5 px-2">
            <Loader2 className="w-4 h-4 animate-spin" /> {uploadProgress}%
          </span>
        )}

        {status === 'error' && (
          <button
            type="button"
            onClick={handleUploadAndSend}
            className="px-3 py-1.5 rounded-xl bg-red-600 text-white text-xs font-semibold"
          >
            Retry Upload
          </button>
        )}
      </div>
    </div>
  );
};

export const VoiceMessagePlayer = ({ url, fileName, durationSeconds, isOwn }) => {
  const audioRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [speed, setSpeed] = useState(1);

  const togglePlay = () => {
    const a = audioRef.current;
    if (!a) return;
    if (playing) {
      a.pause();
      setPlaying(false);
    } else {
      a.play().then(() => setPlaying(true)).catch(() => toast.error('Audio playback failed'));
    }
  };

  const cycleSpeed = (e) => {
    e.stopPropagation();
    const next = speed === 1 ? 1.5 : speed === 1.5 ? 2 : 1;
    setSpeed(next);
    if (audioRef.current) audioRef.current.playbackRate = next;
  };

  return (
    <div className={`flex items-center gap-2.5 py-1.5 px-2 rounded-xl min-w-[210px] ${isOwn ? 'bg-primary-700/60' : 'bg-gray-100 dark:bg-gray-700/60'}`}>
      <audio
        ref={audioRef}
        src={url}
        preload="metadata"
        onTimeUpdate={() => {
          const a = audioRef.current;
          if (a && a.duration) setProgress(Math.round((a.currentTime / a.duration) * 100));
        }}
        onEnded={() => { setPlaying(false); setProgress(0); }}
      />
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); togglePlay(); }}
        className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 ${isOwn ? 'bg-white text-primary-600' : 'bg-primary-600 text-white'}`}
        title={playing ? 'Pause voice note' : 'Play voice note'}
      >
        {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
      </button>

      <div className="flex-1 min-w-0">
        <div className="h-1.5 rounded-full bg-black/15 dark:bg-white/20 overflow-hidden">
          <div className={`h-full transition-all ${isOwn ? 'bg-white' : 'bg-primary-500'}`} style={{ width: `${progress}%` }} />
        </div>
        <div className="flex items-center justify-between mt-1 text-[10px] opacity-80">
          <span>{durationSeconds ? `${Math.floor(durationSeconds / 60)}:${String(durationSeconds % 60).padStart(2, '0')}` : 'Voice Note'}</span>
        </div>
      </div>

      <button
        type="button"
        onClick={cycleSpeed}
        className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-black/15 dark:bg-white/15 hover:bg-black/25"
        title="Playback speed"
      >
        {speed}x
      </button>
      <a
        href={url}
        download={fileName || 'voice-note.webm'}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        className="p-1 rounded hover:bg-black/10 opacity-80"
        title="Download voice note"
      >
        <Download className="w-3.5 h-3.5" />
      </a>
    </div>
  );
};

export default VoiceNoteRecorder;
