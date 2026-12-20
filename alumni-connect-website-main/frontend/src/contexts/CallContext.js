import React, { createContext, useContext, useEffect, useState, useRef } from 'react';
import notify from '../utils/notify';
import { useSocket } from './SocketContext';
import { useAuth } from './AuthContext';

const CallContext = createContext();

export const useCall = () => {
  const ctx = useContext(CallContext);
  if (!ctx) throw new Error('useCall must be inside CallProvider');
  return ctx;
};

const ICE_SERVERS = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: 'stun:stun.relay.metered.ca:80' },
    ...(process.env.REACT_APP_TURN_URL && process.env.REACT_APP_TURN_USERNAME && process.env.REACT_APP_TURN_PASSWORD
      ? [{
          urls: process.env.REACT_APP_TURN_URL,
          username: process.env.REACT_APP_TURN_USERNAME,
          credential: process.env.REACT_APP_TURN_PASSWORD
        }]
      : [])
  ],
  iceCandidatePoolSize: 10
};

export const CallProvider = ({ children }) => {
  const { socket, isConnected } = useSocket();
  const { user } = useAuth();
  
  const [callStatus, setCallStatus] = useState('idle'); // idle | ringing | outgoing | connected
  const [iceState, setIceState] = useState('new');
  const [incomingCall, setIncomingCall] = useState(null); 
  const [callInfo, setCallInfo] = useState(null); 
  
  const [localStream, setLocalStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  
  const remoteStreamObjRef = useRef(new MediaStream());
  const pcRef = useRef(null);
  const ringtoneRef = useRef(null);
  
  const callInfoRef = useRef(null);
  const incomingCallRef = useRef(null);
  const localStreamRef = useRef(null);
  const callStatusRef = useRef('idle');
  const pendingCandidatesRef = useRef([]);

  useEffect(() => { callInfoRef.current = callInfo; }, [callInfo]);
  useEffect(() => { incomingCallRef.current = incomingCall; }, [incomingCall]);
  useEffect(() => { localStreamRef.current = localStream; }, [localStream]);
  useEffect(() => { callStatusRef.current = callStatus; }, [callStatus]);

  useEffect(() => {
    ringtoneRef.current = new Audio('/ringtone.mp3');
    ringtoneRef.current.loop = true;
    return () => {
      stopRingtone();
      cleanupMedia();
    };
  }, []);

  const playRingtone = () => {
    ringtoneRef.current?.play().catch(e => console.warn('Autoplay prevented ringtone:', e));
  };

  const stopRingtone = () => {
    if (ringtoneRef.current) {
      ringtoneRef.current.pause();
      ringtoneRef.current.currentTime = 0;
    }
  };

  const cleanupMedia = () => {
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach(track => track.stop());
      setLocalStream(null);
    }
    setRemoteStream(null);
    remoteStreamObjRef.current = new MediaStream();
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
    pendingCandidatesRef.current = [];
  };

  const resetCall = () => {
    stopRingtone();
    cleanupMedia();
    setCallStatus('idle');
    setIceState('new');
    setIncomingCall(null);
    setCallInfo(null);
  };

  useEffect(() => {
    if (!socket || !isConnected) return;

    const handleIncoming = (data) => {
      console.log('[CallContext] Incoming call:', data);
      if (callStatusRef.current !== 'idle') {
        socket.emit('call:end', { targetId: data.callerId, reason: 'busy' });
        return;
      }
      setIncomingCall(data);
      setCallStatus('ringing');
      playRingtone();
    };

    const handleAnswered = async () => {
      console.log('[CallContext] Call answered by remote, creating offer...');
      stopRingtone();
      setCallStatus('connected');
      
      const targetId = callInfoRef.current?.targetId;
      if (!targetId) return;

      const pc = new RTCPeerConnection(ICE_SERVERS);
      pcRef.current = pc;

      // Add local tracks
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach(track => pc.addTrack(track, localStreamRef.current));
      }

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          const candidatePayload = typeof e.candidate.toJSON === 'function' ? e.candidate.toJSON() : e.candidate;
          socket.emit('call:signal', { targetId, signal: { type: 'ice', candidate: candidatePayload } });
        }
      };

      pc.ontrack = (e) => {
        if (e.streams && e.streams[0]) {
          setRemoteStream(e.streams[0]);
        } else {
          remoteStreamObjRef.current.addTrack(e.track);
          setRemoteStream(new MediaStream(remoteStreamObjRef.current.getTracks()));
        }
      };

      pc.oniceconnectionstatechange = () => {
        const state = pc.iceConnectionState;
        console.log('[WebRTC Initiator] ICE State:', state);
        setIceState(state);
        if (state === 'disconnected') {
          if (typeof pc.restartIce === 'function') pc.restartIce();
          setTimeout(() => {
            if (pcRef.current === pc && ['disconnected', 'failed'].includes(pc.iceConnectionState)) {
              notify.error('Call connection lost.');
              endCall('network_error');
            }
          }, 8000);
        } else if (state === 'failed') {
          console.error('[WebRTC] ICE Connection Failed');
          notify.error('Unable to establish direct audio/video connection (NAT/firewall).');
          endCall('network_error');
        }
      };

      try {
        const offer = await pc.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: Boolean(callInfoRef.current?.isVideo) });
        await pc.setLocalDescription(offer);
        socket.emit('call:signal', { targetId, signal: { type: offer.type, sdp: offer.sdp } });
      } catch (err) {
        console.error('Error creating offer:', err);
      }
    };

    const handleSignal = async ({ signal }) => {
      console.log('[CallContext] Signal received:', signal.type);
      try {
        if (signal.type === 'offer') {
          const targetId = incomingCallRef.current?.callerId || callInfoRef.current?.targetId;
          if (!targetId) return;

          let pc = pcRef.current;
          if (!pc) {
            pc = new RTCPeerConnection(ICE_SERVERS);
            pcRef.current = pc;
            
            if (localStreamRef.current) {
              localStreamRef.current.getTracks().forEach(track => pc.addTrack(track, localStreamRef.current));
            }

            pc.onicecandidate = (e) => {
              if (e.candidate) {
                const candidatePayload = typeof e.candidate.toJSON === 'function' ? e.candidate.toJSON() : e.candidate;
                socket.emit('call:signal', { targetId, signal: { type: 'ice', candidate: candidatePayload } });
              }
            };

            pc.ontrack = (e) => {
              if (e.streams && e.streams[0]) {
                setRemoteStream(e.streams[0]);
              } else {
                remoteStreamObjRef.current.addTrack(e.track);
                setRemoteStream(new MediaStream(remoteStreamObjRef.current.getTracks()));
              }
            };

            pc.oniceconnectionstatechange = () => {
              const state = pc.iceConnectionState;
              console.log('[WebRTC Receiver] ICE State:', state);
              setIceState(state);
              if (state === 'disconnected') {
                if (typeof pc.restartIce === 'function') pc.restartIce();
                setTimeout(() => {
                  if (pcRef.current === pc && ['disconnected', 'failed'].includes(pc.iceConnectionState)) {
                    notify.error('Call connection lost.');
                    endCall('network_error');
                  }
                }, 8000);
              } else if (state === 'failed') {
                console.error('[WebRTC] ICE Connection Failed');
                notify.error('Unable to establish direct audio/video connection (NAT/firewall).');
                endCall('network_error');
              }
            };
          }

          await pc.setRemoteDescription(new RTCSessionDescription(signal));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          socket.emit('call:signal', { targetId, signal: { type: answer.type, sdp: answer.sdp } });

          // Process queued ICE candidates
          pendingCandidatesRef.current.forEach(async (c) => {
            try { await pc.addIceCandidate(new RTCIceCandidate(c)); } catch (e) { console.error(e) }
          });
          pendingCandidatesRef.current = [];
        } 
        else if (signal.type === 'answer') {
          if (pcRef.current) {
            await pcRef.current.setRemoteDescription(new RTCSessionDescription(signal));
            // Process queued ICE candidates
            pendingCandidatesRef.current.forEach(async (c) => {
              try { await pcRef.current.addIceCandidate(new RTCIceCandidate(c)); } catch (e) { console.error(e) }
            });
            pendingCandidatesRef.current = [];
          }
        } 
        else if (signal.type === 'ice') {
          if (pcRef.current && pcRef.current.remoteDescription && signal.candidate) {
            await pcRef.current.addIceCandidate(new RTCIceCandidate(signal.candidate));
          } else if (signal.candidate) {
            // Queue ICE candidates that arrive before remote description is set
            pendingCandidatesRef.current.push(signal.candidate);
          }
        }
      } catch (err) {
        console.error('Signal handling error:', err);
      }
    };

    const handleEnded = ({ reason }) => {
      console.log('[CallContext] Call ended by remote. Reason:', reason);
      if (callInfoRef.current?.isInitiator && callStatusRef.current === 'outgoing') {
        const targetId = callInfoRef.current.targetId;
        const status = reason === 'rejected' ? 'rejected' : 'missed';
        socket.emit('message:send', {
          receiverId: targetId,
          content: JSON.stringify({ type: callInfoRef.current.isVideo ? 'video' : 'audio', status, duration: '0:00' }),
          messageType: 'call-log',
        });
      }
      resetCall();
    };

    const handleError = (data) => {
      console.error('[CallContext] Call error:', data.message);
      notify.error(data.message || 'Call could not be completed.');
      resetCall();
    };

    socket.on('call:incoming', handleIncoming);
    socket.on('call:accepted', handleAnswered);
    socket.on('call:signal', handleSignal);
    socket.on('call:ended', handleEnded);
    socket.on('call:error', handleError);

    return () => {
      socket.off('call:incoming', handleIncoming);
      socket.off('call:accepted', handleAnswered);
      socket.off('call:signal', handleSignal);
      socket.off('call:ended', handleEnded);
      socket.off('call:error', handleError);
    };
  }, [socket, isConnected]);

  const startCall = async (targetId, isVideo = true, targetName = 'User') => {
    if (!targetId || callStatusRef.current !== 'idle') return;
    if (!socket || !isConnected) {
      notify.error('Call server is connecting. Please wait a moment and try again.');
      return;
    }
    try {
      let stream;
      const audioConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: isVideo, audio: audioConstraints });
      } catch (mediaErr) {
        console.warn('Failed to get requested media, trying audio only...', mediaErr);
        if (isVideo) {
          stream = await navigator.mediaDevices.getUserMedia({ video: false, audio: audioConstraints });
          isVideo = false;
          notify.warning('Camera unavailable. Starting audio call instead.');
        } else {
          throw mediaErr;
        }
      }
      stream.getAudioTracks().forEach(t => { t.enabled = true; });
      
      setLocalStream(stream);
      localStreamRef.current = stream; 
      setCallInfo({ targetId: String(targetId), targetName, isVideo, isInitiator: true });
      setCallStatus('outgoing');
      playRingtone();
      
      socket.emit('call:request', {
        receiverId: String(targetId),
        callerName: user?.name || 'Unknown',
        isVideo
      });
    } catch (err) {
      console.error('Failed to get local media:', err);
      notify.error('Could not access microphone. Please check browser permissions.');
    }
  };

  const acceptCall = async () => {
    const incCall = incomingCallRef.current;
    if (!incCall || !socket) return;
    try {
      stopRingtone();
      let stream;
      const audioConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: incCall.isVideo, audio: audioConstraints });
      } catch (mediaErr) {
        console.warn('Failed to get requested media on answer, trying audio only...', mediaErr);
        if (incCall.isVideo) {
          stream = await navigator.mediaDevices.getUserMedia({ video: false, audio: audioConstraints });
          incCall.isVideo = false;
          notify.warning('Camera unavailable. Answering with audio only.');
        } else {
          throw mediaErr;
        }
      }
      stream.getAudioTracks().forEach(t => { t.enabled = true; });
      
      setLocalStream(stream);
      localStreamRef.current = stream; 
      setCallInfo({ targetId: incCall.callerId, isVideo: incCall.isVideo, isInitiator: false });
      setCallStatus('connected');
      
      socket.emit('call:answer', {
        callerId: incCall.callerId
      });
    } catch (err) {
      console.error('Failed to get local media on answer:', err);
      notify.error('Could not access microphone to answer the call. It may be blocked or in use.');
      rejectCall();
    }
  };

  const rejectCall = () => {
    const incCall = incomingCallRef.current;
    if (!incCall || !socket) return;
    socket.emit('call:end', { targetId: incCall.callerId, reason: 'rejected' });
    resetCall();
  };

  const endCall = (reason = 'ended') => {
    const targetId = callInfoRef.current?.targetId || incomingCallRef.current?.callerId;
    if (targetId && socket) {
      socket.emit('call:end', { targetId, reason });
      if (callInfoRef.current?.isInitiator && callStatusRef.current === 'outgoing') {
        socket.emit('message:send', {
          receiverId: targetId,
          content: JSON.stringify({ type: callInfoRef.current.isVideo ? 'video' : 'audio', status: 'missed', duration: '0:00' }),
          messageType: 'call-log',
        });
      }
    }
    resetCall();
  };

  const toggleVideo = () => {
    if (localStreamRef.current) {
      localStreamRef.current.getVideoTracks().forEach(track => {
        track.enabled = !track.enabled;
      });
    }
  };

  const toggleAudio = () => {
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach(track => {
        track.enabled = !track.enabled;
      });
    }
  };

  const value = {
    callStatus,
    iceState,
    isCalling: callStatus !== 'idle',
    incomingCall,
    callInfo,
    localStream,
    remoteStream,
    startCall,
    acceptCall,
    rejectCall,
    endCall,
    toggleVideo,
    toggleAudio
  };

  return <CallContext.Provider value={value}>{children}</CallContext.Provider>;
};

