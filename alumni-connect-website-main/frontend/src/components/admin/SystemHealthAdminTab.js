import React, { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from 'react-query';
import {
  Activity,
  AlertTriangle,
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Cloud,
  Cpu,
  Database,
  Mail,
  PhoneCall,
  Radio,
  RefreshCw,
  Server,
  ShieldAlert,
  Sparkles,
  Wifi,
  XCircle,
  Zap,
  HelpCircle
} from 'lucide-react';
import toast from 'react-hot-toast';
import { formatDistanceToNow } from 'date-fns';
import api from '../../utils/api';

const STATUS_CONFIG = {
  healthy: {
    label: 'Operational',
    badge: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
    dot: 'bg-emerald-500',
    bar: 'bg-emerald-500',
    Icon: CheckCircle2
  },
  operational: {
    label: 'Operational',
    badge: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
    dot: 'bg-emerald-500',
    bar: 'bg-emerald-500',
    Icon: CheckCircle2
  },
  degraded: {
    label: 'Degraded',
    badge: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25',
    dot: 'bg-amber-500',
    bar: 'bg-amber-500',
    Icon: AlertTriangle
  },
  warning: {
    label: 'Warning',
    badge: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25',
    dot: 'bg-amber-500',
    bar: 'bg-amber-500',
    Icon: AlertTriangle
  },
  unconfigured: {
    label: 'Not Configured',
    badge: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25',
    dot: 'bg-amber-500',
    bar: 'bg-amber-400',
    Icon: AlertTriangle
  },
  down: {
    label: 'Critical',
    badge: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25',
    dot: 'bg-rose-500',
    bar: 'bg-rose-500',
    Icon: XCircle
  },
  failing: {
    label: 'Critical',
    badge: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25',
    dot: 'bg-rose-500',
    bar: 'bg-rose-500',
    Icon: XCircle
  },
  critical_outage: {
    label: 'Critical Outage',
    badge: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25',
    dot: 'bg-rose-500',
    bar: 'bg-rose-500',
    Icon: XCircle
  },
  unknown: {
    label: 'Unknown',
    badge: 'bg-slate-500/10 text-slate-600 dark:text-slate-300 border-slate-500/25',
    dot: 'bg-slate-400',
    bar: 'bg-slate-400',
    Icon: HelpCircle
  }
};

function getStatusMeta(rawStatus) {
  const key = String(rawStatus || 'unknown').toLowerCase();
  return STATUS_CONFIG[key] || STATUS_CONFIG.unknown;
}

function formatRelative(ts) {
  if (!ts) return 'Not checked yet';
  try {
    return formatDistanceToNow(new Date(ts), { addSuffix: true });
  } catch {
    return 'Unknown time';
  }
}

function formatUptime(seconds) {
  if (typeof seconds !== 'number' || seconds < 0) return 'Not exposed';
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

function StatusBadge({ status, labelOverride = null }) {
  const meta = getStatusMeta(status);
  const Icon = meta.Icon;
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${meta.badge}`}>
      <Icon className="w-3.5 h-3.5 flex-shrink-0" />
      <span>{labelOverride || meta.label}</span>
    </span>
  );
}

function SectionCard({ title, subtitle, icon: Icon, right = null, children }) {
  return (
    <section className="rounded-2xl border border-slate-200/80 dark:border-slate-700/70 bg-white dark:bg-slate-900 shadow-sm overflow-hidden">
      <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          {Icon && (
            <div className="w-8 h-8 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center flex-shrink-0">
              <Icon className="w-4 h-4" />
            </div>
          )}
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">{title}</h3>
            {subtitle && <p className="text-[11.5px] sm:text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>}
          </div>
        </div>
        {right}
      </div>
      <div className="p-4 sm:p-5">{children}</div>
    </section>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-4 animate-pulse" aria-busy="true" aria-label="Loading system health">
      <div className="h-32 rounded-2xl bg-slate-200/70 dark:bg-slate-800/70" />
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="h-28 rounded-2xl bg-slate-200/70 dark:bg-slate-800/70" />
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-44 rounded-2xl bg-slate-200/70 dark:bg-slate-800/70" />
        ))}
      </div>
    </div>
  );
}

export const SystemHealthAdminTab = () => {
  const queryClient = useQueryClient();
  const [pollIntervalMs, setPollIntervalMs] = useState(0);
  const [isPageHidden, setIsPageHidden] = useState(() => typeof document !== 'undefined' ? Boolean(document.hidden) : false);
  const [expandedService, setExpandedService] = useState(null);
  const [severityFilter, setSeverityFilter] = useState('');
  const [serviceFilter, setServiceFilter] = useState('');

  React.useEffect(() => {
    const onVisChange = () => setIsPageHidden(Boolean(document.hidden));
    document.addEventListener('visibilitychange', onVisChange);
    return () => document.removeEventListener('visibilitychange', onVisChange);
  }, []);

  const effectivePollMs = pollIntervalMs && !isPageHidden ? pollIntervalMs : false;

  const {
    data: fleetData,
    isLoading: loadingFleet,
    isFetching: fetchingFleet,
    isError: fleetError,
    error: fleetErrObj,
    refetch: refetchFleet
  } = useQuery(
    ['admin-fleet-health'],
    () => api.get('/admin/fleet-health').then((res) => res.data),
    {
      refetchInterval: effectivePollMs,
      retry: 1,
      staleTime: 30000
    }
  );

  const {
    data: commData,
    isFetching: fetchingComm,
    refetch: refetchComm
  } = useQuery(
    ['admin-communication-diagnostics'],
    () => api.get('/admin/communication-diagnostics').then((res) => res.data),
    {
      refetchInterval: effectivePollMs,
      retry: 1,
      staleTime: 30000
    }
  );

  const {
    data: incidentsData,
    isLoading: loadingIncidents,
    refetch: refetchIncidents
  } = useQuery(
    ['admin-incidents', severityFilter, serviceFilter],
    () =>
      api
        .get('/admin/incidents', {
          params: {
            severity: severityFilter || undefined,
            provider: serviceFilter || undefined,
            limit: 20
          }
        })
        .then((res) => res.data),
    { keepPreviousData: true, retry: 1 }
  );

  const probeFleetMutation = useMutation(
    () => api.post('/admin/fleet-health/probe').then((res) => res.data),
    {
      onSuccess: (res) => {
        queryClient.setQueryData(['admin-fleet-health'], res);
        refetchComm();
        refetchIncidents();
        toast.success(res?.message || 'Live probe completed');
      },
      onError: (err) => {
        toast.error(err?.response?.data?.message || 'Failed to probe fleet health');
      }
    }
  );

  const testIntegrationMutation = useMutation(
    (provider) => api.post('/admin/system-health/test-integration', { provider }),
    {
      onSuccess: (res) => {
        const msg = res?.data?.testResult?.message || 'Check completed';
        if (res?.data?.testResult?.healthy) toast.success(msg);
        else toast(msg, { icon: '⚠️' });
        refetchFleet();
      },
      onError: (err) => {
        toast.error(err?.response?.data?.message || 'Integration test failed');
      }
    }
  );

  const updateIncidentMutation = useMutation(
    ({ id, status }) => api.patch(`/admin/incidents/${id}/status`, { status }),
    {
      onSuccess: () => {
        toast.success('Incident updated');
        queryClient.invalidateQueries(['admin-incidents']);
      },
      onError: (err) => {
        toast.error(err?.response?.data?.message || 'Could not update incident');
      }
    }
  );

  const summary = fleetData?.summary || {};
  const backends = useMemo(() => fleetData?.backends || [], [fleetData]);
  const externals = fleetData?.externals || {};
  const localRedis = fleetData?.redis?.localNode || null;
  const coordRedis = fleetData?.redis?.coordinationNode || commData?.coordinationRedis || null;
  const lastUpdated = fleetData?.timestamp || null;
  const lastSuccess = fleetData?.lastSuccessfulCheck || lastUpdated;
  const isRefreshing = fetchingFleet || fetchingComm || probeFleetMutation.isLoading;

  const overallStatus = fleetError && !fleetData
    ? 'unknown'
    : fleetData?.stale
      ? 'degraded'
      : summary.overallStatus || 'unknown';

  const serviceCards = useMemo(() => {
    const mongo = externals.mongodb || {};
    const brevo = externals.brevo || {};
    const firebase = externals.firebase || {};
    const cloudinary = externals.cloudinary || {};
    const ai = externals.aiProviders || {};
    const livekit = externals.livekitSfu || commData?.webrtc?.livekit || {};
    const turn = externals.webrtcTurn || commData?.webrtc?.turn || {};
    const adapterStatus = coordRedis?.adapter?.status || (coordRedis?.crossInstanceCoordinated ? 'healthy' : coordRedis?.status || 'unknown');

    const backendStatus =
      backends.length === 0
        ? 'unknown'
        : summary.backendsDown === backends.length
          ? 'down'
          : summary.backendsDown > 0 || summary.backendsDegraded > 0
            ? 'degraded'
            : 'healthy';

    return [
      {
        id: 'backends',
        name: 'Backend Fleet',
        Icon: Server,
        status: backendStatus,
        metric: backends.length > 0 ? `${summary.backendsHealthy ?? 0}/${summary.backendsTotal ?? backends.length} healthy` : 'Unknown',
        detail: summary.fleetAvgLatencyMs != null ? `Avg probe latency ${summary.fleetAvgLatencyMs} ms` : 'Latency not yet measured',
        checkedAt: lastUpdated,
        troubleshoot: 'Inspect Render service logs for any degraded or unreachable backend replica.'
      },
      {
        id: 'mongodb',
        name: 'MongoDB Atlas',
        Icon: Database,
        status: mongo.status || 'unknown',
        metric: mongo.latencyMs != null ? `${mongo.latencyMs} ms ping` : mongo.readyStateLabel || 'Unknown',
        detail: mongo.collections != null ? `${mongo.collections} collections • ${mongo.dataSizeMb ?? '?'} MB` : 'Connection metrics unavailable',
        checkedAt: lastUpdated,
        testKey: 'mongodb',
        troubleshoot: 'Verify MONGODB_URI, Atlas IP allowlist, and connection pool health.'
      },
      {
        id: 'redis',
        name: 'Redis',
        Icon: Zap,
        status: localRedis?.status || 'unknown',
        metric: localRedis?.latencyMs != null ? `${localRedis.latencyMs} ms` : localRedis?.mode || 'Unknown',
        detail: localRedis?.mode === 'memory-fallback' ? 'In-memory fallback active' : `Cache hit rate: ${localRedis?.hitRatePercent ?? 'N/A'}%`,
        checkedAt: lastUpdated,
        testKey: 'redis',
        troubleshoot: 'Check REDIS_URL and memory limits if running in fallback mode.'
      },
      {
        id: 'socketio',
        name: 'Socket.IO',
        Icon: Radio,
        status: adapterStatus,
        metric: commData?.callFlowTelemetry?.activeSockets != null ? `${commData.callFlowTelemetry.activeSockets} sockets` : 'Unknown',
        detail: coordRedis?.crossInstanceCoordinated ? 'Redis adapter synchronized' : 'Single-instance or adapter degraded',
        checkedAt: commData?.timestamp || lastUpdated,
        troubleshoot: 'Confirm SOCKET_REDIS_URL is shared identically across all 3 Render instances.'
      },
      {
        id: 'email',
        name: 'Email (Brevo)',
        Icon: Mail,
        status: brevo.status || 'unknown',
        metric: brevo.latencyMs != null ? `${brevo.latencyMs} ms` : brevo.configured ? 'Configured' : 'Unset',
        detail: brevo.creditsRemaining != null ? `${brevo.creditsRemaining} credits left` : brevo.mode || 'Not checked',
        checkedAt: lastUpdated,
        testKey: 'email',
        troubleshoot: 'Check BREVO_API_KEY / BREVO_SMTP_KEY and sender verification status.'
      },
      {
        id: 'push',
        name: 'Push (FCM)',
        Icon: Bell,
        status: firebase.status || 'unknown',
        metric: firebase.registeredAndroidDevices != null ? `${firebase.registeredAndroidDevices} devices` : firebase.configured ? 'Configured' : 'Unset',
        detail: firebase.configured ? 'Firebase Admin configured' : 'Missing Firebase credentials',
        checkedAt: lastUpdated,
        testKey: 'firebase-fcm',
        troubleshoot: 'Verify FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, and FIREBASE_PRIVATE_KEY.'
      },
      {
        id: 'cloudinary',
        name: 'Cloudinary',
        Icon: Cloud,
        status: cloudinary.status || 'unknown',
        metric: cloudinary.latencyMs != null ? `${cloudinary.latencyMs} ms` : cloudinary.configured ? 'Configured' : 'Unset',
        detail: cloudinary.error || (cloudinary.configured ? 'Media storage reachable' : 'Missing Cloudinary secrets'),
        checkedAt: lastUpdated,
        testKey: 'cloudinary',
        troubleshoot: 'Check CLOUDINARY_CLOUD_NAME, API key, and secret.'
      },
      {
        id: 'ai',
        name: 'AI Providers',
        Icon: Sparkles,
        status: ai.status || 'unknown',
        metric: ai.configuredCount != null ? `${ai.configuredCount} configured` : 'Unknown',
        detail: ai.configuredCount === 0 ? 'Offline heuristic mode' : 'Multi-provider failover ready',
        checkedAt: lastUpdated,
        testKey: 'ai',
        troubleshoot: 'Check GROQ_API_KEY / GEMINI_API_KEY quotas and optional Cerebras/OpenRouter keys.'
      },
      {
        id: 'livekit',
        name: 'LiveKit SFU',
        Icon: Wifi,
        status: livekit.status || 'unknown',
        metric: livekit.configured ? 'Configured' : 'Unset',
        detail: livekit.configured ? 'Group calling SFU ready' : '1-on-1 WebRTC still works',
        checkedAt: commData?.timestamp || lastUpdated,
        testKey: 'livekit',
        troubleshoot: 'Set LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET on all 3 backends.'
      },
      {
        id: 'turn',
        name: 'TURN / STUN',
        Icon: PhoneCall,
        status: turn.status || 'unknown',
        metric: turn.configured ? (turn.provider || 'Configured') : 'Unset',
        detail: turn.hasRelay ? 'Relay credentials active' : 'No relay configured (strict NATs may fail)',
        checkedAt: commData?.timestamp || lastUpdated,
        testKey: 'turn',
        troubleshoot: 'Configure Twilio NTS or Coturn REST HMAC credentials across all backends.'
      }
    ];
  }, [backends, commData, coordRedis, externals, lastUpdated, localRedis, summary]);

  const operationalCount = serviceCards.filter((s) => s.status === 'healthy').length;
  const warningCount = serviceCards.filter((s) => s.status === 'degraded' || s.status === 'unconfigured').length;
  const criticalCount = serviceCards.filter((s) => s.status === 'down' || s.status === 'failing').length;
  const unknownCount = serviceCards.filter((s) => s.status === 'unknown').length;

  const maxBackendLatency = Math.max(
    1,
    ...backends.map((b) => (typeof b.latencyMs === 'number' ? b.latencyMs : 0))
  );

  const commTelemetry = commData?.callFlowTelemetry || commData?.webrtc?.telemetry || {};
  const callsInitiated = commTelemetry.callsInitiated;
  const callsConnected = commTelemetry.callsConnected;
  const callsFailed = commTelemetry.callsFailed;
  const callSuccessRate =
    typeof callsInitiated === 'number' && callsInitiated > 0 && typeof callsConnected === 'number'
      ? Math.round((callsConnected / callsInitiated) * 100)
      : null;

  const incidents = incidentsData?.incidents || [];

  const handleManualRefresh = () => {
    if (probeFleetMutation.isLoading) return;
    probeFleetMutation.mutate();
  };

  if (loadingFleet && !fleetData) {
    return <DashboardSkeleton />;
  }

  return (
    <div className="space-y-5 w-full min-w-0">
      {/* A. Overall System Status Banner */}
      <section className="rounded-2xl border border-slate-200/80 dark:border-slate-700/70 bg-white dark:bg-slate-900 shadow-sm p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                System Health & Observability
              </h2>
              <StatusBadge status={overallStatus} />
              {fleetData?.stale && (
                <span className="px-2 py-0.5 text-[10.5px] font-bold rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                  Stale Data
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" />
                Last updated: {formatRelative(lastUpdated)}
              </span>
              <span>Last healthy check: {formatRelative(lastSuccess)}</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Auto refresh interval"
              value={pollIntervalMs}
              onChange={(e) => setPollIntervalMs(Number(e.target.value))}
              className="min-h-[36px] px-2.5 py-1.5 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200"
            >
              <option value={0}>Auto: Off</option>
              <option value={30000}>Auto: 30s</option>
              <option value={60000}>Auto: 60s</option>
            </select>
            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={isRefreshing}
              className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-bold shadow-sm transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>{isRefreshing ? 'Probing...' : 'Run Probe'}</span>
            </button>
          </div>
        </div>

        {fleetError && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-900/20 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 flex-shrink-0" />
            <span>
              Could not reach the monitoring endpoint ({fleetErrObj?.response?.data?.message || fleetErrObj?.message || 'network error'}). Showing last known state if available.
            </span>
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
          <div className="rounded-xl p-3 bg-emerald-50/70 dark:bg-emerald-900/15 border border-emerald-200/70 dark:border-emerald-800/40">
            <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">Operational</p>
            <p className="text-2xl font-black text-emerald-800 dark:text-emerald-200 leading-tight">{operationalCount}</p>
          </div>
          <div className="rounded-xl p-3 bg-amber-50/70 dark:bg-amber-900/15 border border-amber-200/70 dark:border-amber-800/40">
            <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">Warnings / Unset</p>
            <p className="text-2xl font-black text-amber-800 dark:text-amber-200 leading-tight">{warningCount}</p>
          </div>
          <div className="rounded-xl p-3 bg-rose-50/70 dark:bg-rose-900/15 border border-rose-200/70 dark:border-rose-800/40">
            <p className="text-[11px] font-semibold text-rose-700 dark:text-rose-300">Critical</p>
            <p className="text-2xl font-black text-rose-800 dark:text-rose-200 leading-tight">{criticalCount}</p>
          </div>
          <div className="rounded-xl p-3 bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700">
            <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Unknown</p>
            <p className="text-2xl font-black text-slate-800 dark:text-slate-100 leading-tight">{unknownCount}</p>
          </div>
        </div>
      </section>

      {/* B. Infrastructure Overview (10 service cards) */}
      <SectionCard
        title="Infrastructure Overview"
        subtitle="10 core platform services — tap any card to inspect details & run checks"
        icon={Activity}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {serviceCards.map((svc) => {
            const Icon = svc.Icon;
            const isExpanded = expandedService === svc.id;
            return (
              <div
                key={svc.id}
                className="rounded-xl border border-slate-200/80 dark:border-slate-700/70 bg-slate-50/60 dark:bg-slate-800/35 p-3 flex flex-col justify-between gap-2 min-w-0"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white truncate">
                      <Icon className="w-3.5 h-3.5 text-indigo-500 flex-shrink-0" />
                      <span className="truncate">{svc.name}</span>
                    </span>
                    <span className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${getStatusMeta(svc.status).dot}`} title={getStatusMeta(svc.status).label} />
                  </div>
                  <p className="text-sm font-extrabold text-slate-900 dark:text-white truncate">{svc.metric}</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">{svc.detail}</p>
                </div>

                <div className="pt-1.5 border-t border-slate-200/60 dark:border-slate-700/60 flex items-center justify-between gap-1">
                  <span className="text-[10px] text-slate-400 truncate">{getStatusMeta(svc.status).label}</span>
                  <button
                    type="button"
                    onClick={() => setExpandedService(isExpanded ? null : svc.id)}
                    className="inline-flex items-center gap-0.5 text-[10.5px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline flex-shrink-0"
                  >
                    {isExpanded ? 'Hide' : 'Details'}
                    {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                  </button>
                </div>

                {isExpanded && (
                  <div className="mt-1 pt-2 border-t border-dashed border-slate-200 dark:border-slate-700 space-y-2 text-[11px] text-slate-600 dark:text-slate-300">
                    <p><span className="font-semibold">Checked:</span> {formatRelative(svc.checkedAt)}</p>
                    <p><span className="font-semibold">Check next:</span> {svc.troubleshoot}</p>
                    {svc.testKey && (
                      <button
                        type="button"
                        onClick={() => testIntegrationMutation.mutate(svc.testKey)}
                        disabled={testIntegrationMutation.isLoading}
                        className="w-full py-1.5 rounded-lg bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 font-semibold transition-colors disabled:opacity-60"
                      >
                        Run Test Check
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </SectionCard>

      {/* C. Backend Instance Monitoring (3 Render instances) */}
      <SectionCard
        title="Backend Instances (Render Fleet)"
        subtitle="Real-time per-instance probe status. CPU/restart stats show Not exposed when Render omits them."
        icon={Server}
      >
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5">
          {backends.length === 0 ? (
            <p className="text-sm text-slate-500">No backend instances reported yet.</p>
          ) : (
            backends.map((node) => {
              const barPct = typeof node.latencyMs === 'number'
                ? Math.max(8, Math.round((node.latencyMs / maxBackendLatency) * 100))
                : 0;
              return (
                <div
                  key={node.id}
                  className="rounded-xl border border-slate-200/80 dark:border-slate-700/70 bg-slate-50/50 dark:bg-slate-800/30 p-4 space-y-3 min-w-0"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 dark:text-white truncate">{node.name}</p>
                      <p className="text-[11px] text-slate-400 truncate">{node.url}</p>
                    </div>
                    <StatusBadge status={node.status} />
                  </div>

                  {/* Clean horizontal latency bar */}
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400">
                      <span>Probe Latency</span>
                      <span className="font-bold text-slate-800 dark:text-slate-200">
                        {typeof node.latencyMs === 'number' ? `${node.latencyMs} ms` : 'Unavailable'}
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                      <div
                        className={`h-2 rounded-full transition-all ${getStatusMeta(node.status).bar}`}
                        style={{ width: `${barPct}%` }}
                      />
                    </div>
                  </div>

                  <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-[11.5px]">
                    <div>
                      <dt className="text-slate-400">HTTP Status</dt>
                      <dd className="font-semibold text-slate-800 dark:text-slate-200">{node.httpStatus ?? 'N/A'}</dd>
                    </div>
                    <div>
                      <dt className="text-slate-400">Uptime</dt>
                      <dd className="font-semibold text-slate-800 dark:text-slate-200">{formatUptime(node.uptimeSeconds)}</dd>
                    </div>
                    <div>
                      <dt className="text-slate-400">Memory (RSS / Heap)</dt>
                      <dd className="font-semibold text-slate-800 dark:text-slate-200">
                        {node.memory ? `${node.memory.rssMb} / ${node.memory.heapUsedMb} MB` : 'Not exposed'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-400">Version / Commit</dt>
                      <dd className="font-semibold text-slate-800 dark:text-slate-200">{node.deploymentVersion || 'Not exposed'}</dd>
                    </div>
                    <div>
                      <dt className="text-slate-400">CPU Usage</dt>
                      <dd className="font-semibold text-slate-500 dark:text-slate-400">Not exposed</dd>
                    </div>
                    <div>
                      <dt className="text-slate-400">Last Heartbeat</dt>
                      <dd className="font-semibold text-slate-800 dark:text-slate-200">{formatRelative(node.checkedAt)}</dd>
                    </div>
                  </dl>

                  {node.error && (
                    <p className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-900/20 px-2.5 py-1.5 rounded-lg border border-amber-200/70 dark:border-amber-800/50 break-words">
                      {node.error}
                    </p>
                  )}
                </div>
              );
            })
          )}
        </div>
      </SectionCard>

      {/* D. Database & Redis */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <SectionCard title="MongoDB Atlas" subtitle="Direct ping latency and storage stats" icon={Database}>
          <dl className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <dt className="text-slate-400">Status</dt>
              <dd className="mt-0.5"><StatusBadge status={externals.mongodb?.status} /></dd>
            </div>
            <div>
              <dt className="text-slate-400">Ping Latency</dt>
              <dd className="font-bold text-slate-900 dark:text-white mt-1">{externals.mongodb?.latencyMs != null ? `${externals.mongodb.latencyMs} ms` : 'Unavailable'}</dd>
            </div>
            <div>
              <dt className="text-slate-400">Ready State</dt>
              <dd className="font-bold text-slate-900 dark:text-white mt-1 capitalize">{externals.mongodb?.readyStateLabel || 'Unknown'}</dd>
            </div>
            <div>
              <dt className="text-slate-400">Collections</dt>
              <dd className="font-bold text-slate-900 dark:text-white mt-1">{externals.mongodb?.collections ?? 'Unavailable'}</dd>
            </div>
            <div>
              <dt className="text-slate-400">Documents</dt>
              <dd className="font-bold text-slate-900 dark:text-white mt-1">{externals.mongodb?.objects ?? 'Unavailable'}</dd>
            </div>
            <div>
              <dt className="text-slate-400">Data / Storage</dt>
              <dd className="font-bold text-slate-900 dark:text-white mt-1">
                {externals.mongodb?.dataSizeMb != null ? `${externals.mongodb.dataSizeMb} / ${externals.mongodb.storageSizeMb ?? '?'} MB` : 'Unavailable'}
              </dd>
            </div>
          </dl>
        </SectionCard>

        <SectionCard title="Redis Cache & Coordination" subtitle="Local cache + shared cross-instance pub/sub" icon={Zap}>
          <dl className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <dt className="text-slate-400">Cache Mode</dt>
              <dd className="mt-0.5"><StatusBadge status={localRedis?.status} labelOverride={localRedis?.mode || 'Unknown'} /></dd>
            </div>
            <div>
              <dt className="text-slate-400">Cache Ping</dt>
              <dd className="font-bold text-slate-900 dark:text-white mt-1">{localRedis?.latencyMs != null ? `${localRedis.latencyMs} ms` : 'Unavailable'}</dd>
            </div>
            <div>
              <dt className="text-slate-400">Hit Rate</dt>
              <dd className="font-bold text-slate-900 dark:text-white mt-1">{localRedis?.hitRatePercent != null ? `${localRedis.hitRatePercent}%` : 'N/A'}</dd>
            </div>
            <div>
              <dt className="text-slate-400">Coord Redis</dt>
              <dd className="mt-0.5"><StatusBadge status={coordRedis?.status} /></dd>
            </div>
            <div>
              <dt className="text-slate-400">Adapter Sync</dt>
              <dd className="font-bold text-slate-900 dark:text-white mt-1">
                {coordRedis?.crossInstanceCoordinated ? 'Synchronized' : 'Not verified'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-400">Coord Errors</dt>
              <dd className="font-bold text-slate-900 dark:text-white mt-1">{coordRedis?.errors ?? 0}</dd>
            </div>
          </dl>
        </SectionCard>
      </div>

      {/* E. Communication Health & F. AI Service Monitoring */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <SectionCard
          title="Communication & Calling Health"
          subtitle={`Time window: ${commTelemetry.timeWindow || 'Current process lifetime'}`}
          icon={PhoneCall}
        >
          <dl className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs mb-3">
            <div>
              <dt className="text-slate-400">Active Sockets</dt>
              <dd className="font-bold text-slate-900 dark:text-white mt-1">{commTelemetry.activeSockets ?? 'Not reported'}</dd>
            </div>
            <div>
              <dt className="text-slate-400">Online Users</dt>
              <dd className="font-bold text-slate-900 dark:text-white mt-1">{commData?.presence?.activeUsersCount ?? 'Unknown'}</dd>
            </div>
            <div>
              <dt className="text-slate-400">Call Success Rate</dt>
              <dd className="font-bold text-slate-900 dark:text-white mt-1">
                {callSuccessRate != null ? `${callSuccessRate}% (${callsConnected}/${callsInitiated})` : 'Insufficient data'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-400">Failed Calls</dt>
              <dd className="font-bold text-slate-900 dark:text-white mt-1">{callsFailed ?? 'Not reported'}</dd>
            </div>
            <div>
              <dt className="text-slate-400">TURN Relay</dt>
              <dd className="mt-0.5"><StatusBadge status={externals.webrtcTurn?.status || commData?.webrtc?.turn?.status} /></dd>
            </div>
            <div>
              <dt className="text-slate-400">LiveKit SFU</dt>
              <dd className="mt-0.5"><StatusBadge status={externals.livekitSfu?.status || commData?.webrtc?.livekit?.status} /></dd>
            </div>
          </dl>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/40 px-3 py-2 rounded-lg border border-slate-200/70 dark:border-slate-700/60">
            Note: Availability checks confirm credentials and signaling readiness only — actual end-to-end audio/video call quality requires live client-side WebRTC telemetry.
          </p>
        </SectionCard>

        <SectionCard
          title="AI Service Monitoring"
          subtitle="Provider availability, latency & circuit-breaker state (no API keys exposed)"
          icon={Cpu}
        >
          <div className="space-y-2.5">
            {Object.entries(externals.aiProviders?.providers || {}).length === 0 ? (
              <p className="text-xs text-slate-500">AI provider telemetry unavailable.</p>
            ) : (
              Object.entries(externals.aiProviders.providers).map(([name, info]) => {
                const models = info.models || [];
                const topModel = models[0];
                return (
                  <div
                    key={name}
                    className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/60 dark:border-slate-700/60 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 dark:text-white capitalize">{name}</p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {topModel
                          ? `${topModel.model} • ${topModel.avgLatencyMs != null ? `${topModel.avgLatencyMs}ms` : 'No latency yet'} • ${topModel.failures || 0} fails`
                          : info.configured ? 'Configured (no requests yet)' : 'API key not set'}
                      </p>
                    </div>
                    <StatusBadge
                      status={topModel?.circuitOpen ? 'degraded' : (info.configured ? 'healthy' : 'unconfigured')}
                      labelOverride={topModel?.circuitOpen ? 'Circuit Open' : undefined}
                    />
                  </div>
                );
              })
            )}
          </div>
        </SectionCard>
      </div>

      {/* G. System Activity & Incidents */}
      <SectionCard
        title="System Activity & Incidents"
        subtitle="Filterable incident log with recommended troubleshooting steps"
        icon={ShieldAlert}
        right={
          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Filter by severity"
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value)}
              className="min-h-[34px] px-2.5 py-1 rounded-lg text-xs border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
            >
              <option value="">All severities</option>
              <option value="critical">Critical</option>
              <option value="warning">Warning</option>
              <option value="info">Info</option>
            </select>
            <select
              aria-label="Filter by service"
              value={serviceFilter}
              onChange={(e) => setServiceFilter(e.target.value)}
              className="min-h-[34px] px-2.5 py-1 rounded-lg text-xs border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
            >
              <option value="">All services</option>
              <option value="mongodb">MongoDB</option>
              <option value="redis">Redis</option>
              <option value="ai">AI Providers</option>
              <option value="livekit">LiveKit</option>
              <option value="turn">TURN</option>
            </select>
          </div>
        }
      >
        {loadingIncidents ? (
          <div className="h-20 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
        ) : incidents.length === 0 ? (
          <div className="py-8 text-center text-sm text-slate-500">
            <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto mb-2" />
            No incidents match your filters.
          </div>
        ) : (
          <div className="space-y-3">
            {incidents.map((inc) => (
              <article
                key={inc._id}
                className="rounded-xl border border-slate-200/80 dark:border-slate-700/70 bg-slate-50/50 dark:bg-slate-800/35 p-3.5 space-y-2"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge status={inc.severity === 'critical' ? 'down' : inc.severity === 'warning' ? 'warning' : 'unknown'} labelOverride={inc.severity || 'info'} />
                      <span className="px-2 py-0.5 rounded-md bg-slate-200/70 dark:bg-slate-700 text-[10.5px] font-semibold uppercase text-slate-700 dark:text-slate-200">
                        {inc.provider || 'system'}
                      </span>
                    </div>
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white break-words">{inc.title || inc.message}</h4>
                  </div>
                  <span className="text-[11px] text-slate-400 whitespace-nowrap">{formatRelative(inc.createdAt)}</span>
                </div>
                {inc.message && <p className="text-xs text-slate-600 dark:text-slate-300">{inc.message}</p>}
                {inc.troubleshooting && (
                  <p className="text-[11.5px] text-indigo-700 dark:text-indigo-300 bg-indigo-500/10 px-2.5 py-1.5 rounded-lg">
                    <span className="font-semibold">Next step:</span> {inc.troubleshooting}
                  </p>
                )}
                {inc.status !== 'resolved' && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => updateIncidentMutation.mutate({ id: inc._id, status: 'investigating' })}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300 hover:bg-amber-500/25"
                    >
                      Mark Investigating
                    </button>
                    <button
                      type="button"
                      onClick={() => updateIncidentMutation.mutate({ id: inc._id, status: 'resolved' })}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25"
                    >
                      Mark Resolved
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </SectionCard>
    </div>
  );
};

export default SystemHealthAdminTab;
