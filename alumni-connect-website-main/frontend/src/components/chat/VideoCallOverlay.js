import React, { useEffect, useRef, useState, Suspense } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Phone, Video, PhoneOff, User, Mic, MicOff, VideoOff,
  Maximize, Minimize, SwitchCamera, MonitorUp, PictureInPicture2,
  Volume2, Wifi, ShieldCheck, Users
} from 'lucide-react';
import { useCall } from '../../contexts/CallContext';
import api from '../../utils/api';
const LiveKitGroupCallModal = React.lazy(() => import('./LiveKitGroupCallModal'));

const VideoCallOverlay = () => {
  const {
    callState,
    callStatus,
    iceState,
    networkQuality,
    turnMeta,
    incomingCall,
    incomingGroupCall,
    callInfo,
    localStream,
    remoteStream,
    isScreenSharing,
    audioOutputs,
    selectedAudioOutputId,
    setSelectedAudioOutputId,
    isSpeakerOn,
    toggleSpeaker,
    acceptCall,
    rejectCall,
    acceptGroupCall,
    declineGroupCall,
    endCall,
    toggleVideo,
    toggleAudio,
    switchCamera,
    toggleScreenShare,
    groupCallSession,
    leaveGroupCall
  } = useCall();

  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const remoteAudioRef = useRef(null);

  const [isMuted, setIsMuted] = useState(false);
  const [isVideoOff, setIsVideoOff] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showAudioMenu, setShowAudioMenu] = useState(false);
  const [callDuration, setCallDuration] = useState(0);
  const [audioBlocked, setAudioBlocked] = useState(false);

  useEffect(() => {
    if (callStatus === 'idle') {
      setIsMuted(false);
      setIsVideoOff(false);
      setShowAudioMenu(false);
      setAudioBlocked(false);
    }
  }, [callStatus]);

  useEffect(() => {
    let interval;
    if (callState === 'connected') {
      interval = setInterval(() => {
        setCallDuration(prev => prev + 1);
      }, 1000);
    } else if (callStatus === 'idle') {
      setCallDuration(0);
    }
    return () => clearInterval(interval);
  }, [callState, callStatus]);

  const formatDuration = (seconds) => {
    const m = Math.floor(seconds / 60).toString().padStart(2, '0');
    const s = (seconds % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  useEffect(() => {
    if (localVideoRef.current && localStream) {
      localVideoRef.current.srcObject = localStream;
    }
  }, [localStream, callStatus]);

  useEffect(() => {
    const applySink = (el) => {
      if (el && selectedAudioOutputId && selectedAudioOutputId !== 'default' && typeof el.setSinkId === 'function') {
        el.setSinkId(selectedAudioOutputId).catch(() => {});
      }
    };

    const tryPlay = (el, label) => {
      if (!el || !remoteStream) return;
      el.srcObject = remoteStream;
      el.muted = false;
      applySink(el);
      const p = el.play?.();
      if (p && typeof p.then === 'function') {
        p.then(() => setAudioBlocked(false)).catch((err) => {
          console.warn(`Browser blocked autoplay of remote ${label} stream:`, err);
          setAudioBlocked(true);
          api.post('/calls/telemetry', { event: 'audio_autoplay_blocked' }).catch(() => {});
        });
      }
    };

    if (remoteVideoRef.current && remoteStream) {
      tryPlay(remoteVideoRef.current, 'video');
    }
    if (remoteAudioRef.current && remoteStream) {
      tryPlay(remoteAudioRef.current, 'audio');
    }
  }, [remoteStream, callStatus, selectedAudioOutputId]);

  const handleEnableAudio = async () => {
    const el = callInfo?.isVideo ? remoteVideoRef.current : remoteAudioRef.current;
    if (!el) return;
    try {
      el.muted = false;
      await el.play();
      setAudioBlocked(false);
    } catch (err) {
      console.warn('Manual audio unlock failed:', err);
    }
  };

  const handleSelectAudioOutput = async (deviceId) => {
    setSelectedAudioOutputId(deviceId);
    setShowAudioMenu(false);
    const el = callInfo?.isVideo ? remoteVideoRef.current : remoteAudioRef.current;
    if (el && typeof el.setSinkId === 'function') {
      try {
        await el.setSinkId(deviceId);
      } catch (err) {
        console.warn('Could not switch audio output device:', err);
      }
    }
  };

  const handlePictureInPicture = async () => {
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (remoteVideoRef.current && typeof remoteVideoRef.current.requestPictureInPicture === 'function') {
        await remoteVideoRef.current.requestPictureInPicture();
      }
    } catch (err) {
      console.warn('Picture-in-picture unavailable:', err);
    }
  };

  const handleToggleAudio = () => {
    toggleAudio();
    setIsMuted(!isMuted);
  };

  const handleToggleVideo = () => {
    toggleVideo();
    setIsVideoOff(!isVideoOff);
  };

  if (groupCallSession) {
    return (
      <Suspense fallback={null}>
        <LiveKitGroupCallModal
          session={groupCallSession}
          onLeave={leaveGroupCall}
        />
      </Suspense>
    );
  }

  if (callStatus === 'idle' && incomingGroupCall) {
    return (
      <AnimatePresence>
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/45 backdrop-blur-sm p-4">
          <motion.div
            initial={{ scale: 0.92, opacity: 0, y: 24 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.92, opacity: 0, y: 24 }}
            role="dialog"
            aria-modal="true"
            aria-label={`Incoming group ${incomingGroupCall.callType} call`}
            className="bg-white dark:bg-gray-800 p-7 rounded-3xl shadow-2xl flex flex-col items-center space-y-5 border border-gray-200 dark:border-gray-700 max-w-sm w-full"
          >
            <div className="relative">
              <div className="w-20 h-20 bg-primary-100 dark:bg-primary-900/50 rounded-full flex items-center justify-center overflow-hidden border-2 border-primary-400">
                {incomingGroupCall.groupAvatar ? (
                  <img src={incomingGroupCall.groupAvatar} alt={incomingGroupCall.groupName} className="w-full h-full object-cover" />
                ) : (
                  <Users className="w-10 h-10 text-primary-500" />
                )}
              </div>
              <div className="absolute -bottom-1 -right-1 px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold shadow">
                {incomingGroupCall.participantCount || 1} live
              </div>
            </div>

            <div className="text-center space-y-1.5">
              <h2 className="text-xl font-bold text-gray-900 dark:text-white truncate max-w-[260px]">
                {incomingGroupCall.groupName}
              </h2>
              <p className="text-sm text-gray-600 dark:text-gray-300">
                <span className="font-semibold">{incomingGroupCall.startedBy?.name || 'Group Member'}</span> started a group {incomingGroupCall.callType === 'video' ? 'video' : 'voice'} call
              </p>
              <p className="text-xs font-medium text-primary-600 dark:text-primary-400 animate-pulse">
                Ringing ({incomingGroupCall.participantCount || 1} active participant{(incomingGroupCall.participantCount || 1) === 1 ? '' : 's'})
              </p>
            </div>

            <div className="flex items-center justify-center gap-5 w-full pt-2">
              <button
                type="button"
                onClick={declineGroupCall}
                aria-label="Decline group call"
                className="px-5 py-3 rounded-full bg-red-500 hover:bg-red-600 text-white font-semibold text-sm flex items-center gap-2 shadow-lg transition-transform hover:scale-105"
              >
                <PhoneOff className="w-4 h-4" /> Decline
              </button>
              <button
                type="button"
                onClick={acceptGroupCall}
                aria-label="Join group call"
                className="px-5 py-3 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm flex items-center gap-2 shadow-lg transition-transform hover:scale-105"
              >
                {incomingGroupCall.callType === 'video' ? <Video className="w-4 h-4" /> : <Phone className="w-4 h-4" />}
                Join
              </button>
            </div>
          </motion.div>
        </div>
      </AnimatePresence>
    );
  }

  if (callStatus === 'idle') return null;

  const statusLabel =
    callState === 'requesting_media' ? 'Accessing mic/camera...'
      : callState === 'initiating' ? 'Ringing...'
      : callState === 'connecting' ? 'Connecting encrypted media (DTLS-SRTP)...'
      : callState === 'reconnecting' ? 'Reconnecting network...'
      : callState === 'connected' ? formatDuration(callDuration)
      : 'Connecting...';

  return (
    <AnimatePresence>
      <div className={`fixed inset-0 z-[9999] flex items-center justify-center ${callStatus === 'connected' ? 'bg-gray-900' : 'bg-black/40 backdrop-blur-sm pointer-events-none'}`}>

        {/* Ringing Incoming Call */}
        {callStatus === 'ringing' && incomingCall && (
          <motion.div
            initial={{ scale: 0.9, opacity: 0, y: 50 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.9, opacity: 0, y: -50 }}
            className="bg-white dark:bg-gray-800 p-8 rounded-3xl shadow-2xl flex flex-col items-center space-y-6 pointer-events-auto border border-gray-200 dark:border-gray-700 min-w-[320px]"
          >
            <div className="relative">
              <div className="w-24 h-24 bg-primary-100 dark:bg-primary-900 rounded-full flex items-center justify-center overflow-hidden z-10 relative">
                {incomingCall.callerPhoto ? (
                  <img src={incomingCall.callerPhoto} alt={incomingCall.callerName} className="w-full h-full object-cover" />
                ) : (
                  <User className="w-12 h-12 text-primary-500" />
                )}
              </div>
              <div className="absolute inset-0 bg-primary-400 rounded-full animate-ping opacity-20"></div>
              <div className="absolute -inset-4 bg-primary-400 rounded-full animate-pulse opacity-10"></div>
            </div>

            <div className="text-center space-y-2">
              <h2 className="text-2xl font-bold text-gray-900 dark:text-white">
                {incomingCall.callerName}
              </h2>
              <p className="text-primary-600 dark:text-primary-400 font-medium animate-pulse">
                Incoming {incomingCall.isVideo ? 'Video' : 'Voice'} Call...
              </p>
            </div>

            <div className="flex space-x-6 w-full justify-center pt-4">
              <button
                onClick={rejectCall}
                aria-label="Decline call"
                className="w-14 h-14 bg-red-500 hover:bg-red-600 text-white rounded-full flex items-center justify-center transition-transform hover:scale-110 shadow-lg"
              >
                <PhoneOff className="w-6 h-6" />
              </button>
              <button
                onClick={acceptCall}
                aria-label="Accept call"
                className="w-14 h-14 bg-green-500 hover:bg-green-600 text-white rounded-full flex items-center justify-center transition-transform hover:scale-110 shadow-lg animate-bounce"
              >
                {incomingCall.isVideo ? <Video className="w-6 h-6" /> : <Phone className="w-6 h-6" />}
              </button>
            </div>
          </motion.div>
        )}

        {/* Outgoing State */}
        {callStatus === 'outgoing' && (
          <motion.div
            initial={{ scale: 0.9, opacity: 0, y: -50 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.9, opacity: 0, y: 50 }}
            className="bg-white dark:bg-gray-800 p-8 rounded-3xl shadow-2xl flex flex-col items-center space-y-6 pointer-events-auto border border-gray-200 dark:border-gray-700 min-w-[320px]"
          >
            <div className="w-24 h-24 bg-gray-100 dark:bg-gray-700 rounded-full flex items-center justify-center relative overflow-hidden">
              {callInfo?.isVideo && localStream ? (
                <video
                  ref={localVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover rounded-full"
                />
              ) : callInfo?.targetPhoto ? (
                <img src={callInfo.targetPhoto} alt={callInfo.targetName || 'Calling'} className="w-full h-full object-cover rounded-full" />
              ) : (
                <User className="w-12 h-12 text-gray-500" />
              )}
              <div className="absolute bottom-0 left-0 right-0 h-1/3 bg-black/40 backdrop-blur-sm flex justify-center items-center">
                <div className="flex space-x-1">
                  <div className="w-1.5 h-1.5 bg-white rounded-full animate-bounce"></div>
                  <div className="w-1.5 h-1.5 bg-white rounded-full animate-bounce" style={{ animationDelay: '0.2s' }}></div>
                  <div className="w-1.5 h-1.5 bg-white rounded-full animate-bounce" style={{ animationDelay: '0.4s' }}></div>
                </div>
              </div>
            </div>

            <div className="text-center space-y-2">
              <h2 className="text-2xl font-bold text-gray-900 dark:text-white">
                Calling {callInfo?.targetName || '...'}
              </h2>
              <p className="text-gray-500 dark:text-gray-400 font-medium">
                {callInfo?.isVideo ? 'Video Call' : 'Voice Call'} · {statusLabel}
              </p>
            </div>

            <button
              onClick={() => endCall('ended')}
              aria-label="Cancel call"
              className="w-14 h-14 bg-red-500 hover:bg-red-600 text-white rounded-full flex items-center justify-center transition-transform hover:scale-110 shadow-lg"
            >
              <PhoneOff className="w-6 h-6" />
            </button>
          </motion.div>
        )}

        {/* Active WebRTC Call State */}
        {callStatus === 'connected' && (
          <div className={`absolute inset-0 w-full h-full pointer-events-auto flex flex-col bg-gray-950 text-white ${isFullscreen ? 'fixed inset-0' : ''}`}>

            {/* Top Diagnostics & Timer HUD */}
            <div className="absolute top-6 left-4 right-4 z-20 flex items-center justify-between pointer-events-none">
              <div className="flex items-center gap-2 bg-black/55 backdrop-blur-md px-3.5 py-1.5 rounded-full border border-white/10 text-xs pointer-events-auto">
                <Wifi className={`w-3.5 h-3.5 ${networkQuality === 'poor' ? 'text-rose-400' : networkQuality === 'good' ? 'text-amber-400' : 'text-emerald-400'}`} />
                <span className="capitalize">{networkQuality}</span>
                {turnMeta?.rttMs !== null && turnMeta?.rttMs !== undefined && (
                  <span className="text-[10px] text-gray-300">({turnMeta.rttMs}ms)</span>
                )}
                {turnMeta?.candidateType && (
                  <span className="ml-1 inline-flex items-center gap-1 text-[10px] uppercase text-emerald-300 border-l border-white/15 pl-2">
                    {turnMeta.candidateType}
                  </span>
                )}
                {turnMeta.turnConfigured && (
                  <span className="ml-1 inline-flex items-center gap-1 text-[10px] text-cyan-300 border-l border-white/15 pl-2">
                    <ShieldCheck className="w-3 h-3" /> TURN
                  </span>
                )}
                {!turnMeta.turnConfigured && turnMeta.degraded && (
                  <span className="ml-1 inline-flex items-center gap-1 text-[10px] text-amber-300 border-l border-white/15 pl-2">
                    TURN Degraded
                  </span>
                )}
              </div>

              <div className="bg-black/60 backdrop-blur-md px-5 py-2 rounded-full text-white font-mono text-sm sm:text-base shadow-2xl border border-white/10 tracking-wider">
                {statusLabel}
              </div>

              <div className="flex items-center gap-2 pointer-events-auto">
                {callInfo?.isVideo && (
                  <button
                    type="button"
                    onClick={handlePictureInPicture}
                    title="Picture-in-Picture"
                    className="p-2 bg-black/55 hover:bg-black/80 rounded-full border border-white/10"
                  >
                    <PictureInPicture2 className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsFullscreen(!isFullscreen)}
                  title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
                  className="p-2 bg-black/55 hover:bg-black/80 rounded-full border border-white/10"
                >
                  {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Active audio element (non-display:none so mobile browsers/WebViews play remote voice audio) */}
            {!callInfo?.isVideo && (
              <audio
                ref={remoteAudioRef}
                autoPlay
                playsInline
                style={{ position: 'absolute', width: 1, height: 1, opacity: 0, pointerEvents: 'none' }}
              />
            )}

            {/* Main Remote Media */}
            <div className="relative flex-1 bg-black flex items-center justify-center overflow-hidden">
              {audioBlocked && (
                <div className="absolute top-16 left-1/2 -translate-x-1/2 z-20 flex items-center gap-3 px-4 py-2 rounded-full bg-indigo-600/95 border border-indigo-400/50 text-white text-xs font-semibold shadow-2xl">
                  <span>Remote audio paused by browser.</span>
                  <button
                    type="button"
                    onClick={handleEnableAudio}
                    className="px-3 py-1 rounded-full bg-white text-indigo-700 font-bold hover:bg-indigo-50"
                  >
                    Enable Audio
                  </button>
                </div>
              )}
              {callState === 'connected' && remoteStream && remoteStream.getAudioTracks?.().length === 0 && (
                <div className="absolute top-28 left-1/2 -translate-x-1/2 z-20 px-3 py-1.5 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-200 text-xs font-medium">
                  No remote audio track detected yet
                </div>
              )}
              {!callInfo?.isVideo ? (
                <div className="flex flex-col items-center justify-center text-center px-6 space-y-5">
                  <div className="relative">
                    <div className="w-28 h-28 rounded-full bg-gradient-to-br from-indigo-500 to-cyan-500 flex items-center justify-center shadow-2xl">
                      <User className="w-14 h-14 text-white" />
                    </div>
                    <span className="absolute -inset-2 rounded-full border-2 border-emerald-400/40 animate-ping" />
                  </div>
                  <div>
                    <h3 className="text-2xl font-bold text-white">
                      {callInfo?.targetName || incomingCall?.callerName || 'Voice Call'}
                    </h3>
                    <p className="text-sm text-emerald-400 font-medium mt-1">
                      {iceState === 'connected' || iceState === 'completed'
                        ? 'Voice Call Connected (DTLS-SRTP)'
                        : iceState === 'disconnected'
                          ? 'Reconnecting Audio...'
                          : 'Negotiating Encrypted Audio...'}
                    </p>
                  </div>
                </div>
              ) : !remoteStream ? (
                <div className="flex flex-col items-center text-gray-400">
                  <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-white mb-4"></div>
                  <p>Connecting Encrypted Video...</p>
                </div>
              ) : (
                <video
                  ref={remoteVideoRef}
                  autoPlay
                  playsInline
                  className="w-full h-full object-cover"
                />
              )}

              {/* Floating Local Video */}
              {callInfo?.isVideo && (
                <div className={`absolute ${isFullscreen ? 'bottom-24 right-4' : 'top-20 right-4'} w-28 sm:w-44 aspect-[3/4] bg-gray-800 rounded-xl overflow-hidden shadow-2xl border-2 border-gray-700 transition-all duration-300 z-10`}>
                  <video
                    ref={localVideoRef}
                    autoPlay
                    playsInline
                    muted
                    className={`w-full h-full object-cover ${isVideoOff ? 'hidden' : 'block'} ${isScreenSharing ? '' : '-scale-x-100'}`}
                  />
                  {isVideoOff && (
                    <div className="w-full h-full flex items-center justify-center bg-gray-800">
                      <User className="w-8 h-8 text-gray-500" />
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Bottom Controls */}
            <div className="h-22 py-3 bg-gray-900/95 backdrop-blur-md flex items-center justify-center gap-3 sm:gap-5 px-4 pb-safe relative">
              <button
                onClick={handleToggleAudio}
                title={isMuted ? 'Unmute Mic' : 'Mute Mic'}
                className={`p-3.5 sm:p-4 rounded-full transition-colors ${isMuted ? 'bg-red-500/20 text-red-400 hover:bg-red-500/30' : 'bg-gray-800 hover:bg-gray-700 text-white'}`}
              >
                {isMuted ? <MicOff className="w-5 h-5 sm:w-6 sm:h-6" /> : <Mic className="w-5 h-5 sm:w-6 sm:h-6" />}
              </button>

              {callInfo?.isVideo && (
                <>
                  <button
                    onClick={handleToggleVideo}
                    title={isVideoOff ? 'Turn Camera On' : 'Turn Camera Off'}
                    className={`p-3.5 sm:p-4 rounded-full transition-colors ${isVideoOff ? 'bg-red-500/20 text-red-400 hover:bg-red-500/30' : 'bg-gray-800 hover:bg-gray-700 text-white'}`}
                  >
                    {isVideoOff ? <VideoOff className="w-5 h-5 sm:w-6 sm:h-6" /> : <Video className="w-5 h-5 sm:w-6 sm:h-6" />}
                  </button>
                  <button
                    onClick={switchCamera}
                    title="Switch Front/Rear Camera"
                    className="p-3.5 sm:p-4 rounded-full bg-gray-800 hover:bg-gray-700 text-white transition-colors"
                  >
                    <SwitchCamera className="w-5 h-5 sm:w-6 sm:h-6" />
                  </button>
                  <button
                    onClick={toggleScreenShare}
                    title={isScreenSharing ? 'Stop Screen Share' : 'Share Screen'}
                    className={`hidden sm:flex p-3.5 sm:p-4 rounded-full transition-colors ${isScreenSharing ? 'bg-blue-600 text-white' : 'bg-gray-800 hover:bg-gray-700 text-white'}`}
                  >
                    <MonitorUp className="w-5 h-5 sm:w-6 sm:h-6" />
                  </button>
                </>
              )}

              {audioOutputs.length === 0 && (
                <button
                  type="button"
                  onClick={toggleSpeaker}
                  title={isSpeakerOn ? 'Switch to Earpiece' : 'Switch to Speakerphone'}
                  className={`p-3.5 sm:p-4 rounded-full transition-colors ${isSpeakerOn ? 'bg-indigo-600/80 text-white hover:bg-indigo-600' : 'bg-gray-800 hover:bg-gray-700 text-gray-300'}`}
                >
                  <Volume2 className="w-5 h-5 sm:w-6 sm:h-6" />
                </button>
              )}

              {audioOutputs.length > 0 && (
                <div className="relative">
                  <button
                    onClick={() => setShowAudioMenu(!showAudioMenu)}
                    title="Select Audio Output / Speaker"
                    className="p-3.5 sm:p-4 rounded-full bg-gray-800 hover:bg-gray-700 text-white transition-colors"
                  >
                    <Volume2 className="w-5 h-5 sm:w-6 sm:h-6" />
                  </button>
                  {showAudioMenu && (
                    <div className="absolute bottom-16 right-0 w-56 bg-gray-800 border border-gray-700 rounded-xl shadow-2xl py-1.5 z-30">
                      <p className="px-3 py-1 text-[10px] font-bold uppercase text-gray-400">Audio Output</p>
                      {audioOutputs.map((dev) => (
                        <button
                          key={dev.deviceId}
                          type="button"
                          onClick={() => handleSelectAudioOutput(dev.deviceId)}
                          className={`w-full text-left px-3 py-2 text-xs truncate hover:bg-gray-700 ${selectedAudioOutputId === dev.deviceId ? 'text-emerald-400 font-semibold' : 'text-gray-200'}`}
                        >
                          {dev.label || `Speaker (${dev.deviceId.slice(0, 6)})`}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <button
                onClick={() => endCall('ended')}
                aria-label="End call"
                className="p-4 sm:p-5 rounded-full bg-red-500 hover:bg-red-600 text-white shadow-lg transition-transform hover:scale-105"
              >
                <PhoneOff className="w-6 h-6 sm:w-7 sm:h-7" />
              </button>
            </div>
          </div>
        )}
      </div>
    </AnimatePresence>
  );
};

export default VideoCallOverlay;
