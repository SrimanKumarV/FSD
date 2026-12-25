import React, { useEffect, useRef, useState } from 'react';
import { Room, RoomEvent, Track } from 'livekit-client';
import {
  Mic, MicOff, Video, VideoOff, MonitorUp, PhoneOff, Users, Wifi, ShieldCheck, X,
  Maximize, Minimize
} from 'lucide-react';
import api from '../../utils/api';
import notify from '../../utils/notify';

const ParticipantTile = ({ participant, isLocal, isSpeaking }) => {
  const videoElRef = useRef(null);
  const audioElRef = useRef(null);

  const cameraPub = participant?.getTrackPublication?.(Track.Source.Camera);
  const screenPub = participant?.getTrackPublication?.(Track.Source.ScreenShare);
  const micPub = participant?.getTrackPublication?.(Track.Source.Microphone);

  const videoTrack = (screenPub && !screenPub.isMuted ? screenPub.track : null)
    || (cameraPub && !cameraPub.isMuted ? cameraPub.track : null);
  const audioTrack = !isLocal && micPub && !micPub.isMuted ? micPub.track : null;

  useEffect(() => {
    const el = videoElRef.current;
    if (!el || !videoTrack || typeof videoTrack.attach !== 'function') return undefined;
    videoTrack.attach(el);
    return () => {
      if (typeof videoTrack.detach === 'function') videoTrack.detach(el);
    };
  }, [videoTrack]);

  useEffect(() => {
    const el = audioElRef.current;
    if (!el || !audioTrack || typeof audioTrack.attach !== 'function') return undefined;
    audioTrack.attach(el);
    return () => {
      if (typeof audioTrack.detach === 'function') audioTrack.detach(el);
    };
  }, [audioTrack]);

  const isMuted = !micPub || micPub.isMuted;
  let parsedMeta = {};
  try {
    if (participant?.metadata) parsedMeta = JSON.parse(participant.metadata);
  } catch { /* ignore invalid metadata */ }

  return (
    <div
      className={`relative rounded-2xl overflow-hidden bg-slate-900 border-2 aspect-video flex items-center justify-center transition-colors ${
        isSpeaking ? 'border-emerald-400 shadow-lg shadow-emerald-500/20' : 'border-slate-700'
      }`}
    >
      {videoTrack ? (
        <video
          ref={videoElRef}
          autoPlay
          playsInline
          muted={isLocal}
          className={`w-full h-full object-cover ${isLocal && !screenPub?.track ? '-scale-x-100' : ''}`}
        />
      ) : (
        <div className="flex flex-col items-center justify-center text-slate-300">
          <div className="w-16 h-16 rounded-full bg-indigo-600/30 border border-indigo-400/40 flex items-center justify-center text-xl font-bold uppercase mb-2">
            {(participant?.name || participant?.identity || 'M').slice(0, 2)}
          </div>
          <span className="text-xs text-slate-400">Camera Off</span>
        </div>
      )}

      {!isLocal && (
        <audio ref={audioElRef} autoPlay playsInline style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }} />
      )}

      <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between bg-black/60 backdrop-blur-sm px-2.5 py-1 rounded-lg text-xs">
        <span className="truncate font-medium text-white flex items-center gap-1.5">
          {participant?.name || participant?.identity || 'Member'} {isLocal ? '(You)' : ''}
          {parsedMeta?.isGroupAdmin && (
            <span className="px-1.5 py-0.5 text-[10px] rounded bg-amber-500/20 text-amber-300 font-semibold">Host</span>
          )}
        </span>
        <span className={`p-1 rounded ${isMuted ? 'text-rose-400' : 'text-emerald-400'}`}>
          {isMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
        </span>
      </div>
    </div>
  );
};

const LiveKitGroupCallModal = ({ session, onLeave }) => {
  const roomRef = useRef(null);
  const [connState, setConnState] = useState('connecting'); // connecting | connected | reconnecting | disconnected | error
  const [errorMsg, setErrorMsg] = useState(null);
  const [participants, setParticipants] = useState([]);
  const [speakingIds, setSpeakingIds] = useState(new Set());
  const [micEnabled, setMicEnabled] = useState(true);
  const [camEnabled, setCamEnabled] = useState(session?.callType === 'video');
  const [screenEnabled, setScreenEnabled] = useState(false);
  const [showParticipantsDrawer, setShowParticipantsDrawer] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [durationSeconds, setDurationSeconds] = useState(0);
  const [audioBlocked, setAudioBlocked] = useState(false);

  useEffect(() => {
    if (connState !== 'connected') return undefined;
    const timer = setInterval(() => setDurationSeconds(prev => prev + 1), 1000);
    return () => clearInterval(timer);
  }, [connState]);

  const formatDuration = (secs) => {
    const m = Math.floor(secs / 60).toString().padStart(2, '0');
    const s = (secs % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  const syncParticipants = (room) => {
    if (!room) return;
    const remoteList = room.remoteParticipants ? Array.from(room.remoteParticipants.values()) : [];
    const list = room.localParticipant ? [room.localParticipant, ...remoteList] : remoteList;
    setParticipants(list);
  };

  useEffect(() => {
    if (!session?.configured || !session?.url || !session?.token) {
      return undefined;
    }

    let cancelled = false;
    const room = new Room({
      adaptiveStream: true,
      dynacast: true
    });
    roomRef.current = room;

    const refresh = () => {
      if (!cancelled) syncParticipants(room);
    };

    room.on(RoomEvent.Connected, () => {
      if (cancelled) return;
      setConnState('connected');
      refresh();
    });
    room.on(RoomEvent.Reconnecting, () => {
      if (!cancelled) setConnState('reconnecting');
    });
    room.on(RoomEvent.Reconnected, () => {
      if (!cancelled) setConnState('connected');
      refresh();
    });
    room.on(RoomEvent.Disconnected, () => {
      if (!cancelled) setConnState('disconnected');
    });
    room.on(RoomEvent.ParticipantConnected, refresh);
    room.on(RoomEvent.ParticipantDisconnected, refresh);
    room.on(RoomEvent.TrackSubscribed, refresh);
    room.on(RoomEvent.TrackUnsubscribed, refresh);
    room.on(RoomEvent.LocalTrackPublished, refresh);
    room.on(RoomEvent.LocalTrackUnpublished, refresh);
    room.on(RoomEvent.TrackMuted, refresh);
    room.on(RoomEvent.TrackUnmuted, refresh);
    room.on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
      if (!cancelled) {
        setSpeakingIds(new Set((speakers || []).map(s => s.identity)));
      }
    });
    room.on(RoomEvent.AudioPlaybackStatusChanged, () => {
      if (!cancelled) {
        setAudioBlocked(!room.canPlaybackAudio);
      }
    });

    (async () => {
      try {
        setConnState('connecting');
        await room.connect(session.url, session.token);
        if (cancelled) {
          room.disconnect(true);
          return;
        }
        setAudioBlocked(room.canPlaybackAudio === false);
        try {
          await room.localParticipant.setMicrophoneEnabled(true);
          setMicEnabled(true);
        } catch (micErr) {
          setMicEnabled(false);
          notify.warning('Microphone permission denied or unavailable.');
          api.post('/calls/telemetry', { event: 'microphone_permission_denied' }).catch(() => {});
        }

        if (session.callType === 'video') {
          try {
            await room.localParticipant.setCameraEnabled(true);
            setCamEnabled(true);
          } catch (camErr) {
            setCamEnabled(false);
            notify.warning('Camera unavailable; joined with audio only.');
          }
        }
        refresh();
      } catch (err) {
        if (!cancelled) {
          setConnState('error');
          setErrorMsg(err?.message || 'Unable to connect to group call room.');
          api.post('/calls/telemetry', { event: 'livekit_connection_failed' }).catch(() => {});
        }
      }
    })();

    return () => {
      cancelled = true;
      roomRef.current = null;
      try {
        room.disconnect(true);
      } catch { /* ignore disconnect cleanup errors */ }
    };
  }, [session?.url, session?.token, session?.configured, session?.callType]);

  if (!session) return null;

  const enableAudioPlayback = async () => {
    const room = roomRef.current;
    if (!room || typeof room.startAudio !== 'function') return;
    try {
      await room.startAudio();
      setAudioBlocked(room.canPlaybackAudio === false);
    } catch {
      notify.warning('Please tap again or check device audio settings.');
    }
  };

  const toggleMic = async () => {
    const room = roomRef.current;
    if (!room?.localParticipant) return;
    const next = !micEnabled;
    try {
      await room.localParticipant.setMicrophoneEnabled(next);
      setMicEnabled(next);
      syncParticipants(room);
    } catch {
      notify.error('Could not toggle microphone.');
    }
  };

  const toggleCam = async () => {
    const room = roomRef.current;
    if (!room?.localParticipant) return;
    const next = !camEnabled;
    try {
      await room.localParticipant.setCameraEnabled(next);
      setCamEnabled(next);
      syncParticipants(room);
    } catch {
      notify.error('Could not toggle camera.');
    }
  };

  const toggleScreen = async () => {
    const room = roomRef.current;
    if (!room?.localParticipant) return;
    const next = !screenEnabled;
    try {
      await room.localParticipant.setScreenShareEnabled(next);
      setScreenEnabled(next);
      syncParticipants(room);
    } catch {
      notify.info('Screen sharing cancelled or unsupported.');
    }
  };

  const handleLeave = () => {
    try {
      roomRef.current?.disconnect(true);
    } catch { /* ignore */ }
    onLeave?.();
  };

  return (
    <div className={`fixed inset-0 z-[9999] bg-slate-950 text-white flex flex-col ${isFullscreen ? 'w-screen h-screen' : ''}`}>
      {/* Top Bar */}
      <div className="flex items-center justify-between px-4 sm:px-6 py-3 bg-slate-900/90 border-b border-slate-800">
        <div className="flex items-center gap-3 min-w-0">
          <div className="min-w-0">
            <h3 className="text-base sm:text-lg font-bold truncate">
              {session.groupName || 'Group'} — {session.callType === 'video' ? 'Video' : 'Voice'} Call
            </h3>
            <p className="text-xs text-slate-400 flex items-center gap-2">
              <span className="inline-flex items-center gap-1 text-emerald-400">
                <ShieldCheck className="w-3.5 h-3.5" /> LiveKit SFU
              </span>
              <span>•</span>
              <span className="inline-flex items-center gap-1 capitalize">
                <Wifi className="w-3.5 h-3.5" /> {connState}
              </span>
              {connState === 'connected' && (
                <>
                  <span>•</span>
                  <span className="font-mono text-slate-200">{formatDuration(durationSeconds)}</span>
                </>
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsFullscreen(prev => !prev)}
            title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200"
          >
            {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => setShowParticipantsDrawer(!showParticipantsDrawer)}
            className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold flex items-center gap-1.5"
          >
            <Users className="w-4 h-4 text-primary-400" />
            <span>{participants.length || session.participantCount || 1}</span>
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 flex overflow-hidden relative">
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {connState === 'reconnecting' && (
            <div className="max-w-md mx-auto mb-4 px-4 py-2 rounded-xl bg-amber-500/20 border border-amber-400/40 text-amber-200 text-xs font-semibold text-center">
              Network unstable — reconnecting to LiveKit SFU room...
            </div>
          )}
          {audioBlocked && connState === 'connected' && (
            <div className="max-w-md mx-auto mb-4 px-4 py-2.5 rounded-xl bg-indigo-600/90 border border-indigo-400/50 text-white text-xs font-semibold flex items-center justify-between gap-3 shadow-lg">
              <span>Audio playback is paused by your browser.</span>
              <button
                type="button"
                onClick={enableAudioPlayback}
                className="px-3 py-1.5 rounded-lg bg-white text-indigo-700 font-bold hover:bg-indigo-50 shrink-0"
              >
                Enable Audio
              </button>
            </div>
          )}
          {connState === 'error' ? (
            <div className="h-full flex items-center justify-center">
              <div className="max-w-md w-full bg-slate-900 border border-rose-500/40 rounded-2xl p-6 text-center space-y-3">
                <p className="text-base font-bold text-rose-400">Group Call Connection Failed</p>
                <p className="text-xs text-slate-300">{errorMsg}</p>
                <button
                  type="button"
                  onClick={handleLeave}
                  className="px-5 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-sm font-semibold"
                >
                  Close Room
                </button>
              </div>
            </div>
          ) : participants.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-slate-300 space-y-3">
              <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-primary-400" />
              <p className="text-sm font-medium">Joining LiveKit Group Room...</p>
            </div>
          ) : (
            <div
              className={`grid gap-4 max-w-6xl mx-auto ${
                participants.length <= 1
                  ? 'grid-cols-1 max-w-2xl'
                  : participants.length === 2
                    ? 'grid-cols-1 md:grid-cols-2'
                    : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
              }`}
            >
              {participants.map((p, idx) => (
                <ParticipantTile
                  key={p.identity || `part_${idx}`}
                  participant={p}
                  isLocal={idx === 0 && p === roomRef.current?.localParticipant}
                  isSpeaking={speakingIds.has(p.identity)}
                />
              ))}
            </div>
          )}
        </div>

        {/* Participant List Drawer */}
        {showParticipantsDrawer && (
          <div className="w-72 bg-slate-900 border-l border-slate-800 p-4 flex flex-col">
            <div className="flex items-center justify-between mb-3">
              <h4 className="text-sm font-bold">Participants ({participants.length})</h4>
              <button type="button" onClick={() => setShowParticipantsDrawer(false)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto space-y-2">
              {participants.map((p, idx) => {
                const micPub = p.getTrackPublication?.(Track.Source.Microphone);
                const muted = !micPub || micPub.isMuted;
                return (
                  <div key={p.identity || idx} className="flex items-center justify-between p-2.5 rounded-xl bg-slate-800/70 text-xs">
                    <span className="truncate font-medium">
                      {p.name || p.identity} {p === roomRef.current?.localParticipant ? '(You)' : ''}
                    </span>
                    {muted ? <MicOff className="w-3.5 h-3.5 text-rose-400" /> : <Mic className="w-3.5 h-3.5 text-emerald-400" />}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Controls */}
      <div className="py-4 px-4 bg-slate-900/95 border-t border-slate-800 flex items-center justify-center gap-4">
        <button
          type="button"
          onClick={toggleMic}
          title={micEnabled ? 'Mute Microphone' : 'Unmute Microphone'}
          className={`p-3.5 rounded-full transition-colors ${micEnabled ? 'bg-slate-800 hover:bg-slate-700' : 'bg-rose-500/20 text-rose-400'}`}
        >
          {micEnabled ? <Mic className="w-5 h-5" /> : <MicOff className="w-5 h-5" />}
        </button>
        <button
          type="button"
          onClick={toggleCam}
          title={camEnabled ? 'Turn Camera Off' : 'Turn Camera On'}
          className={`p-3.5 rounded-full transition-colors ${camEnabled ? 'bg-slate-800 hover:bg-slate-700' : 'bg-rose-500/20 text-rose-400'}`}
        >
          {camEnabled ? <Video className="w-5 h-5" /> : <VideoOff className="w-5 h-5" />}
        </button>
        <button
          type="button"
          onClick={toggleScreen}
          title={screenEnabled ? 'Stop Screen Share' : 'Share Screen'}
          className={`hidden sm:flex p-3.5 rounded-full transition-colors ${screenEnabled ? 'bg-blue-600' : 'bg-slate-800 hover:bg-slate-700'}`}
        >
          <MonitorUp className="w-5 h-5" />
        </button>
        <button
          type="button"
          onClick={handleLeave}
          aria-label="Leave group call"
          className="px-5 py-3.5 rounded-full bg-red-600 hover:bg-red-500 text-white font-semibold flex items-center gap-2"
        >
          <PhoneOff className="w-5 h-5" />
          <span className="text-sm">Leave</span>
        </button>
      </div>
    </div>
  );
};

export default LiveKitGroupCallModal;
