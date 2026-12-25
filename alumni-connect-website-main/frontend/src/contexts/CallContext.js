import React, { createContext, useContext, useEffect, useState, useRef, useCallback } from 'react';
import notify from '../utils/notify';
import api from '../utils/api';
import { useSocket } from './SocketContext';
import { useAuth } from './AuthContext';

const CallContext = createContext();

export const useCall = () => {
  const ctx = useContext(CallContext);
  if (!ctx) throw new Error('useCall must be inside CallProvider');
  return ctx;
};

export const useOptionalCall = () => useContext(CallContext) || {};

const FALLBACK_ICE_SERVERS = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' }
  ],
  iceCandidatePoolSize: 10
};

/**
 * Maps internal 14-state lifecycle to legacy 4-state `callStatus` for backwards compatibility:
 * 'idle' | 'ringing' | 'outgoing' | 'connected'
 */
function deriveLegacyStatus(callState) {
  switch (callState) {
    case 'ringing':
    case 'accepting':
      return 'ringing';
    case 'requesting_media':
    case 'initiating':
      return 'outgoing';
    case 'connecting':
    case 'connected':
    case 'reconnecting':
    case 'ending':
      return 'connected';
    default:
      return 'idle';
  }
}

export const CallProvider = ({ children }) => {
  const { socket, isConnected } = useSocket();
  const { user } = useAuth();

  // 14-state WebRTC Call State Machine:
  // idle | requesting_media | initiating | ringing | accepting | connecting | connected |
  // reconnecting | ending | ended | rejected | missed | busy | failed
  const [callState, setCallState] = useState('idle');
  const [iceState, setIceState] = useState('new');
  const [networkQuality, setNetworkQuality] = useState('good'); // excellent | good | poor
  const [turnMeta, setTurnMeta] = useState({ turnConfigured: false, turnProvider: 'stun-only' });
  const [callDiagnostics, setCallDiagnostics] = useState({
    lastCallId: null,
    lastErrorCode: null,
    lastErrorMessage: null,
    lastInitiatedAt: null,
    lastEndedAt: null,
    ackTimeoutCount: 0,
  });
  const [incomingCall, setIncomingCall] = useState(null);
  const [callInfo, setCallInfo] = useState(null);

  const [localStream, setLocalStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const [facingMode, setFacingMode] = useState('user');
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [audioOutputs, setAudioOutputs] = useState([]);
  const [selectedAudioOutputId, setSelectedAudioOutputId] = useState('default');
  const [isSpeakerOn, setIsSpeakerOn] = useState(true);
  const [groupCallSession, setGroupCallSession] = useState(null);
  const [incomingGroupCall, setIncomingGroupCall] = useState(null);
  const [activeGroupCallsById, setActiveGroupCallsById] = useState({});

  const remoteStreamObjRef = useRef(new MediaStream());
  const pcRef = useRef(null);
  const screenStreamRef = useRef(null);
  const wakeLockRef = useRef(null);
  const ringtoneRef = useRef(null);
  const ringTimeoutRef = useRef(null);
  const callRequestTimeoutRef = useRef(null);
  const disconnectGraceRef = useRef(null);
  const statsIntervalRef = useRef(null);
  const lastHandledErrorCallIdRef = useRef(null);

  const callInfoRef = useRef(null);
  const incomingCallRef = useRef(null);
  const incomingGroupCallRef = useRef(null);
  const groupCallSessionRef = useRef(null);
  const localStreamRef = useRef(null);
  const callStateRef = useRef('idle');
  const pendingCandidatesRef = useRef([]);
  const seenCandidatesRef = useRef(new Set());
  const makingOfferRef = useRef(false);

  useEffect(() => { callInfoRef.current = callInfo; }, [callInfo]);
  useEffect(() => { incomingCallRef.current = incomingCall; }, [incomingCall]);
  useEffect(() => { incomingGroupCallRef.current = incomingGroupCall; }, [incomingGroupCall]);
  useEffect(() => { groupCallSessionRef.current = groupCallSession; }, [groupCallSession]);
  useEffect(() => { localStreamRef.current = localStream; }, [localStream]);
  useEffect(() => { callStateRef.current = callState; }, [callState]);

  const clearTimers = () => {
    if (ringTimeoutRef.current) { clearTimeout(ringTimeoutRef.current); ringTimeoutRef.current = null; }
    if (callRequestTimeoutRef.current) { clearTimeout(callRequestTimeoutRef.current); callRequestTimeoutRef.current = null; }
    if (disconnectGraceRef.current) { clearTimeout(disconnectGraceRef.current); disconnectGraceRef.current = null; }
    if (statsIntervalRef.current) { clearInterval(statsIntervalRef.current); statsIntervalRef.current = null; }
  };

  const stopRingtone = () => {
    if (ringtoneRef.current) {
      ringtoneRef.current.pause();
      ringtoneRef.current.currentTime = 0;
    }
  };

  const playRingtone = () => {
    ringtoneRef.current?.play().catch(() => {});
  };

  const cleanupMedia = useCallback(() => {
    clearTimers();
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach(t => t.stop());
      screenStreamRef.current = null;
    }
    setIsScreenSharing(false);
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach(track => track.stop());
      localStreamRef.current = null;
      setLocalStream(null);
    }
    setRemoteStream(null);
    remoteStreamObjRef.current = new MediaStream();
    if (pcRef.current) {
      try {
        pcRef.current.onicecandidate = null;
        pcRef.current.ontrack = null;
        pcRef.current.oniceconnectionstatechange = null;
        pcRef.current.close();
      } catch (e) { /* ignore close errors */ }
      pcRef.current = null;
    }
    pendingCandidatesRef.current = [];
    seenCandidatesRef.current = new Set();
    makingOfferRef.current = false;
  }, []);

  const resetCall = useCallback((terminalState = 'idle') => {
    stopRingtone();
    cleanupMedia();
    setIceState('new');
    setNetworkQuality('good');
    setIncomingCall(null);
    incomingCallRef.current = null;
    setCallInfo(null);
    callInfoRef.current = null;
    if (terminalState === 'idle') {
      setCallState('idle');
      callStateRef.current = 'idle';
    } else {
      setCallState(terminalState);
      callStateRef.current = terminalState;
      setTimeout(() => {
        setCallState(prev => (['ended', 'rejected', 'missed', 'busy', 'failed'].includes(prev) ? 'idle' : prev));
      }, 600);
    }
  }, [cleanupMedia]);

  useEffect(() => {
    ringtoneRef.current = new Audio('/ringtone.mp3');
    ringtoneRef.current.loop = true;

    const refreshAudioDevices = async () => {
      try {
        if (!navigator.mediaDevices?.enumerateDevices) return;
        const devices = await navigator.mediaDevices.enumerateDevices();
        setAudioOutputs(devices.filter(d => d.kind === 'audiooutput'));
      } catch (e) { /* permissions may not be granted yet */ }
    };
    refreshAudioDevices();

    const handleDeviceChange = () => {
      refreshAudioDevices();
    };
    navigator.mediaDevices?.addEventListener?.('devicechange', handleDeviceChange);

    const handleVisibilityChange = () => {
      if (!document.hidden && pcRef.current) {
        const st = pcRef.current.iceConnectionState;
        if (st === 'disconnected' && typeof pcRef.current.restartIce === 'function') {
          setCallState('reconnecting');
          pcRef.current.restartIce();
        }
      }
    };
    document.addEventListener?.('visibilitychange', handleVisibilityChange);

    return () => {
      navigator.mediaDevices?.removeEventListener?.('devicechange', handleDeviceChange);
      document.removeEventListener?.('visibilitychange', handleVisibilityChange);
      stopRingtone();
      cleanupMedia();
    };
  }, [cleanupMedia]);

  // Keep screen awake & toggle Android WebView communication audio mode during active calls
  useEffect(() => {
    const inActiveCall = callState !== 'idle' || Boolean(groupCallSession);
    if (typeof window !== 'undefined' && window.AlumnexAndroidCall?.setInCall) {
      try {
        window.AlumnexAndroidCall.setInCall(inActiveCall, Boolean(isSpeakerOn));
      } catch { /* ignore bridge invocation errors */ }
    }

    let cancelled = false;
    const acquireWakeLock = async () => {
      if (!inActiveCall) {
        if (wakeLockRef.current) {
          wakeLockRef.current.release().catch(() => {});
          wakeLockRef.current = null;
        }
        return;
      }
      if (navigator.wakeLock?.request && !wakeLockRef.current) {
        try {
          const sentinel = await navigator.wakeLock.request('screen');
          if (cancelled) {
            sentinel.release().catch(() => {});
          } else {
            wakeLockRef.current = sentinel;
          }
        } catch { /* wakeLock may require HTTPS or user gesture */ }
      }
    };
    acquireWakeLock();

    return () => {
      cancelled = true;
      if (!inActiveCall && wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
    };
  }, [callState, groupCallSession, isSpeakerOn]);

  const toggleSpeaker = useCallback(() => {
    setIsSpeakerOn((prev) => {
      const next = !prev;
      const inActiveCall = callStateRef.current !== 'idle' || Boolean(groupCallSessionRef.current);
      if (inActiveCall && typeof window !== 'undefined' && window.AlumnexAndroidCall?.setInCall) {
        try {
          window.AlumnexAndroidCall.setInCall(true, next);
        } catch { /* ignore bridge invocation errors */ }
      }
      return next;
    });
  }, []);

  const fetchDynamicIceServers = useCallback(async () => {
    const hasTurnUrl = (urls) => {
      if (Array.isArray(urls)) return urls.some(u => /^turns?:/i.test(String(u).trim()));
      return /^turns?:/i.test(String(urls || '').trim());
    };
    const forceRelay = typeof window !== 'undefined' && (
      sessionStorage.getItem('alumnex_force_turn_relay') === '1' ||
      new URLSearchParams(window.location.search).get('forceRelay') === '1'
    );
    try {
      const res = await api.get('/calls/ice-config');
      const data = res.data || {};
      const servers = Array.isArray(data.iceServers) ? data.iceServers : [];
      const turnServers = servers.filter(entry => hasTurnUrl(entry?.urls));
      const hasUsableTurn = Boolean(data.turnConfigured) && turnServers.length > 0;

      if (forceRelay && !hasUsableTurn) {
        api.post('/calls/telemetry', { event: 'turn_allocation_failed' }).catch(() => {});
        setTurnMeta({
          turnConfigured: false,
          turnProvider: data.turnProvider || 'stun-only',
          configuredProvider: data.configuredProvider || data.turnProvider || 'stun-only',
          turnStatus: data.turnStatus || 'unavailable',
          degraded: true,
          turnError: data.turnError || 'TURN relay credentials unavailable for relay-only mode',
          candidateType: null,
          rttMs: null,
          iceTransportPolicy: 'relay'
        });
        return {
          relayUnavailable: true,
          reason: data.turnError || 'TURN relay credentials unavailable. Cannot complete relay-only call.'
        };
      }

      if (servers.length > 0) {
        const useRelayOnly = forceRelay && hasUsableTurn;
        const isDegraded = Boolean(data.degraded || data.turnStatus === 'degraded' || data.turnStatus === 'configuration_error');
        if (isDegraded && !forceRelay) {
          notify.warning('TURN relay is degraded; direct peer-to-peer fallback may fail on restricted networks.');
        }

        setTurnMeta({
          turnConfigured: hasUsableTurn,
          turnProvider: data.turnProvider || 'stun-only',
          configuredProvider: data.configuredProvider || data.turnProvider || 'stun-only',
          turnStatus: data.turnStatus || (hasUsableTurn ? 'healthy' : 'unconfigured'),
          degraded: isDegraded,
          turnError: data.turnError || null,
          candidateType: null,
          rttMs: null,
          iceTransportPolicy: useRelayOnly ? 'relay' : 'all'
        });

        return {
          iceServers: useRelayOnly ? turnServers : servers,
          iceCandidatePoolSize: 10,
          iceTransportPolicy: useRelayOnly ? 'relay' : 'all'
        };
      }
    } catch (err) {
      console.warn('[CallContext] Dynamic ICE config unavailable:', err.message);
      if (forceRelay) {
        api.post('/calls/telemetry', { event: 'turn_allocation_failed' }).catch(() => {});
        setTurnMeta({
          turnConfigured: false,
          turnProvider: 'stun-only',
          turnStatus: 'degraded',
          degraded: true,
          turnError: 'ICE configuration endpoint unreachable',
          candidateType: null,
          rttMs: null,
          iceTransportPolicy: 'relay'
        });
        return {
          relayUnavailable: true,
          reason: 'Could not obtain TURN relay credentials for relay-only mode.'
        };
      }
    }

    setTurnMeta({
      turnConfigured: false,
      turnProvider: 'stun-only',
      turnStatus: 'degraded',
      degraded: true,
      turnError: 'Using emergency STUN fallback',
      candidateType: null,
      rttMs: null,
      iceTransportPolicy: 'all'
    });
    return FALLBACK_ICE_SERVERS;
  }, []);

  const attachPeerListeners = useCallback((pc, targetId, callId, isInitiator) => {
    pc.onicecandidate = (e) => {
      if (e.candidate && socket) {
        const candidatePayload = typeof e.candidate.toJSON === 'function' ? e.candidate.toJSON() : e.candidate;
        socket.emit('call:signal', {
          callId,
          targetId,
          signal: { type: 'ice', candidate: candidatePayload }
        });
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
      setIceState(state);

      if (state === 'connected' || state === 'completed') {
        if (disconnectGraceRef.current) {
          clearTimeout(disconnectGraceRef.current);
          disconnectGraceRef.current = null;
        }
        setCallState('connected');
        if (callId && socket) {
          socket.emit('call:connected', { callId });
        }
        // Start periodic stats polling for real network quality indicator
        if (!statsIntervalRef.current) {
          statsIntervalRef.current = setInterval(async () => {
            if (!pcRef.current) return;
            try {
              const stats = await pcRef.current.getStats();
              let selectedPair = null;
              const localCandidates = new Map();
              stats.forEach((report) => {
                if (report.type === 'local-candidate') {
                  localCandidates.set(report.id, report);
                }
                if (report.type === 'candidate-pair' && (report.state === 'succeeded' || report.nominated)) {
                  selectedPair = report;
                }
              });
              if (selectedPair) {
                const cand = localCandidates.get(selectedPair.localCandidateId);
                const rttMs = typeof selectedPair.currentRoundTripTime === 'number'
                  ? Math.round(selectedPair.currentRoundTripTime * 1000)
                  : null;
                if (rttMs !== null) {
                  setNetworkQuality(rttMs < 150 ? 'excellent' : rttMs < 400 ? 'good' : 'poor');
                }
                setTurnMeta(prev => ({
                  ...prev,
                  candidateType: cand?.candidateType || prev.candidateType || null,
                  rttMs
                }));
              }
            } catch (err) { /* ignore stats polling errors */ }
          }, 3000);
        }
      } else if (state === 'disconnected') {
        setCallState('reconnecting');
        if (typeof pc.restartIce === 'function') pc.restartIce();
        if (!disconnectGraceRef.current) {
          disconnectGraceRef.current = setTimeout(() => {
            if (pcRef.current === pc && ['disconnected', 'failed'].includes(pc.iceConnectionState)) {
              notify.error('Call connection lost.');
              socket?.emit('call:end', { callId, targetId, reason: 'network_error' });
              resetCall('failed');
            }
          }, 8000);
        }
      } else if (state === 'failed') {
        api.post('/calls/telemetry', { event: 'ice_connection_failed' }).catch(() => {});
        notify.error('Media connection failed. A TURN relay may be required on restricted networks.');
        socket?.emit('call:end', { callId, targetId, reason: 'network_error' });
        resetCall('failed');
      }
    };

    pc.onconnectionstatechange = () => {
      if (pcRef.current !== pc) return;
      const connState = pc.connectionState;
      if (connState === 'connected') {
        if (disconnectGraceRef.current) {
          clearTimeout(disconnectGraceRef.current);
          disconnectGraceRef.current = null;
        }
        setCallState('connected');
        if (callId && socket) {
          socket.emit('call:connected', { callId });
        }
      } else if (connState === 'failed') {
        api.post('/calls/telemetry', { event: 'call_connection_failed' }).catch(() => {});
        if (!disconnectGraceRef.current) {
          disconnectGraceRef.current = setTimeout(() => {
            if (pcRef.current === pc && pc.connectionState === 'failed') {
              notify.error('Call media transport failed. Please try again.');
              socket?.emit('call:end', { callId, targetId, reason: 'network_error' });
              resetCall('failed');
            }
          }, 5000);
        }
      }
    };

    pc.onnegotiationneeded = async () => {
      if (!isInitiator || pc.signalingState !== 'stable' || makingOfferRef.current) return;
      try {
        makingOfferRef.current = true;
        const offer = await pc.createOffer({
          offerToReceiveAudio: true,
          offerToReceiveVideo: Boolean(callInfoRef.current?.isVideo)
        });
        await pc.setLocalDescription(offer);
        socket?.emit('call:signal', {
          callId,
          targetId,
          signal: { type: offer.type, sdp: offer.sdp }
        });
      } catch (err) {
        console.error('Negotiation error:', err);
      } finally {
        makingOfferRef.current = false;
      }
    };
  }, [socket, resetCall]);

  useEffect(() => {
    if (!socket || !isConnected) return;

    const handleIncoming = (data) => {
      if (!data?.callId) return;
      // Ignore duplicate ring delivery for the exact same active/incoming callId
      if (
        incomingCallRef.current?.callId === data.callId ||
        callInfoRef.current?.callId === data.callId
      ) {
        return;
      }
      if (callStateRef.current !== 'idle') {
        socket.emit('call:end', { callId: data.callId, targetId: data.callerId, reason: 'busy' });
        return;
      }
      setIncomingCall(data);
      setCallState('ringing');
      playRingtone();
    };

    const handleAnswered = async (data) => {
      stopRingtone();
      if (ringTimeoutRef.current) { clearTimeout(ringTimeoutRef.current); ringTimeoutRef.current = null; }
      setCallState('connecting');

      const targetId = callInfoRef.current?.targetId;
      const callId = data?.callId || callInfoRef.current?.callId;
      if (!targetId) return;

      if (callInfoRef.current && callId && !callInfoRef.current.callId) {
        setCallInfo(prev => (prev ? { ...prev, callId } : prev));
      }

      const iceConfig = await fetchDynamicIceServers();
      if (
        callStateRef.current === 'idle' ||
        callStateRef.current === 'ending' ||
        (callId && callInfoRef.current?.callId && callInfoRef.current.callId !== callId)
      ) {
        return;
      }
      if (!iceConfig || iceConfig.relayUnavailable) {
        notify.error(iceConfig?.reason || 'Relay-only call aborted: TURN credentials unavailable.');
        socket.emit('call:end', { callId, targetId, reason: 'network_error' });
        resetCall('failed');
        return;
      }

      const pc = new RTCPeerConnection(iceConfig);
      pcRef.current = pc;
      attachPeerListeners(pc, targetId, callId, true);

      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach(track => pc.addTrack(track, localStreamRef.current));
      }

      try {
        makingOfferRef.current = true;
        const offer = await pc.createOffer({
          offerToReceiveAudio: true,
          offerToReceiveVideo: Boolean(callInfoRef.current?.isVideo)
        });
        await pc.setLocalDescription(offer);
        socket.emit('call:signal', {
          callId,
          targetId,
          signal: { type: offer.type, sdp: offer.sdp }
        });
      } catch (err) {
        console.error('Error creating initial offer:', err);
      } finally {
        makingOfferRef.current = false;
      }
    };

    const handleSignal = async ({ callId, fromUserId, signal }) => {
      if (!signal) return;
      const activeCallId = callId || callInfoRef.current?.callId || incomingCallRef.current?.callId;
      const targetId = fromUserId || incomingCallRef.current?.callerId || callInfoRef.current?.targetId;
      if (!targetId) return;

      try {
        if (signal.type === 'offer') {
          let pc = pcRef.current;
          if (!pc) {
            const iceConfig = await fetchDynamicIceServers();
            if (
              callStateRef.current === 'idle' ||
              callStateRef.current === 'ending' ||
              (activeCallId && callInfoRef.current?.callId && callInfoRef.current.callId !== activeCallId)
            ) {
              return;
            }
            if (!iceConfig || iceConfig.relayUnavailable) {
              notify.error(iceConfig?.reason || 'Relay-only call aborted: TURN credentials unavailable.');
              socket.emit('call:end', { callId: activeCallId, targetId, reason: 'network_error' });
              resetCall('failed');
              return;
            }
            pc = new RTCPeerConnection(iceConfig);
            pcRef.current = pc;
            attachPeerListeners(pc, targetId, activeCallId, false);
            if (localStreamRef.current) {
              localStreamRef.current.getTracks().forEach(track => pc.addTrack(track, localStreamRef.current));
            }
          }

          // Robust Perfect Negotiation collision handling
          const isInitiator = Boolean(callInfoRef.current?.isInitiator);
          const offerCollision = makingOfferRef.current || pc.signalingState !== 'stable';
          if (offerCollision && isInitiator) {
            return;
          }
          if (offerCollision && pc.signalingState !== 'stable' && typeof pc.setLocalDescription === 'function') {
            await Promise.all([
              pc.setLocalDescription({ type: 'rollback' }),
              pc.setRemoteDescription(new RTCSessionDescription(signal))
            ]);
          } else {
            await pc.setRemoteDescription(new RTCSessionDescription(signal));
          }
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          socket.emit('call:signal', {
            callId: activeCallId,
            targetId,
            signal: { type: answer.type, sdp: answer.sdp }
          });

          for (const c of pendingCandidatesRef.current) {
            try { await pc.addIceCandidate(new RTCIceCandidate(c)); } catch (e) { /* skip invalid candidate */ }
          }
          pendingCandidatesRef.current = [];
        } else if (signal.type === 'answer') {
          if (pcRef.current && pcRef.current.signalingState !== 'stable') {
            await pcRef.current.setRemoteDescription(new RTCSessionDescription(signal));
            for (const c of pendingCandidatesRef.current) {
              try { await pcRef.current.addIceCandidate(new RTCIceCandidate(c)); } catch (e) { /* skip invalid candidate */ }
            }
            pendingCandidatesRef.current = [];
          }
        } else if (signal.type === 'ice' && signal.candidate) {
          const candKey = `${signal.candidate.candidate || ''}|${signal.candidate.sdpMid || ''}`;
          if (seenCandidatesRef.current.has(candKey)) return;
          seenCandidatesRef.current.add(candKey);

          if (pcRef.current && pcRef.current.remoteDescription) {
            await pcRef.current.addIceCandidate(new RTCIceCandidate(signal.candidate));
          } else {
            pendingCandidatesRef.current.push(signal.candidate);
          }
        }
      } catch (err) {
        console.error('Signal handling error:', err);
      }
    };

    const handleEnded = ({ reason }) => {
      if (reason === 'rejected') notify.info('Call declined');
      else if (reason === 'busy') notify.info('User is busy on another call');
      else if (reason === 'missed') notify.info('No answer');
      const terminal = ['rejected', 'busy', 'missed', 'network_error'].includes(reason)
        ? (reason === 'network_error' ? 'failed' : reason)
        : 'ended';
      resetCall(terminal);
    };

    const handleError = (data) => {
      if (data?.callId && lastHandledErrorCallIdRef.current === data.callId) {
        return;
      }
      if (data?.callId) {
        lastHandledErrorCallIdRef.current = data.callId;
      }
      const code = data?.code || null;
      const msg = data?.message || 'Call could not be completed.';
      setCallDiagnostics((prev) => ({
        ...prev,
        lastErrorCode: code,
        lastErrorMessage: msg,
        lastEndedAt: new Date().toISOString(),
      }));
      if (code === 'CALL_RECIPIENT_BUSY') {
        notify.info(msg);
        resetCall('busy');
      } else {
        notify.error(msg);
        resetCall('failed');
      }
    };

    const handleGroupCallStarted = (data) => {
      if (!data?.groupId) return;
      const gid = String(data.groupId).replace(/^group_/, '');
      setActiveGroupCallsById(prev => ({
        ...prev,
        [gid]: {
          callId: data.callId,
          groupId: gid,
          groupName: data.groupName,
          groupAvatar: data.groupAvatar || null,
          callType: data.callType || 'audio',
          participantCount: data.participantCount || 1,
          startedBy: data.startedBy || null
        }
      }));

      // Present dedicated incoming group call prompt if not already in a call or ring
      if (
        !groupCallSessionRef.current &&
        callStateRef.current === 'idle' &&
        incomingGroupCallRef.current?.callId !== data.callId
      ) {
        setIncomingGroupCall({
          callId: data.callId,
          groupId: gid,
          groupName: data.groupName || 'Group',
          groupAvatar: data.groupAvatar || null,
          callType: data.callType || 'audio',
          participantCount: data.participantCount || 1,
          startedBy: data.startedBy || null
        });
        playRingtone();
      }
    };

    const handleGroupCallParticipants = (data) => {
      if (!data?.groupId) return;
      const gid = String(data.groupId).replace(/^group_/, '');
      const count = Number(data.participantCount) || 1;
      setActiveGroupCallsById(prev => prev[gid] ? { ...prev, [gid]: { ...prev[gid], participantCount: count } } : prev);
      setIncomingGroupCall(prev => (prev && prev.groupId === gid ? { ...prev, participantCount: count } : prev));
      setGroupCallSession(prev => (prev && String(prev.callId) === String(data.callId) ? { ...prev, participantCount: count } : prev));
    };

    const handleGroupCallEnded = (data) => {
      if (!data?.groupId) return;
      const gid = String(data.groupId).replace(/^group_/, '');
      setActiveGroupCallsById(prev => {
        if (!prev[gid]) return prev;
        const next = { ...prev };
        delete next[gid];
        return next;
      });
      setIncomingGroupCall(prev => {
        if (prev && prev.groupId === gid) {
          stopRingtone();
          return null;
        }
        return prev;
      });
    };

    const handleGroupRemoved = (data) => {
      const removedGroupId = String(data?.groupId || '').replace(/^group_/, '');
      if (!removedGroupId) return;
      if (groupCallSessionRef.current && String(groupCallSessionRef.current.groupId || '').replace(/^group_/, '') === removedGroupId) {
        setGroupCallSession(null);
        notify.error('You were removed from the group call.');
      }
      setIncomingGroupCall(prev => {
        if (prev && prev.groupId === removedGroupId) {
          stopRingtone();
          return null;
        }
        return prev;
      });
    };

    socket.on('call:incoming', handleIncoming);
    socket.on('call:accepted', handleAnswered);
    socket.on('call:signal', handleSignal);
    socket.on('call:ended', handleEnded);
    socket.on('call:error', handleError);
    socket.on('group:call:started', handleGroupCallStarted);
    socket.on('group:call:participants', handleGroupCallParticipants);
    socket.on('group:call:ended', handleGroupCallEnded);
    socket.on('group:removed', handleGroupRemoved);

    return () => {
      socket.off('call:incoming', handleIncoming);
      socket.off('call:accepted', handleAnswered);
      socket.off('call:signal', handleSignal);
      socket.off('call:ended', handleEnded);
      socket.off('call:error', handleError);
      socket.off('group:call:started', handleGroupCallStarted);
      socket.off('group:call:participants', handleGroupCallParticipants);
      socket.off('group:call:ended', handleGroupCallEnded);
      socket.off('group:removed', handleGroupRemoved);
    };
  }, [socket, isConnected, attachPeerListeners, resetCall, fetchDynamicIceServers]);

  const startCall = async (targetId, isVideo = true, targetName = 'User', targetPhoto = null) => {
    if (!targetId || callStateRef.current !== 'idle') return;
    if (!socket || !isConnected) {
      notify.error('Real-time call server is connecting. Please try again.');
      return;
    }

    setCallState('requesting_media');
    const audioConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
    try {
      let stream;
      let resolvedVideo = Boolean(isVideo);
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: resolvedVideo ? { facingMode } : false,
          audio: audioConstraints
        });
      } catch (mediaErr) {
        if (resolvedVideo) {
          stream = await navigator.mediaDevices.getUserMedia({ video: false, audio: audioConstraints });
          resolvedVideo = false;
          notify.warning('Camera unavailable or denied. Starting voice call instead.');
        } else {
          throw mediaErr;
        }
      }

      if (!stream.getAudioTracks || stream.getAudioTracks().length === 0) {
        stream.getTracks?.().forEach(t => t.stop());
        throw Object.assign(new Error('No microphone audio track available'), { name: 'NotFoundError' });
      }
      setIsSpeakerOn(resolvedVideo);
      stream.getTracks().forEach(t => {
        t.enabled = true;
        t.onended = () => {
          if (callStateRef.current === 'connected' || callStateRef.current === 'connecting') {
            notify.warning(`${t.kind === 'video' ? 'Camera' : 'Microphone'} disconnected during call.`);
          }
        };
      });
      const callId = (typeof crypto !== 'undefined' && crypto.randomUUID)
        ? crypto.randomUUID()
        : `call_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

      setLocalStream(stream);
      localStreamRef.current = stream;
      const nextCallInfo = { callId, targetId: String(targetId), targetName, targetPhoto, isVideo: resolvedVideo, isInitiator: true };
      setCallInfo(nextCallInfo);
      callInfoRef.current = nextCallInfo;
      setCallDiagnostics((prev) => ({
        ...prev,
        lastCallId: callId,
        lastErrorCode: null,
        lastErrorMessage: null,
        lastInitiatedAt: new Date().toISOString(),
      }));
      setCallState('initiating');
      callStateRef.current = 'initiating';
      playRingtone();

      let ackSettled = false;
      callRequestTimeoutRef.current = setTimeout(() => {
        if (ackSettled) return;
        ackSettled = true;
        if (callInfoRef.current?.callId === callId && callStateRef.current === 'initiating') {
          lastHandledErrorCallIdRef.current = callId;
          setCallDiagnostics((prev) => ({
            ...prev,
            lastErrorCode: 'CALL_ACK_TIMEOUT',
            lastErrorMessage: 'Call request timed out waiting for signaling acknowledgement.',
            lastEndedAt: new Date().toISOString(),
            ackTimeoutCount: (prev.ackTimeoutCount || 0) + 1,
          }));
          socket.emit('call:end', { callId, targetId: String(targetId), reason: 'network_error' });
          notify.error('Call server did not respond in time. Please try again.');
          resetCall('failed');
        }
      }, 10000);

      socket.emit('call:request', {
        callId,
        receiverId: String(targetId),
        callerName: user?.name || 'Unknown',
        isVideo: resolvedVideo
      }, (ack) => {
        if (ackSettled) return;
        ackSettled = true;
        if (callRequestTimeoutRef.current) {
          clearTimeout(callRequestTimeoutRef.current);
          callRequestTimeoutRef.current = null;
        }
        if (callInfoRef.current?.callId !== callId) return;

        if (!ack || !ack.ok) {
          lastHandledErrorCallIdRef.current = callId;
          const code = ack?.code || null;
          const reason = ack?.reason || null;
          const errMessage = ack?.message || (
            reason === 'busy'
              ? 'User is currently in another call.'
              : reason === 'offline'
                ? 'User is currently offline.'
                : 'Failed to initiate call.'
          );
          setCallDiagnostics((prev) => ({
            ...prev,
            lastErrorCode: code || reason || 'CALL_INITIATION_FAILED',
            lastErrorMessage: errMessage,
            lastEndedAt: new Date().toISOString(),
          }));
          if (reason === 'busy' || code === 'CALL_RECIPIENT_BUSY') {
            notify.info(errMessage);
            resetCall('busy');
          } else {
            notify.error(errMessage);
            resetCall('failed');
          }
        }
      });

      // 45-second missed call ring timeout
      ringTimeoutRef.current = setTimeout(() => {
        if (callStateRef.current === 'initiating') {
          socket.emit('call:end', { callId, targetId: String(targetId), reason: 'missed' });
          notify.info('No answer');
          resetCall('missed');
        }
      }, 45000);
    } catch (err) {
      console.error('Media acquisition error:', err);
      const errName = err?.name || '';
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        api.post('/calls/telemetry', { event: 'microphone_permission_denied' }).catch(() => {});
        notify.error('Microphone permission denied. Please enable microphone access in your browser or app settings.');
      } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        notify.error('No working microphone was found on this device.');
      } else if (errName === 'NotReadableError' || errName === 'TrackStartError') {
        notify.error('Your microphone is busy or being used by another app.');
      } else {
        notify.error('Could not access microphone/camera. Please allow device permissions.');
      }
      resetCall('failed');
    }
  };

  const acceptCall = async () => {
    const incCall = incomingCallRef.current;
    if (!incCall || !socket) return;

    setCallState('accepting');
    stopRingtone();
    const audioConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
    let resolvedVideo = Boolean(incCall.isVideo);

    try {
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: resolvedVideo ? { facingMode } : false,
          audio: audioConstraints
        });
      } catch (mediaErr) {
        if (resolvedVideo) {
          stream = await navigator.mediaDevices.getUserMedia({ video: false, audio: audioConstraints });
          resolvedVideo = false;
          notify.warning('Camera unavailable. Answering with voice only.');
        } else {
          throw mediaErr;
        }
      }

      if (!stream.getAudioTracks || stream.getAudioTracks().length === 0) {
        stream.getTracks?.().forEach(t => t.stop());
        throw Object.assign(new Error('No microphone audio track available'), { name: 'NotFoundError' });
      }
      setIsSpeakerOn(resolvedVideo);
      stream.getTracks().forEach(t => {
        t.enabled = true;
        t.onended = () => {
          if (callStateRef.current === 'connected' || callStateRef.current === 'connecting') {
            notify.warning(`${t.kind === 'video' ? 'Camera' : 'Microphone'} disconnected during call.`);
          }
        };
      });
      setLocalStream(stream);
      localStreamRef.current = stream;
      setCallInfo({
        callId: incCall.callId,
        targetId: String(incCall.callerId),
        targetName: incCall.callerName,
        targetPhoto: incCall.callerPhoto || null,
        isVideo: resolvedVideo,
        isInitiator: false
      });
      setCallState('connecting');

      socket.emit('call:answer', {
        callId: incCall.callId,
        callerId: String(incCall.callerId)
      });
    } catch (err) {
      console.error('Failed to get local media on answer:', err);
      const errName = err?.name || '';
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        api.post('/calls/telemetry', { event: 'microphone_permission_denied' }).catch(() => {});
        notify.error('Microphone permission denied. Please enable microphone access to answer calls.');
      } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        notify.error('No working microphone was found on this device.');
      } else if (errName === 'NotReadableError' || errName === 'TrackStartError') {
        notify.error('Your microphone is busy or being used by another app.');
      } else {
        notify.error('Could not access microphone to answer call.');
      }
      rejectCall();
    }
  };

  const rejectCall = () => {
    const incCall = incomingCallRef.current;
    if (!incCall || !socket) return;
    socket.emit('call:end', {
      callId: incCall.callId,
      targetId: String(incCall.callerId),
      reason: 'rejected'
    });
    resetCall('rejected');
  };

  const endCall = (reason = 'ended') => {
    setCallState('ending');
    const targetId = callInfoRef.current?.targetId || incomingCallRef.current?.callerId;
    const callId = callInfoRef.current?.callId || incomingCallRef.current?.callId;
    if (targetId && socket) {
      const resolvedReason = (callStateRef.current === 'initiating' && reason === 'ended') ? 'missed' : reason;
      socket.emit('call:end', { callId, targetId: String(targetId), reason: resolvedReason });
    }
    resetCall('ended');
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

  const switchCamera = async () => {
    if (!localStreamRef.current || !callInfoRef.current?.isVideo) return;
    const nextMode = facingMode === 'user' ? 'environment' : 'user';
    try {
      const newStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { exact: nextMode } }
      }).catch(() => navigator.mediaDevices.getUserMedia({ video: { facingMode: nextMode } }));

      const newVideoTrack = newStream.getVideoTracks()[0];
      if (!newVideoTrack) return;

      const oldVideoTrack = localStreamRef.current.getVideoTracks()[0];
      if (oldVideoTrack) {
        oldVideoTrack.stop();
        localStreamRef.current.removeTrack(oldVideoTrack);
      }
      localStreamRef.current.addTrack(newVideoTrack);

      const sender = pcRef.current?.getSenders()?.find(s => s.track?.kind === 'video');
      if (sender) {
        await sender.replaceTrack(newVideoTrack);
      }
      setLocalStream(new MediaStream(localStreamRef.current.getTracks()));
      setFacingMode(nextMode);
    } catch (err) {
      notify.error('Could not switch camera on this device.');
    }
  };

  const toggleScreenShare = async () => {
    if (!pcRef.current) return;
    if (isScreenSharing) {
      if (screenStreamRef.current) {
        screenStreamRef.current.getTracks().forEach(t => t.stop());
        screenStreamRef.current = null;
      }
      const cameraTrack = localStreamRef.current?.getVideoTracks()[0];
      const sender = pcRef.current.getSenders().find(s => s.track?.kind === 'video');
      if (sender && cameraTrack) {
        await sender.replaceTrack(cameraTrack);
      }
      setIsScreenSharing(false);
      return;
    }

    if (!navigator.mediaDevices?.getDisplayMedia) {
      notify.warning('Screen sharing is not supported in this browser/WebView.');
      return;
    }

    try {
      const screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const screenTrack = screenStream.getVideoTracks()[0];
      const sender = pcRef.current.getSenders().find(s => s.track?.kind === 'video');
      if (sender && screenTrack) {
        await sender.replaceTrack(screenTrack);
      }
      screenStreamRef.current = screenStream;
      setIsScreenSharing(true);

      screenTrack.onended = async () => {
        const cameraTrack = localStreamRef.current?.getVideoTracks()[0];
        const videoSender = pcRef.current?.getSenders()?.find(s => s.track?.kind === 'video');
        if (videoSender && cameraTrack) {
          await videoSender.replaceTrack(cameraTrack);
        }
        setIsScreenSharing(false);
      };
    } catch (err) {
      notify.info('Screen sharing cancelled.');
    }
  };

  // Start or join group SFU call session
  const startGroupCall = async (groupId, callType = 'audio', groupName = 'Group') => {
    const normalizedGroupId = String(groupId || '').replace(/^group_/, '').trim();
    try {
      stopRingtone();
      setIncomingGroupCall(null);
      const res = await api.post('/calls/sfu-token', { groupId: normalizedGroupId, callType });
      setGroupCallSession({ ...res.data, groupId: normalizedGroupId, groupName, callType: res.data?.callType || callType });
      return res.data;
    } catch (err) {
      const data = err.response?.data;
      notify.error(data?.message || 'Group SFU call unavailable.');
      return null;
    }
  };

  const acceptGroupCall = async () => {
    const incGrp = incomingGroupCallRef.current;
    if (!incGrp) return null;
    return startGroupCall(incGrp.groupId, incGrp.callType, incGrp.groupName);
  };

  const declineGroupCall = () => {
    const incGrp = incomingGroupCallRef.current;
    stopRingtone();
    if (incGrp && socket) {
      socket.emit('group:call:decline', { groupId: incGrp.groupId, callId: incGrp.callId });
    }
    setIncomingGroupCall(null);
  };

  const leaveGroupCall = () => {
    const current = groupCallSessionRef.current;
    setGroupCallSession(null);
    if (current?.groupId || current?.callId) {
      api.post('/calls/sfu-leave', {
        groupId: current.groupId,
        callId: current.callId
      }).catch(() => {});
    }
  };

  const refreshGroupCallStatus = useCallback(async (groupId) => {
    const normalizedGroupId = String(groupId || '').replace(/^group_/, '').trim();
    if (!normalizedGroupId) return null;
    try {
      const res = await api.get(`/calls/group/${normalizedGroupId}/active`);
      const data = res.data;
      setActiveGroupCallsById(prev => {
        const next = { ...prev };
        if (data?.active) {
          next[normalizedGroupId] = data;
        } else {
          delete next[normalizedGroupId];
        }
        return next;
      });
      return data;
    } catch {
      return null;
    }
  }, []);

  const callStatus = deriveLegacyStatus(callState);

  const value = {
    callState,
    callStatus,
    iceState,
    networkQuality,
    turnMeta,
    callDiagnostics,
    isCalling: callState !== 'idle',
    incomingCall,
    incomingGroupCall,
    activeGroupCallsById,
    callInfo,
    localStream,
    remoteStream,
    facingMode,
    isScreenSharing,
    audioOutputs,
    selectedAudioOutputId,
    setSelectedAudioOutputId,
    isSpeakerOn,
    toggleSpeaker,
    groupCallSession,
    startCall,
    acceptCall,
    rejectCall,
    endCall,
    toggleVideo,
    toggleAudio,
    switchCamera,
    toggleScreenShare,
    startGroupCall,
    acceptGroupCall,
    declineGroupCall,
    leaveGroupCall,
    refreshGroupCallStatus
  };

  return <CallContext.Provider value={value}>{children}</CallContext.Provider>;
};
