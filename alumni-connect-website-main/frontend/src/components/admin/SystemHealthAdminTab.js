import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from 'react-query';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  ShieldAlert, 
  Activity, 
  CheckCircle2, 
  AlertTriangle, 
  XCircle, 
  Calendar, 
  Bell, 
  Database, 
  Zap, 
  Cpu, 
  Mail, 
  RefreshCw, 
  Eye, 
  Search, 
  Filter, 
  Clock, 
  ChevronRight, 
  X, 
  Copy, 
  Check, 
  FileText, 
  Send,
  AlertCircle,
  Server,
  Globe,
  HardDrive
} from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../utils/api';
import { formatDistanceToNow, format } from 'date-fns';

export const SystemHealthAdminTab = () => {
  const queryClient = useQueryClient();
  const [selectedIncident, setSelectedIncident] = useState(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [severityFilter, setSeverityFilter] = useState('');
  const [providerFilter, setProviderFilter] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [page, setPage] = useState(1);
  const [adminNote, setAdminNote] = useState('');
  const [copiedKey, setCopiedKey] = useState(null);
  const [pollIntervalMs, setPollIntervalMs] = useState(30000);

  // 0. Fetch Industry-Standard Fleet Telemetry (All 3 Backends, Redis Caches, Frontend Server)
  const {
    data: fleetData,
    isLoading: loadingFleet,
    isFetching: fetchingFleet,
    refetch: refetchFleet
  } = useQuery(
    ['admin-fleet-health'],
    () => api.get('/admin/fleet-health').then(res => res.data),
    { refetchInterval: pollIntervalMs || false }
  );

  // Manual immediate fleet probe
  const probeFleetMutation = useMutation(
    () => api.post('/admin/fleet-health/probe').then(res => res.data),
    {
      onSuccess: (res) => {
        queryClient.setQueryData(['admin-fleet-health'], res);
        toast.success(res.message || 'Live fleet probe completed');
      },
      onError: (err) => {
        toast.error(err.response?.data?.message || 'Fleet probe failed');
      }
    }
  );

  // 1. Fetch System Health summary
  const { data: healthData, isLoading: loadingHealth, refetch: refetchHealth } = useQuery(
    ['admin-system-health'],
    () => api.get('/admin/system-health').then(res => res.data),
    { refetchInterval: 30000 }
  );

  // 2. Fetch Incidents with filters
  const { data: incidentsData, isLoading: loadingIncidents, refetch: refetchIncidents } = useQuery(
    ['admin-incidents', statusFilter, severityFilter, providerFilter, page],
    () => api.get('/admin/incidents', {
      params: {
        status: statusFilter || undefined,
        severity: severityFilter || undefined,
        provider: providerFilter || undefined,
        page,
        limit: 15
      }
    }).then(res => res.data),
    { keepPreviousData: true }
  );

  // Status update mutation
  const updateStatusMutation = useMutation(
    ({ id, status, note }) => api.patch(`/admin/incidents/${id}/status`, { status, note }),
    {
      onSuccess: () => {
        toast.success('Incident status updated');
        queryClient.invalidateQueries(['admin-incidents']);
        queryClient.invalidateQueries(['admin-system-health']);
        setAdminNote('');
        if (selectedIncident) {
          api.get(`/admin/incidents/${selectedIncident._id}`).then(res => {
            if (res.data?.incident) setSelectedIncident(res.data.incident);
          });
        }
      },
      onError: (err) => {
        toast.error(err.response?.data?.message || 'Failed to update incident');
      }
    }
  );

  // Live test integration mutation
  const testIntegrationMutation = useMutation(
    (provider) => api.post('/admin/system-health/test-integration', { provider }),
    {
      onSuccess: (res) => {
        toast.success(res.data?.testResult?.message || 'Connection test completed');
        refetchHealth();
      },
      onError: (err) => {
        toast.error(err.response?.data?.message || 'Connection test failed');
      }
    }
  );

  const handleCopy = (text, key) => {
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        setCopiedKey(key);
        setTimeout(() => setCopiedKey(null), 2000);
      });
    }
  };

  const getStatusBadge = (status) => {
    switch (status) {
      case 'healthy':
      case 'operational':
        return { label: status === 'operational' ? 'Operational' : 'Healthy', color: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20', icon: CheckCircle2 };
      case 'degraded':
        return { label: 'Degraded', color: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20', icon: AlertTriangle };
      case 'failing':
      case 'down':
      case 'critical_outage':
        return { label: status === 'down' ? 'Offline' : status === 'critical_outage' ? 'Outage' : 'Failing', color: 'bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20', icon: XCircle };
      case 'configuration_error':
        return { label: 'Configuration Error', color: 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20', icon: AlertCircle };
      default:
        return { label: 'Unknown', color: 'bg-gray-500/10 text-gray-400 border-gray-500/20', icon: Activity };
    }
  };

  const formatUptime = (seconds) => {
    if (typeof seconds !== 'number' || Number.isNaN(seconds)) return '—';
    const d = Math.floor(seconds / 86400);
    const h = Math.floor((seconds % 86400) / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    if (d > 0) return `${d}d ${h}h`;
    if (h > 0) return `${h}h ${m}m`;
    return `${m}m ${seconds % 60}s`;
  };

  const renderLatencySparkline = (history = []) => {
    if (!Array.isArray(history) || history.length === 0) return null;
    const validLatencies = history.map(h => h.latencyMs).filter(v => typeof v === 'number');
    const maxLat = validLatencies.length > 0 ? Math.max(...validLatencies, 150) : 150;
    return (
      <div className="flex items-end gap-0.5 h-6" title="Latency trend (recent probes)">
        {history.map((pt, idx) => {
          const pct = pt.status === 'down'
            ? 100
            : Math.max(18, Math.round(((pt.latencyMs || 10) / maxLat) * 100));
          const barCls = pt.status === 'down'
            ? 'bg-red-500'
            : pt.status === 'degraded' || (pt.latencyMs && pt.latencyMs > 1500)
              ? 'bg-amber-400'
              : 'bg-emerald-500';
          return (
            <div
              key={`${pt.ts || idx}-${idx}`}
              style={{ height: `${pct}%` }}
              title={`${pt.status}${typeof pt.latencyMs === 'number' ? ` (${pt.latencyMs}ms)` : ''}`}
              className={`w-1.5 rounded-t-sm transition-all ${barCls} opacity-85`}
            />
          );
        })}
      </div>
    );
  };

  const getSeverityBadge = (severity) => {
    switch (severity) {
      case 'critical':
        return 'bg-red-500 text-white font-bold';
      case 'high':
        return 'bg-rose-500 text-white font-bold';
      case 'medium':
        return 'bg-amber-500 text-white font-semibold';
      case 'low':
        return 'bg-blue-500 text-white font-medium';
      case 'info':
      default:
        return 'bg-gray-400 text-white font-medium';
    }
  };

  const integrations = healthData?.integrations || {};
  const fleetSummary = fleetData?.summary || {};
  const backendNodes = fleetData?.backends || [];
  const redisNodes = fleetData?.redis?.nodes || [];
  const localRedis = fleetData?.redis?.localNode || null;
  const frontendServer = fleetData?.frontend || null;

  return (
    <div className="space-y-8">
      {/* ─── SECTION 1: HEADER & LIVE FLEET CONTROLS ─── */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-gray-900 dark:text-white flex items-center gap-2.5">
            <ShieldAlert className="w-7 h-7 text-primary-500" />
            <span>Infrastructure &amp; System Health Command Center</span>
          </h2>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            Real-time SRE telemetry across all 3 backend instances, Redis cache layers, frontend hosting, and incident tracking.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={pollIntervalMs}
            onChange={(e) => setPollIntervalMs(Number(e.target.value))}
            aria-label="Auto-refresh interval"
            className="text-xs font-semibold px-3 py-2.5 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl text-gray-700 dark:text-gray-200 outline-none"
          >
            <option value={15000}>Auto: 15s</option>
            <option value={30000}>Auto: 30s</option>
            <option value={60000}>Auto: 60s</option>
            <option value={0}>Auto: Paused</option>
          </select>

          <button
            type="button"
            onClick={() => { probeFleetMutation.mutate(); refetchHealth(); refetchIncidents(); }}
            disabled={loadingFleet || fetchingFleet || probeFleetMutation.isLoading}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-primary-600 hover:bg-primary-700 text-white rounded-xl text-xs font-bold shadow-sm transition-all disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${(loadingFleet || fetchingFleet || probeFleetMutation.isLoading) ? 'animate-spin' : ''}`} />
            <span>Probe All Servers</span>
          </button>
        </div>
      </div>

      {/* ─── SECTION 1B: INDUSTRY-STANDARD FLEET SLO OVERVIEW ─── */}
      <div className="glass-card rounded-2xl p-5 border border-white/20 dark:border-gray-700/50 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-gray-100 dark:border-gray-800">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
              <Server className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-base text-gray-900 dark:text-white">Multi-Node Fleet Monitor</h3>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {fleetData?.timestamp ? `Last probed ${formatDistanceToNow(new Date(fleetData.timestamp), { addSuffix: true })}` : 'Probing infrastructure fleet...'}
              </p>
            </div>
          </div>

          {(() => {
            const overallBadge = getStatusBadge(fleetSummary.overallStatus || 'unknown');
            const OverallIcon = overallBadge.icon;
            return (
              <span className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border self-start sm:self-auto ${overallBadge.color}`}>
                <OverallIcon className="w-4 h-4" />
                <span>Fleet Status: {overallBadge.label}</span>
              </span>
            );
          })()}
        </div>

        {/* Fleet KPI Row */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-4 rounded-xl bg-white/60 dark:bg-gray-900/50 border border-gray-200/70 dark:border-gray-800">
            <span className="text-[11px] font-bold uppercase tracking-wider text-gray-500">Backend Nodes Online</span>
            <p className="text-2xl font-black text-gray-900 dark:text-white mt-1">
              {loadingFleet ? '—' : `${fleetSummary.backendsHealthy ?? 0} / ${fleetSummary.backendsTotal ?? 3}`}
            </p>
            <span className="text-[11px] text-gray-500">
              {fleetSummary.backendsDegraded ? `${fleetSummary.backendsDegraded} degraded` : fleetSummary.backendsDown ? `${fleetSummary.backendsDown} offline` : 'All nodes responsive'}
            </span>
          </div>

          <div className="p-4 rounded-xl bg-white/60 dark:bg-gray-900/50 border border-gray-200/70 dark:border-gray-800">
            <span className="text-[11px] font-bold uppercase tracking-wider text-gray-500">Redis Cache Cluster</span>
            <p className="text-2xl font-black text-gray-900 dark:text-white mt-1">
              {loadingFleet ? '—' : `${fleetSummary.redisHealthyNodes ?? 0} / ${fleetSummary.backendsTotal ?? 3}`}
            </p>
            <span className="text-[11px] text-gray-500">
              {fleetSummary.redisFallbackNodes > 0 ? `${fleetSummary.redisFallbackNodes} on local fallback` : 'Redis cache connected'}
            </span>
          </div>

          <div className="p-4 rounded-xl bg-white/60 dark:bg-gray-900/50 border border-gray-200/70 dark:border-gray-800">
            <span className="text-[11px] font-bold uppercase tracking-wider text-gray-500">Frontend Web Server</span>
            <p className="text-2xl font-black text-gray-900 dark:text-white mt-1 capitalize">
              {loadingFleet ? '—' : (frontendServer?.status || 'Unknown')}
            </p>
            <span className="text-[11px] text-gray-500">
              {frontendServer?.latencyMs != null ? `HTTP ${frontendServer.httpStatus} • ${frontendServer.latencyMs}ms` : 'Checking static host'}
            </span>
          </div>

          <div className="p-4 rounded-xl bg-white/60 dark:bg-gray-900/50 border border-gray-200/70 dark:border-gray-800">
            <span className="text-[11px] font-bold uppercase tracking-wider text-gray-500">Fleet Avg Latency</span>
            <p className="text-2xl font-black text-gray-900 dark:text-white mt-1">
              {loadingFleet ? '—' : (fleetSummary.fleetAvgLatencyMs != null ? `${fleetSummary.fleetAvgLatencyMs}ms` : 'N/A')}
            </p>
            <span className="text-[11px] text-gray-500">Across healthy backend servers</span>
          </div>
        </div>

        {/* All 3 Backend Servers Grid */}
        <div>
          <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-3">
            Backend Application Servers ({backendNodes.length || 3})
          </h4>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {backendNodes.map((node) => {
              const badge = getStatusBadge(node.status);
              const BadgeIcon = badge.icon;
              const memPct = node.memory?.heapTotalMb
                ? Math.min(100, Math.round((node.memory.heapUsedMb / node.memory.heapTotalMb) * 100))
                : null;
              return (
                <div
                  key={node.id}
                  className="p-4 rounded-2xl bg-white/75 dark:bg-gray-900/60 border border-gray-200/80 dark:border-gray-800 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h5 className="font-bold text-sm text-gray-900 dark:text-white truncate">{node.name}</h5>
                        {node.isSelf && (
                          <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border border-indigo-500/30">
                            ACTIVE
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] font-mono text-gray-500 truncate mt-0.5">{node.url}</p>
                    </div>
                    <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border flex-shrink-0 ${badge.color}`}>
                      <BadgeIcon className="w-3.5 h-3.5" />
                      <span>{badge.label}</span>
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-xs pt-1">
                    <div className="p-2 rounded-lg bg-gray-50 dark:bg-gray-800/60">
                      <span className="text-[10px] text-gray-400 block">RTT Latency</span>
                      <span className="font-bold text-gray-900 dark:text-white">
                        {node.latencyMs != null ? `${node.latencyMs}ms` : '—'}
                      </span>
                    </div>
                    <div className="p-2 rounded-lg bg-gray-50 dark:bg-gray-800/60">
                      <span className="text-[10px] text-gray-400 block">Uptime</span>
                      <span className="font-bold text-gray-900 dark:text-white">{formatUptime(node.uptimeSeconds)}</span>
                    </div>
                    <div className="p-2 rounded-lg bg-gray-50 dark:bg-gray-800/60">
                      <span className="text-[10px] text-gray-400 block">Availability</span>
                      <span className="font-bold text-gray-900 dark:text-white">{node.uptimePercent ?? 100}%</span>
                    </div>
                  </div>

                  {/* Memory & Dependencies */}
                  <div className="space-y-1.5 text-[11px]">
                    {memPct !== null && (
                      <div>
                        <div className="flex justify-between text-gray-500 mb-1">
                          <span>Heap Memory</span>
                          <span className="font-mono">{node.memory.heapUsedMb} / {node.memory.heapTotalMb} MB ({memPct}%)</span>
                        </div>
                        <div className="w-full h-1.5 bg-gray-200 dark:bg-gray-800 rounded-full overflow-hidden">
                          <div
                            style={{ width: `${memPct}%` }}
                            className={`h-full rounded-full ${memPct > 85 ? 'bg-red-500' : memPct > 70 ? 'bg-amber-500' : 'bg-emerald-500'}`}
                          />
                        </div>
                      </div>
                    )}
                    <div className="flex items-center justify-between pt-1 text-gray-500">
                      <span>MongoDB: <strong className={node.mongodb?.status === 'healthy' ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-500'}>{node.mongodb?.status || '—'}</strong></span>
                      <span>Redis: <strong className={node.redis?.status === 'healthy' ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-500'}>{node.redis?.mode || node.redis?.status || '—'}</strong></span>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-gray-100 dark:border-gray-800 flex items-center justify-between text-[11px] text-gray-400">
                    <span>{node.error ? `Error: ${node.error}` : `p95: ${node.p95LatencyMs ?? node.latencyMs ?? '—'}ms • ${node.nodeVersion || 'Node'}`}</span>
                    {renderLatencySparkline(node.history)}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Redis Caches + Frontend Server Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-1">
          {/* Redis Cache Telemetry Panel */}
          <div className="p-4 rounded-2xl bg-white/75 dark:bg-gray-900/60 border border-gray-200/80 dark:border-gray-800 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400">
                  <HardDrive className="w-4 h-4" />
                </div>
                <div>
                  <h5 className="font-bold text-sm text-gray-900 dark:text-white">Redis Cache Layer (Across Fleet)</h5>
                  <p className="text-[11px] text-gray-500">
                    Active Mode: <strong className="text-gray-700 dark:text-gray-300">{localRedis?.mode === 'redis' ? 'Shared Redis Server' : 'In-Memory Fallback'}</strong>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => testIntegrationMutation.mutate('redis')}
                disabled={testIntegrationMutation.isLoading}
                className="text-xs font-bold text-primary-600 dark:text-primary-400 hover:underline"
              >
                Ping Redis
              </button>
            </div>

            {localRedis && (
              <div className="grid grid-cols-4 gap-2 text-xs">
                <div className="p-2 rounded-lg bg-gray-50 dark:bg-gray-800/60">
                  <span className="text-[10px] text-gray-400 block">PING</span>
                  <span className="font-bold text-gray-900 dark:text-white">{localRedis.latencyMs != null ? `${localRedis.latencyMs}ms` : '—'}</span>
                </div>
                <div className="p-2 rounded-lg bg-gray-50 dark:bg-gray-800/60">
                  <span className="text-[10px] text-gray-400 block">Hit Rate</span>
                  <span className="font-bold text-emerald-600 dark:text-emerald-400">{localRedis.hitRatePercent ?? 100}%</span>
                </div>
                <div className="p-2 rounded-lg bg-gray-50 dark:bg-gray-800/60">
                  <span className="text-[10px] text-gray-400 block">Keys</span>
                  <span className="font-bold text-gray-900 dark:text-white">{localRedis.keysCount ?? 0}</span>
                </div>
                <div className="p-2 rounded-lg bg-gray-50 dark:bg-gray-800/60">
                  <span className="text-[10px] text-gray-400 block">Errors</span>
                  <span className="font-bold text-gray-900 dark:text-white">{localRedis.errors ?? 0}</span>
                </div>
              </div>
            )}

            <div className="divide-y divide-gray-100 dark:divide-gray-800 text-xs">
              {redisNodes.map((rn) => (
                <div key={rn.nodeId} className="py-2 flex items-center justify-between gap-2">
                  <span className="font-medium text-gray-700 dark:text-gray-300 truncate">{rn.nodeName}</span>
                  <div className="flex items-center gap-3 flex-shrink-0">
                    <span className="font-mono text-[11px] text-gray-500">
                      {rn.mode}{rn.latencyMs != null ? ` (${rn.latencyMs}ms)` : ''}
                    </span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      rn.status === 'healthy'
                        ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                        : rn.status === 'degraded'
                          ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                          : 'bg-red-500/10 text-red-600 dark:text-red-400'
                    }`}>
                      {rn.status}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Frontend Web Server Monitor Panel */}
          <div className="p-4 rounded-2xl bg-white/75 dark:bg-gray-900/60 border border-gray-200/80 dark:border-gray-800 space-y-3 flex flex-col justify-between">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="p-2 rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400">
                    <Globe className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h5 className="font-bold text-sm text-gray-900 dark:text-white truncate">
                      {frontendServer?.name || 'Frontend Web Server'}
                    </h5>
                    <p className="text-[11px] font-mono text-gray-500 truncate">{frontendServer?.url || 'https://alumnex-connect.onrender.com'}</p>
                  </div>
                </div>
                {(() => {
                  const feBadge = getStatusBadge(frontendServer?.status || 'unknown');
                  const FeIcon = feBadge.icon;
                  return (
                    <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border flex-shrink-0 ${feBadge.color}`}>
                      <FeIcon className="w-3.5 h-3.5" />
                      <span>{feBadge.label}</span>
                    </span>
                  );
                })()}
              </div>

              <div className="grid grid-cols-3 gap-2 text-xs">
                <div className="p-2 rounded-lg bg-gray-50 dark:bg-gray-800/60">
                  <span className="text-[10px] text-gray-400 block">HTTP / RTT</span>
                  <span className="font-bold text-gray-900 dark:text-white">
                    {frontendServer?.httpStatus || '—'} • {frontendServer?.latencyMs != null ? `${frontendServer.latencyMs}ms` : '—'}
                  </span>
                </div>
                <div className="p-2 rounded-lg bg-gray-50 dark:bg-gray-800/60">
                  <span className="text-[10px] text-gray-400 block">HTTPS / HSTS</span>
                  <span className="font-bold text-gray-900 dark:text-white">
                    {frontendServer?.tls ? 'TLS' : 'HTTP'} / {frontendServer?.headers?.hsts ? 'HSTS' : 'Standard'}
                  </span>
                </div>
                <div className="p-2 rounded-lg bg-gray-50 dark:bg-gray-800/60">
                  <span className="text-[10px] text-gray-400 block">Availability</span>
                  <span className="font-bold text-gray-900 dark:text-white">{frontendServer?.uptimePercent ?? 100}%</span>
                </div>
              </div>

              <div className="text-xs text-gray-500 flex items-center justify-between pt-1">
                <span>Active Client Origin: <strong className="font-mono text-gray-700 dark:text-gray-300">{typeof window !== 'undefined' ? window.location.origin : '—'}</strong></span>
                {frontendServer?.version && (
                  <span className="px-2 py-0.5 rounded-md bg-gray-100 dark:bg-gray-800 font-mono text-[10px]">v{frontendServer.version}</span>
                )}
              </div>
            </div>

            <div className="pt-2 border-t border-gray-100 dark:border-gray-800 flex items-center justify-between text-[11px] text-gray-400">
              <span>{frontendServer?.error ? `Error: ${frontendServer.error}` : `p95: ${frontendServer?.p95LatencyMs ?? frontendServer?.latencyMs ?? '—'}ms`}</span>
              {renderLatencySparkline(frontendServer?.history)}
            </div>
          </div>
        </div>
      </div>

      {/* ─── SECTION 2: INTEGRATION HEALTH CARDS ─── */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
        {/* Google Calendar Card */}
        <div className="glass-card rounded-2xl p-5 border border-white/20 dark:border-gray-700/50 space-y-3">
          <div className="flex items-center justify-between">
            <div className="p-2.5 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400">
              <Calendar className="w-5 h-5" />
            </div>
            {(() => {
              const badge = getStatusBadge(integrations.googleCalendar?.status);
              const BadgeIcon = badge.icon;
              return (
                <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${badge.color}`}>
                  <BadgeIcon className="w-3.5 h-3.5" />
                  <span>{badge.label}</span>
                </span>
              );
            })()}
          </div>
          <div>
            <h3 className="font-bold text-sm text-gray-900 dark:text-white">Google Calendar</h3>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              OAuth: {integrations.googleCalendar?.configured ? 'Configured' : 'Missing Credentials'}
            </p>
          </div>
          <div className="pt-2 border-t border-gray-100 dark:border-gray-800 flex items-center justify-between text-[11px] text-gray-500">
            <span>Issues: {integrations.googleCalendar?.issues?.length || 0}</span>
            <button
              onClick={() => testIntegrationMutation.mutate('google-calendar')}
              disabled={testIntegrationMutation.isLoading}
              className="text-primary-600 dark:text-primary-400 font-bold hover:underline"
            >
              Test Auth
            </button>
          </div>
        </div>

        {/* Firebase FCM Card */}
        <div className="glass-card rounded-2xl p-5 border border-white/20 dark:border-gray-700/50 space-y-3">
          <div className="flex items-center justify-between">
            <div className="p-2.5 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400">
              <Bell className="w-5 h-5" />
            </div>
            {(() => {
              const badge = getStatusBadge(integrations.firebaseFcm?.status);
              const BadgeIcon = badge.icon;
              return (
                <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${badge.color}`}>
                  <BadgeIcon className="w-3.5 h-3.5" />
                  <span>{badge.label}</span>
                </span>
              );
            })()}
          </div>
          <div>
            <h3 className="font-bold text-sm text-gray-900 dark:text-white">Firebase FCM</h3>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              SDK: {integrations.firebaseFcm?.configured ? 'Service Account Active' : 'Unconfigured'}
            </p>
          </div>
          <div className="pt-2 border-t border-gray-100 dark:border-gray-800 flex items-center justify-between text-[11px] text-gray-500">
            <span>Issues: {integrations.firebaseFcm?.issues?.length || 0}</span>
            <button
              onClick={() => testIntegrationMutation.mutate('firebase-fcm')}
              className="text-primary-600 dark:text-primary-400 font-bold hover:underline"
            >
              Verify Project
            </button>
          </div>
        </div>

        {/* MongoDB Database Card */}
        <div className="glass-card rounded-2xl p-5 border border-white/20 dark:border-gray-700/50 space-y-3">
          <div className="flex items-center justify-between">
            <div className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
              <Database className="w-5 h-5" />
            </div>
            {(() => {
              const badge = getStatusBadge(integrations.mongoDb?.status);
              const BadgeIcon = badge.icon;
              return (
                <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${badge.color}`}>
                  <BadgeIcon className="w-3.5 h-3.5" />
                  <span>{badge.label}</span>
                </span>
              );
            })()}
          </div>
          <div>
            <h3 className="font-bold text-sm text-gray-900 dark:text-white">MongoDB Cluster</h3>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              State: Connected & Synchronized
            </p>
          </div>
          <div className="pt-2 border-t border-gray-100 dark:border-gray-800 flex items-center justify-between text-[11px] text-gray-500">
            <span>Issues: {integrations.mongoDb?.issues?.length || 0}</span>
            <button
              onClick={() => testIntegrationMutation.mutate('mongodb')}
              className="text-primary-600 dark:text-primary-400 font-bold hover:underline"
            >
              Ping DB
            </button>
          </div>
        </div>

        {/* AI & Activity Hub Card */}
        <div className="glass-card rounded-2xl p-5 border border-white/20 dark:border-gray-700/50 space-y-3">
          <div className="flex items-center justify-between">
            <div className="p-2.5 rounded-xl bg-purple-500/10 text-purple-600 dark:text-purple-400">
              <Cpu className="w-5 h-5" />
            </div>
            {(() => {
              const badge = getStatusBadge(integrations.aiProviders?.status);
              const BadgeIcon = badge.icon;
              return (
                <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${badge.color}`}>
                  <BadgeIcon className="w-3.5 h-3.5" />
                  <span>{badge.label}</span>
                </span>
              );
            })()}
          </div>
          <div>
            <h3 className="font-bold text-sm text-gray-900 dark:text-white">AI Inference & Hub</h3>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              Providers: Groq, Gemini, OpenRouter
            </p>
          </div>
          <div className="pt-2 border-t border-gray-100 dark:border-gray-800 flex items-center justify-between text-[11px] text-gray-500">
            <span>Issues: {integrations.aiProviders?.issues?.length || 0}</span>
            <span className="text-emerald-600 dark:text-emerald-400 font-semibold">Fallback Enabled</span>
          </div>
        </div>
      </div>

      {/* ─── SECTION 3: INCIDENTS FILTERS & SEARCH ─── */}
      <div className="glass-card rounded-2xl p-5 border border-white/20 dark:border-gray-700/50 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={severityFilter}
              onChange={(e) => { setSeverityFilter(e.target.value); setPage(1); }}
              className="text-xs font-semibold px-3.5 py-2.5 rounded-xl bg-white/70 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 outline-none"
            >
              <option value="">All Severities</option>
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
              <option value="info">Info</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
              className="text-xs font-semibold px-3.5 py-2.5 rounded-xl bg-white/70 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 outline-none"
            >
              <option value="">All Statuses</option>
              <option value="open">Open</option>
              <option value="acknowledged">Acknowledged</option>
              <option value="investigating">Investigating</option>
              <option value="mitigated">Mitigated</option>
              <option value="resolved">Resolved</option>
            </select>

            <select
              value={providerFilter}
              onChange={(e) => { setProviderFilter(e.target.value); setPage(1); }}
              className="text-xs font-semibold px-3.5 py-2.5 rounded-xl bg-white/70 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 outline-none"
            >
              <option value="">All Providers</option>
              <option value="google-calendar">Google Calendar</option>
              <option value="firebase-fcm">Firebase FCM</option>
              <option value="activity-hub">Activity Hub</option>
              <option value="mongodb">MongoDB</option>
              <option value="redis">Redis</option>
              <option value="ai-service">AI Providers</option>
            </select>
          </div>

          <span className="text-xs font-medium text-gray-500">
            Total incidents recorded: {incidentsData?.total || 0}
          </span>
        </div>
      </div>

      {/* ─── SECTION 4: INCIDENTS TABLE (DEDUPLICATED TELEMETRY) ─── */}
      <div className="glass-card rounded-2xl border border-white/20 dark:border-gray-700/50 overflow-hidden">
        <div className="px-6 py-4 border-b border-gray-200/50 dark:border-gray-700/50 bg-white/40 dark:bg-gray-800/40 flex items-center justify-between">
          <h3 className="font-bold text-sm text-gray-900 dark:text-white">Active & Historical Incidents</h3>
          <span className="text-xs text-gray-400">Aggregated & Deduplicated</span>
        </div>

        {loadingIncidents ? (
          <div className="py-16 flex justify-center">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-500" />
          </div>
        ) : (incidentsData?.incidents || []).length === 0 ? (
          <div className="py-16 text-center text-gray-400 space-y-2">
            <CheckCircle2 className="w-10 h-10 mx-auto text-emerald-500 opacity-80" />
            <p className="font-semibold text-sm text-gray-700 dark:text-gray-300">No active incidents matching filters</p>
            <p className="text-xs">All external service integrations are operating normally.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200/50 dark:divide-gray-700/50 text-xs">
              <thead className="bg-gray-50/50 dark:bg-gray-800/50 text-gray-500 font-bold uppercase tracking-wider text-[10px]">
                <tr>
                  <th className="px-6 py-3.5 text-left">Severity</th>
                  <th className="px-6 py-3.5 text-left">Incident / Code</th>
                  <th className="px-6 py-3.5 text-left">Provider & Operation</th>
                  <th className="px-6 py-3.5 text-center">Occurrences</th>
                  <th className="px-6 py-3.5 text-center">Affected Users</th>
                  <th className="px-6 py-3.5 text-left">Last Seen</th>
                  <th className="px-6 py-3.5 text-left">Status</th>
                  <th className="px-6 py-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200/50 dark:divide-gray-700/50">
                {incidentsData.incidents.map((inc) => (
                  <tr key={inc._id} className="hover:bg-white/40 dark:hover:bg-gray-800/40 transition-colors">
                    <td className="px-6 py-4 whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] uppercase ${getSeverityBadge(inc.severity)}`}>
                        {inc.severity}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <div className="font-bold text-gray-900 dark:text-white">{inc.title}</div>
                      <div className="font-mono text-[10px] text-gray-400 mt-0.5">{inc.incidentCode}</div>
                    </td>
                    <td className="px-6 py-4">
                      <span className="font-semibold text-gray-800 dark:text-gray-200 capitalize">{inc.provider}</span>
                      <span className="text-gray-400 block text-[11px]">{inc.operation}</span>
                    </td>
                    <td className="px-6 py-4 text-center font-bold text-gray-900 dark:text-white">
                      {inc.occurrences}
                    </td>
                    <td className="px-6 py-4 text-center text-gray-600 dark:text-gray-300">
                      {inc.affectedUserCount || 0}
                    </td>
                    <td className="px-6 py-4 text-gray-500 whitespace-nowrap">
                      {formatDistanceToNow(new Date(inc.lastSeen), { addSuffix: true })}
                    </td>
                    <td className="px-6 py-4">
                      <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] capitalize ${
                        inc.status === 'open' ? 'bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/20' :
                        inc.status === 'investigating' ? 'bg-amber-500/10 text-amber-600 border border-amber-500/20' :
                        inc.status === 'resolved' ? 'bg-emerald-500/10 text-emerald-600 border border-emerald-500/20' :
                        'bg-gray-100 text-gray-600'
                      }`}>
                        {inc.status}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setSelectedIncident(inc)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 bg-primary-50 dark:bg-primary-950/40 text-primary-600 dark:text-primary-400 font-bold rounded-lg hover:bg-primary-100 transition-colors"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Diagnostics</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ─── SECTION 5: EXPANDABLE INCIDENT DIAGNOSTIC DRAWER / MODAL ─── */}
      <AnimatePresence>
        {selectedIncident && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              className="relative w-full max-w-3xl rounded-3xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
            >
              {/* Header */}
              <div className="p-6 border-b border-gray-100 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-800/40 flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] uppercase ${getSeverityBadge(selectedIncident.severity)}`}>
                      {selectedIncident.severity}
                    </span>
                    <span className="font-mono text-xs text-gray-400">{selectedIncident.incidentCode}</span>
                  </div>
                  <h3 className="text-lg font-bold text-gray-900 dark:text-white mt-1">
                    {selectedIncident.title}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedIncident(null)}
                  className="p-1.5 rounded-xl text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Body */}
              <div className="p-6 space-y-6 overflow-y-auto">
                {/* Recommended Action Notice (Actionable Guidance) */}
                {selectedIncident.recommendedAction && (
                  <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                    <div className="flex items-center gap-2 font-bold text-amber-700 dark:text-amber-400">
                      <Zap className="w-4 h-4" />
                      <span>Recommended Administrator Action</span>
                    </div>
                    <p className="leading-relaxed pl-6">
                      {selectedIncident.recommendedAction}
                    </p>
                  </div>
                )}

                {/* Structured Metadata Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="p-3 bg-gray-50 dark:bg-gray-800/60 rounded-xl border border-gray-100 dark:border-gray-800">
                    <span className="text-gray-400 text-[10px] font-bold uppercase">Provider</span>
                    <p className="font-semibold text-gray-900 dark:text-white mt-0.5 capitalize">{selectedIncident.provider}</p>
                  </div>
                  <div className="p-3 bg-gray-50 dark:bg-gray-800/60 rounded-xl border border-gray-100 dark:border-gray-800">
                    <span className="text-gray-400 text-[10px] font-bold uppercase">Operation</span>
                    <p className="font-semibold text-gray-900 dark:text-white mt-0.5 font-mono text-[11px]">{selectedIncident.operation}</p>
                  </div>
                  <div className="p-3 bg-gray-50 dark:bg-gray-800/60 rounded-xl border border-gray-100 dark:border-gray-800">
                    <span className="text-gray-400 text-[10px] font-bold uppercase">HTTP Status</span>
                    <p className="font-semibold text-gray-900 dark:text-white mt-0.5">{selectedIncident.httpStatus || 500}</p>
                  </div>
                  <div className="p-3 bg-gray-50 dark:bg-gray-800/60 rounded-xl border border-gray-100 dark:border-gray-800">
                    <span className="text-gray-400 text-[10px] font-bold uppercase">Occurrences</span>
                    <p className="font-semibold text-gray-900 dark:text-white mt-0.5">{selectedIncident.occurrences}</p>
                  </div>
                </div>

                {/* Technical Diagnostic Message */}
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-2">Technical Description</h4>
                  <div className="p-4 bg-gray-900 text-gray-100 font-mono text-xs rounded-xl overflow-x-auto">
                    {selectedIncident.adminMessage}
                  </div>
                </div>

                {/* Correlation IDs */}
                {selectedIncident.correlationIds?.length > 0 && (
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-2">Sample Correlation IDs</h4>
                    <div className="flex flex-wrap gap-2">
                      {selectedIncident.correlationIds.slice(0, 6).map((cid) => (
                        <span key={cid} className="px-2.5 py-1 bg-gray-100 dark:bg-gray-800 rounded-lg font-mono text-[11px] text-gray-700 dark:text-gray-300">
                          {cid}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Redacted Stack Trace */}
                {selectedIncident.technicalDetails?.stack && (
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-gray-400">Sanitized Stack Trace (Redacted)</h4>
                      <button
                        onClick={() => handleCopy(selectedIncident.technicalDetails.stack, 'stack')}
                        className="inline-flex items-center gap-1 text-[11px] text-primary-500 font-semibold"
                      >
                        {copiedKey === 'stack' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedKey === 'stack' ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                    <pre className="p-4 bg-black/60 border border-gray-800 rounded-xl text-[11px] font-mono text-gray-300 max-h-40 overflow-y-auto whitespace-pre-wrap">
                      {selectedIncident.technicalDetails.stack}
                    </pre>
                  </div>
                )}

                {/* Status Update Form */}
                <div className="pt-4 border-t border-gray-100 dark:border-gray-800 space-y-3">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-gray-400">Incident Lifecycle & Status</h4>
                  <div className="flex flex-wrap gap-2">
                    {['open', 'acknowledged', 'investigating', 'mitigated', 'resolved'].map((st) => (
                      <button
                        key={st}
                        onClick={() => updateStatusMutation.mutate({ id: selectedIncident._id, status: st, note: adminNote })}
                        disabled={updateStatusMutation.isLoading || selectedIncident.status === st}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold capitalize transition-all disabled:opacity-50 ${
                          selectedIncident.status === st
                            ? 'bg-primary-600 text-white shadow-sm'
                            : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>

                  <div className="flex gap-2 pt-2">
                    <input
                      type="text"
                      placeholder="Add an administrator investigative note..."
                      value={adminNote}
                      onChange={(e) => setAdminNote(e.target.value)}
                      className="flex-1 px-3.5 py-2 text-xs rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-primary-500"
                    />
                    <button
                      type="button"
                      onClick={() => updateStatusMutation.mutate({ id: selectedIncident._id, status: selectedIncident.status, note: adminNote })}
                      disabled={!adminNote.trim() || updateStatusMutation.isLoading}
                      className="px-4 py-2 bg-primary-600 hover:bg-primary-700 text-white text-xs font-bold rounded-xl disabled:opacity-50 flex items-center gap-1.5"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Note</span>
                    </button>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default SystemHealthAdminTab;
