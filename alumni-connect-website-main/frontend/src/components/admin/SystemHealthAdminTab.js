import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from 'react-query';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
  CartesianGrid
} from 'recharts';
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
  Clock,
  ChevronRight,
  X,
  Copy,
  Check,
  Send,
  Server,
  Globe,
  HardDrive,
  Cloud,
  Briefcase,
  Building2,
  LayoutGrid,
  List,
  Radio,
  PhoneCall
} from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../utils/api';
import { useOptionalSocket } from '../../contexts/SocketContext';
import { useOptionalCall } from '../../contexts/CallContext';
import { formatDistanceToNow, format } from 'date-fns';

const STATUS_META = {
  healthy: {
    label: 'Healthy',
    dot: 'bg-emerald-500',
    tile: 'bg-emerald-500 hover:bg-emerald-400 shadow-emerald-500/20',
    badge: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25'
  },
  degraded: {
    label: 'Warning',
    dot: 'bg-amber-500',
    tile: 'bg-amber-400 hover:bg-amber-300 shadow-amber-500/20',
    badge: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/25'
  },
  unconfigured: {
    label: 'Unset',
    dot: 'bg-amber-500',
    tile: 'bg-amber-400/90 hover:bg-amber-300 shadow-amber-500/20',
    badge: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/25'
  },
  down: {
    label: 'Error',
    dot: 'bg-rose-500',
    tile: 'bg-rose-500 hover:bg-rose-400 shadow-rose-500/25',
    badge: 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/25'
  },
  failing: {
    label: 'Error',
    dot: 'bg-rose-500',
    tile: 'bg-rose-500 hover:bg-rose-400 shadow-rose-500/25',
    badge: 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/25'
  },
  configuration_error: {
    label: 'Config Error',
    dot: 'bg-rose-500',
    tile: 'bg-rose-500 hover:bg-rose-400 shadow-rose-500/25',
    badge: 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/25'
  }
};

const getStatusStyle = (status) => STATUS_META[status] || STATUS_META.degraded;

const RadialHealthGauge = ({ score = 100 }) => {
  const clamped = Math.max(0, Math.min(100, Number(score) || 0));
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (clamped / 100) * circumference;
  const strokeColor =
    clamped >= 90 ? '#10b981' : clamped >= 70 ? '#f59e0b' : '#f43f5e';

  return (
    <div className="relative w-20 h-20 flex-shrink-0 flex items-center justify-center">
      <svg className="w-20 h-20 -rotate-90" viewBox="0 0 84 84" aria-hidden="true">
        <circle
          cx="42"
          cy="42"
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth="7"
          className="text-slate-200 dark:text-slate-800"
        />
        <circle
          cx="42"
          cy="42"
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          style={{ transition: 'stroke-dashoffset 0.6s ease' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-base font-extrabold text-slate-900 dark:text-white leading-none">{clamped}%</span>
        <span className="text-[9px] font-semibold uppercase tracking-wider text-slate-400 mt-0.5">SLA</span>
      </div>
    </div>
  );
};

export const SystemHealthAdminTab = () => {
  const queryClient = useQueryClient();
  const [selectedIncident, setSelectedIncident] = useState(null);
  const [selectedNode, setSelectedNode] = useState(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [severityFilter, setSeverityFilter] = useState('');
  const [providerFilter, setProviderFilter] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [infraSearch, setInfraSearch] = useState('');
  const [infraCategory, setInfraCategory] = useState('all');
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [viewMode, setViewMode] = useState('grid');
  const [page, setPage] = useState(1);
  const [adminNote, setAdminNote] = useState('');
  const [copiedKey, setCopiedKey] = useState(null);
  const [pollIntervalMs, setPollIntervalMs] = useState(30000);
  const [telemetryHistory, setTelemetryHistory] = useState([]);
  const [activeVisualTab, setActiveVisualTab] = useState('telemetry');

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

  const { data: healthData, refetch: refetchHealth } = useQuery(
    ['admin-system-health'],
    () => api.get('/admin/system-health').then(res => res.data),
    { refetchInterval: 30000 }
  );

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

  const testIntegrationMutation = useMutation(
    (provider) => api.post('/admin/system-health/test-integration', { provider }),
    {
      onSuccess: (res) => {
        toast.success(res.data?.testResult?.message || 'Connection test completed');
        refetchHealth();
        refetchFleet();
      },
      onError: (err) => {
        toast.error(err.response?.data?.message || 'Connection test failed');
      }
    }
  );

  const { data: commDiagData, refetch: refetchCommDiag } = useQuery(
    ['admin-communication-diagnostics'],
    () => api.get('/admin/communication-diagnostics').then(res => res.data),
    { refetchInterval: 20000 }
  );

  const { isConnected: socketConnected, socketDiagnostics } = useOptionalSocket();
  const { callState, turnMeta, callDiagnostics } = useOptionalCall();

  const handleCopy = (text, key) => {
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        setCopiedKey(key);
        setTimeout(() => setCopiedKey(null), 2000);
      });
    }
  };

  // Build structured cluster cards covering every server, cache, DB, and external service
  const clusters = useMemo(() => {
    const backends = fleetData?.backends || [];
    const redisNodes = fleetData?.redis?.nodes || [];
    const localRedis = fleetData?.redis?.localNode || {};
    const frontend = fleetData?.frontend || {};
    const ext = fleetData?.externals || {};
    const mongo = ext.mongodb || {};
    const cloudinary = ext.cloudinary || {};
    const brevo = ext.brevo || {};
    const jobs = ext.jobs || {};
    const institutes = ext.institutes || {};
    const google = ext.google || {};
    const firebase = ext.firebase || {};

    const list = [
      {
        id: 'backend-fleet',
        title: 'Backend Compute Fleet',
        subtitle: `${backends.length || 3} Render nodes · Node ${backends[0]?.nodeVersion || 'v22'}`,
        category: 'compute',
        icon: Server,
        starred: true,
        tiles: backends.map((b) => ({
          id: b.id,
          name: b.name,
          status: b.status || 'degraded',
          metrics: [
            ['Endpoint', b.url],
            ['HTTP Status', b.httpStatus ? `HTTP ${b.httpStatus}` : 'Unreachable'],
            ['Latency', b.latencyMs != null ? `${b.latencyMs} ms (avg ${b.avgLatencyMs ?? b.latencyMs} ms)` : 'Timeout'],
            ['Memory', b.memory ? `${b.memory.heapUsedMb} / ${b.memory.heapTotalMb} MB heap (${b.memory.rssMb} MB RSS)` : '—'],
            ['Uptime', b.uptimePercent != null ? `${b.uptimePercent}%` : '—'],
            ['Instance', b.instance || (b.isSelf ? 'Current Active Node' : 'Remote Replica')]
          ]
        }))
      },
      {
        id: 'mongodb-atlas',
        title: 'MongoDB Atlas Cluster',
        subtitle: `${mongo.collections ?? '—'} collections · ${mongo.dataSizeMb ?? '—'} MB data`,
        category: 'data',
        icon: Database,
        starred: true,
        tiles: [
          {
            id: 'mongo-primary',
            name: 'MongoDB Primary Connection',
            status: mongo.status || (healthData?.integrations?.mongoDb?.status || 'degraded'),
            metrics: [
              ['State', mongo.readyStateLabel || 'connected'],
              ['Host', mongo.host || 'MongoDB Atlas'],
              ['Database', mongo.dbName || 'alumnex-connect'],
              ['Ping Latency', mongo.latencyMs != null ? `${mongo.latencyMs} ms` : '—'],
              ['Data / Storage', mongo.dataSizeMb != null ? `${mongo.dataSizeMb} MB / ${mongo.storageSizeMb} MB` : '—'],
              ['Collections / Indexes', `${mongo.collections ?? '—'} colls / ${mongo.indexes ?? '—'} idx`]
            ]
          },
          {
            id: 'mongo-docs',
            name: 'Document Store Health',
            status: mongo.status || 'healthy',
            metrics: [
              ['Total Objects', mongo.objects != null ? mongo.objects.toLocaleString() : '—'],
              ['Ping Latency', mongo.latencyMs != null ? `${mongo.latencyMs} ms` : '—'],
              ['Status', mongo.error || 'Operational']
            ]
          }
        ]
      },
      {
        id: 'redis-cache',
        title: 'Redis & Cache Layer',
        subtitle: `${localRedis.mode || 'memory-fallback'} · ${localRedis.hitRatePercent ?? 0}% hit rate`,
        category: 'data',
        icon: HardDrive,
        tiles: (redisNodes.length > 0 ? redisNodes : [{ nodeId: 'redis-local', nodeName: 'Local Cache Node', ...localRedis }]).map((r) => ({
          id: `redis-${r.nodeId}`,
          name: `${r.nodeName} Cache`,
          status: r.status === 'healthy' ? 'healthy' : r.mode === 'memory-fallback' ? 'degraded' : 'down',
          metrics: [
            ['Mode', r.mode || 'memory-fallback'],
            ['Connected', r.connected ? 'Yes' : 'Fallback Active'],
            ['Latency', r.latencyMs != null ? `${r.latencyMs} ms` : '—'],
            ['Keys Cached', r.keysCount != null ? String(r.keysCount) : '—'],
            ['Hit Rate', r.hitRatePercent != null ? `${r.hitRatePercent}% (${r.hits ?? 0} hits / ${r.misses ?? 0} misses)` : '—'],
            ['Errors', r.errors != null ? String(r.errors) : '0']
          ]
        }))
      },
      {
        id: 'frontend-edge',
        title: 'Frontend Static Edge',
        subtitle: `${frontend.url || 'alumnex-connect.onrender.com'} · ${frontend.latencyMs ?? '—'} ms`,
        category: 'compute',
        icon: Globe,
        tiles: [
          {
            id: 'frontend-http',
            name: 'Static Web App',
            status: frontend.status || 'healthy',
            metrics: [
              ['URL', frontend.url || 'https://alumnex-connect.onrender.com'],
              ['HTTP Status', frontend.httpStatus ? `HTTP ${frontend.httpStatus}` : '—'],
              ['Latency', frontend.latencyMs != null ? `${frontend.latencyMs} ms` : '—'],
              ['TLS / HSTS', `${frontend.tls ? 'HTTPS' : 'HTTP'} · HSTS ${frontend.headers?.hsts ? 'Enabled' : 'Off'}`],
              ['CSP Header', frontend.headers?.csp ? 'Enforced' : 'Meta CSP Active (Set Render Header)']
            ]
          }
        ]
      },
      {
        id: 'cloudinary-cdn',
        title: 'Cloudinary Media CDN',
        subtitle: cloudinary.configured ? `Cloud ${cloudinary.cloudName || 'configured'}` : 'Not configured',
        category: 'external',
        icon: Cloud,
        tiles: [
          {
            id: 'cloudinary-api',
            name: 'Cloudinary API & Upload',
            status: cloudinary.status || 'unconfigured',
            metrics: [
              ['Configured', cloudinary.configured ? 'Yes' : 'Missing env credentials'],
              ['Cloud Name', cloudinary.cloudName || '—'],
              ['Ping Latency', cloudinary.latencyMs != null ? `${cloudinary.latencyMs} ms` : '—'],
              ['Note', cloudinary.error || 'Image & document storage active']
            ]
          }
        ]
      },
      {
        id: 'brevo-email',
        title: 'Brevo Email API & SMTP',
        subtitle: `${brevo.mode || 'SMTP/API'} · ${brevo.sender || 'sender unset'}`,
        category: 'external',
        icon: Mail,
        providerKey: 'email',
        tiles: [
          {
            id: 'brevo-service',
            name: 'Brevo Mail Delivery',
            status: brevo.status || (healthData?.integrations?.email?.status || 'unconfigured'),
            metrics: [
              ['Configured', brevo.configured ? 'Yes' : 'Simulated / Unset'],
              ['Transport Mode', brevo.mode || '—'],
              ['Sender', brevo.sender || '—'],
              ['API Latency', brevo.latencyMs != null ? `${brevo.latencyMs} ms` : '—'],
              ['Plan Credits', brevo.creditsRemaining != null ? String(brevo.creditsRemaining) : '—'],
              ['Error', brevo.error || 'None']
            ]
          }
        ]
      },
      {
        id: 'jobs-feed',
        title: 'Jobs & Careers Feed',
        subtitle: `${jobs.internalJobsCount ?? 0} internal · ${jobs.remoteJobsAvailable ?? '—'} Remotive`,
        category: 'external',
        icon: Briefcase,
        tiles: [
          {
            id: 'jobs-remotive',
            name: 'Remotive External API',
            status: jobs.status || 'healthy',
            metrics: [
              ['Provider', jobs.provider || 'Remotive Remote Jobs API'],
              ['Feed HTTP', jobs.externalFeedStatus ? `HTTP ${jobs.externalFeedStatus}` : '—'],
              ['Latency', jobs.latencyMs != null ? `${jobs.latencyMs} ms` : '—'],
              ['Remote Listings', jobs.remoteJobsAvailable != null ? jobs.remoteJobsAvailable.toLocaleString() : '—'],
              ['Internal Jobs', jobs.internalJobsCount != null ? String(jobs.internalJobsCount) : '—'],
              ['Error', jobs.error || 'None']
            ]
          }
        ]
      },
      {
        id: 'institutes-dir',
        title: 'Institutes Directory',
        subtitle: `${institutes.datasetCachedCount ? `${institutes.datasetCachedCount.toLocaleString()} cached` : 'On-demand dataset'} · ${institutes.registeredCollegeAccounts ?? 0} colleges`,
        category: 'external',
        icon: Building2,
        tiles: [
          {
            id: 'institutes-cache',
            name: 'College Directory & Cache',
            status: institutes.status || 'healthy',
            metrics: [
              ['Source', institutes.source || 'GitHub Colleges Dataset + Cache'],
              ['Cached Colleges', institutes.datasetCachedCount != null ? institutes.datasetCachedCount.toLocaleString() : 'Warm on first query'],
              ['Registered College Accounts', institutes.registeredCollegeAccounts != null ? String(institutes.registeredCollegeAccounts) : '0']
            ]
          }
        ]
      },
      {
        id: 'google-calendar',
        title: 'Google OAuth & Calendar',
        subtitle: google.configured ? 'OAuth credentials loaded' : 'Credentials missing',
        category: 'external',
        icon: Calendar,
        providerKey: 'google-calendar',
        tiles: [
          {
            id: 'google-oauth-node',
            name: 'Google OAuth / Calendar API',
            status: healthData?.integrations?.googleCalendar?.status || google.status || 'unconfigured',
            metrics: [
              ['Configured', google.configured ? 'Yes' : 'No'],
              ['Calendar Sync', google.calendarSyncEnabled ? 'Enabled' : 'Disabled'],
              ['Open Incidents', String(healthData?.integrations?.googleCalendar?.issues?.length ?? 0)]
            ]
          }
        ]
      },
      {
        id: 'firebase-fcm',
        title: 'Firebase FCM & Web Push',
        subtitle: `${firebase.registeredAndroidDevices ?? 0} Android devices registered`,
        category: 'external',
        icon: Bell,
        providerKey: 'firebase-fcm',
        tiles: [
          {
            id: 'fcm-node',
            name: 'Firebase Cloud Messaging',
            status: healthData?.integrations?.firebaseFcm?.status || firebase.status || 'unconfigured',
            metrics: [
              ['FCM Configured', firebase.configured ? 'Yes' : 'No'],
              ['Android Devices', String(firebase.registeredAndroidDevices ?? 0)],
              ['Web Push Configured', healthData?.integrations?.webPush?.configured ? 'Yes' : 'No']
            ]
          }
        ]
      }
    ];

    return list.map((cluster) => {
      const hasError = cluster.tiles.some(t => ['down', 'failing', 'configuration_error'].includes(t.status));
      const hasWarn = cluster.tiles.some(t => ['degraded', 'unconfigured'].includes(t.status));
      const clusterStatus = hasError ? 'down' : hasWarn ? 'degraded' : 'healthy';
      return { ...cluster, status: clusterStatus };
    });
  }, [fleetData, healthData]);

  const filteredClusters = useMemo(() => {
    const q = infraSearch.trim().toLowerCase();
    return clusters.filter((c) => {
      if (infraCategory !== 'all' && c.category !== infraCategory) return false;
      if (onlyProblems && c.status === 'healthy') return false;
      if (q) {
        const matchCluster = c.title.toLowerCase().includes(q) || c.subtitle.toLowerCase().includes(q);
        const matchTile = c.tiles.some(t => t.name.toLowerCase().includes(q));
        if (!matchCluster && !matchTile) return false;
      }
      return true;
    });
  }, [clusters, infraCategory, onlyProblems, infraSearch]);

  const summaryStats = useMemo(() => {
    const allTiles = clusters.flatMap(c => c.tiles);
    const healthyTiles = allTiles.filter(t => t.status === 'healthy').length;
    const warnTiles = allTiles.filter(t => ['degraded', 'unconfigured'].includes(t.status)).length;
    const errTiles = allTiles.filter(t => ['down', 'failing', 'configuration_error'].includes(t.status)).length;

    const healthyClusters = clusters.filter(c => c.status === 'healthy').length;
    const warnClusters = clusters.filter(c => c.status === 'degraded').length;
    const errClusters = clusters.filter(c => c.status === 'down').length;

    const heapNodes = (fleetData?.backends || []).filter(b => b.memory?.heapTotalMb > 0);
    const avgHeapPct = heapNodes.length > 0
      ? Math.round(heapNodes.reduce((s, b) => s + (b.memory.heapUsedMb / b.memory.heapTotalMb) * 100, 0) / heapNodes.length)
      : 0;

    const totalCount = Math.max(1, allTiles.length);
    const rawScore = ((healthyTiles + warnTiles * 0.5) / totalCount) * 100 - (healthData?.activeIncidentCount || 0) * 3;
    const healthScore = Math.max(0, Math.min(100, Math.round(rawScore)));

    return {
      totalClusters: clusters.length,
      healthyClusters,
      warnClusters,
      errClusters,
      totalTiles: allTiles.length,
      healthyTiles,
      warnTiles,
      errTiles,
      avgHeapPct,
      healthScore,
      hitRate: fleetData?.redis?.localNode?.hitRatePercent ?? 0,
      avgLatency: fleetData?.summary?.fleetAvgLatencyMs ?? null
    };
  }, [clusters, fleetData, healthData]);

  useEffect(() => {
    if (!fleetData?.timestamp) return;
    const label = format(new Date(fleetData.timestamp), 'HH:mm:ss');
    const latencyVal = fleetData?.summary?.fleetAvgLatencyMs ?? fleetData?.externals?.mongodb?.latencyMs ?? 0;
    const heapVal = summaryStats.avgHeapPct || 0;
    const healthyPct = summaryStats.totalTiles > 0
      ? Math.round((summaryStats.healthyTiles / summaryStats.totalTiles) * 100)
      : 100;

    setTelemetryHistory((prev) => {
      if (prev.length > 0 && prev[prev.length - 1].timestamp === fleetData.timestamp) {
        return prev;
      }
      const next = [
        ...prev,
        {
          timestamp: fleetData.timestamp,
          time: label,
          latencyMs: latencyVal,
          heapPct: heapVal,
          healthyPct
        }
      ];
      return next.slice(-16);
    });
  }, [fleetData?.timestamp, fleetData?.summary?.fleetAvgLatencyMs, fleetData?.externals?.mongodb?.latencyMs, summaryStats.avgHeapPct, summaryStats.healthyTiles, summaryStats.totalTiles]);

  const statusPieData = useMemo(() => {
    const items = [
      { name: 'Healthy', value: summaryStats.healthyTiles, color: '#10b981' },
      { name: 'Warning / Unset', value: summaryStats.warnTiles, color: '#f59e0b' },
      { name: 'Error / Down', value: summaryStats.errTiles, color: '#f43f5e' }
    ].filter(d => d.value > 0);
    return items.length > 0 ? items : [{ name: 'No Data', value: 1, color: '#64748b' }];
  }, [summaryStats.healthyTiles, summaryStats.warnTiles, summaryStats.errTiles]);

  const latencyChartData = useMemo(() => {
    const ext = fleetData?.externals || {};
    const rows = [
      ...(fleetData?.backends || []).map((b, i) => ({
        name: b.name?.replace('Backend Server ', 'API-') || `API-${i + 1}`,
        latency: b.latencyMs ?? 0,
        status: b.status || 'degraded'
      })),
      {
        name: 'MongoDB',
        latency: ext.mongodb?.latencyMs ?? 0,
        status: ext.mongodb?.status || 'degraded'
      },
      {
        name: 'Redis',
        latency: fleetData?.redis?.nodes?.[0]?.latencyMs ?? 0,
        status: fleetData?.redis?.nodes?.[0]?.status || 'healthy'
      },
      {
        name: 'Frontend',
        latency: fleetData?.frontend?.latencyMs ?? 0,
        status: fleetData?.frontend?.status || 'degraded'
      },
      {
        name: 'Cloudinary',
        latency: ext.cloudinary?.latencyMs ?? 0,
        status: ext.cloudinary?.status || 'degraded'
      },
      {
        name: 'Brevo',
        latency: ext.brevo?.latencyMs ?? 0,
        status: ext.brevo?.status || 'degraded'
      },
      {
        name: 'Jobs API',
        latency: ext.jobs?.latencyMs ?? 0,
        status: ext.jobs?.status || 'degraded'
      },
      {
        name: 'Institutes',
        latency: ext.institutes?.latencyMs ?? 0,
        status: ext.institutes?.status || 'healthy'
      }
    ];
    return rows.map((r) => ({
      ...r,
      fill: r.status === 'down' || r.status === 'failing'
        ? '#f43f5e'
        : r.latency > 700 || r.status === 'degraded' || r.status === 'unconfigured'
          ? '#f59e0b'
          : '#10b981'
    }));
  }, [fleetData]);

  const incidentSeverityStats = useMemo(() => {
    const counts = { critical: 0, high: 0, medium: 0, low: 0 };
    (incidentsData?.incidents || []).forEach((inc) => {
      const k = String(inc.severity || 'low').toLowerCase();
      if (counts[k] !== undefined) counts[k] += 1;
    });
    return counts;
  }, [incidentsData]);

  const filteredIncidents = (incidentsData?.incidents || []).filter(inc => {
    if (!searchTerm) return true;
    const term = searchTerm.toLowerCase();
    return (
      inc.title?.toLowerCase().includes(term) ||
      inc.incidentCode?.toLowerCase().includes(term) ||
      inc.provider?.toLowerCase().includes(term)
    );
  });

  const getSeverityBadge = (severity) => {
    const colors = {
      critical: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30',
      high: 'bg-orange-500/15 text-orange-600 dark:text-orange-400 border-orange-500/30',
      medium: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30',
      low: 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30'
    };
    return (
      <span className={`px-2 py-0.5 text-[11px] font-bold uppercase rounded-md border ${colors[severity] || colors.low}`}>
        {severity}
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {/* ── Top Infrastructure Header ─────────────────────────────────────── */}
      <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b101b] p-5 sm:p-6 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500 animate-pulse" />
              <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
                Infrastructure &amp; System Health
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
              Real-time node monitoring across 3 backend servers, MongoDB Atlas, Redis caches, Brevo, Cloudinary, Jobs, and Institutes
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {fleetData?.timestamp && (
              <span className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mr-1">
                <Clock className="w-3.5 h-3.5" />
                Last sync {formatDistanceToNow(new Date(fleetData.timestamp), { addSuffix: true })}
              </span>
            )}
            <select
              aria-label="Auto-refresh interval"
              value={pollIntervalMs}
              onChange={(e) => setPollIntervalMs(Number(e.target.value))}
              className="px-3 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 outline-none"
            >
              <option value={15000}>Auto: 15s</option>
              <option value={30000}>Auto: 30s</option>
              <option value={60000}>Auto: 60s</option>
              <option value={0}>Auto: Off</option>
            </select>
            <button
              type="button"
              onClick={() => {
                probeFleetMutation.mutate();
                refetchHealth();
                refetchIncidents();
              }}
              disabled={probeFleetMutation.isLoading || fetchingFleet}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white shadow-sm transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${probeFleetMutation.isLoading || fetchingFleet ? 'animate-spin' : ''}`} />
              {probeFleetMutation.isLoading ? 'Probing...' : 'Update / Probe'}
            </button>
          </div>
        </div>

        {/* ── 4 Top KPI Summary Cards (Cubbit-inspired) ─────────────────── */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mt-6">
          {/* Card 1: Composite SLA & Clusters */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#111827] p-4 flex items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
                <Server className="w-4 h-4 text-blue-500" />
                Platform SLA &amp; Clusters
              </div>
              <div className="text-3xl font-bold text-slate-900 dark:text-white mt-1.5">{summaryStats.totalClusters}</div>
              <div className="flex flex-wrap items-center gap-2.5 mt-2.5 text-[11px] font-medium text-slate-600 dark:text-slate-400">
                <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-500" /> {summaryStats.healthyClusters}</span>
                <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-amber-400" /> {summaryStats.warnClusters}</span>
                <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-rose-500" /> {summaryStats.errClusters}</span>
              </div>
            </div>
            <RadialHealthGauge score={summaryStats.healthScore} />
          </div>

          {/* Card 2: Nodes */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#111827] p-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
              <Activity className="w-4 h-4 text-emerald-500" />
              Monitored Endpoints
            </div>
            <div className="grid grid-cols-3 gap-2 mt-2">
              <div>
                <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">Healthy</p>
                <p className="text-2xl font-bold text-slate-900 dark:text-white">{summaryStats.healthyTiles}</p>
              </div>
              <div>
                <p className="text-[11px] text-amber-600 dark:text-amber-400 font-semibold">Warnings</p>
                <p className="text-2xl font-bold text-slate-900 dark:text-white">{summaryStats.warnTiles}</p>
              </div>
              <div>
                <p className="text-[11px] text-rose-600 dark:text-rose-400 font-semibold">Error</p>
                <p className="text-2xl font-bold text-slate-900 dark:text-white">{summaryStats.errTiles}</p>
              </div>
            </div>
            <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden flex mt-3">
              {summaryStats.totalTiles > 0 && (
                <>
                  <div className="bg-emerald-500 h-full" style={{ width: `${(summaryStats.healthyTiles / summaryStats.totalTiles) * 100}%` }} />
                  <div className="bg-amber-400 h-full" style={{ width: `${(summaryStats.warnTiles / summaryStats.totalTiles) * 100}%` }} />
                  <div className="bg-rose-500 h-full" style={{ width: `${(summaryStats.errTiles / summaryStats.totalTiles) * 100}%` }} />
                </>
              )}
            </div>
          </div>

          {/* Card 3: MongoDB & Heap */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#111827] p-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
              <Database className="w-4 h-4 text-indigo-500" />
              Database &amp; Heap Load
            </div>
            <div className="flex items-baseline gap-2 mt-2">
              <span className="text-3xl font-bold text-slate-900 dark:text-white">{summaryStats.avgHeapPct}%</span>
              <span className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold">
                {fleetData?.externals?.mongodb?.dataSizeMb != null ? `${fleetData.externals.mongodb.dataSizeMb} MB DB` : 'Heap Avg'}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {fleetData?.externals?.mongodb?.collections ?? '—'} Mongo collections · Ping {fleetData?.externals?.mongodb?.latencyMs ?? '—'} ms
            </p>
            <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden mt-3">
              <div className="bg-blue-500 h-full rounded-full transition-all" style={{ width: `${Math.min(100, summaryStats.avgHeapPct)}%` }} />
            </div>
          </div>

          {/* Card 4: Avg Latency & Cache */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#111827] p-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
              <Zap className="w-4 h-4 text-cyan-500" />
              Fleet Latency &amp; Cache
            </div>
            <div className="flex items-baseline gap-2 mt-2">
              <span className="text-3xl font-bold text-slate-900 dark:text-white">
                {summaryStats.avgLatency != null ? `${summaryStats.avgLatency}ms` : '—'}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">avg probe</span>
            </div>
            <div className="grid grid-cols-2 gap-3 mt-3 text-[11px]">
              <div>
                <div className="flex justify-between text-slate-500 dark:text-slate-400 mb-1">
                  <span>Cache Hit</span>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">{summaryStats.hitRate}%</span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div className="bg-blue-500 h-full rounded-full" style={{ width: `${Math.min(100, summaryStats.hitRate)}%` }} />
                </div>
              </div>
              <div>
                <div className="flex justify-between text-slate-500 dark:text-slate-400 mb-1">
                  <span>Incidents</span>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">{healthData?.activeIncidentCount ?? 0}</span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${(healthData?.activeIncidentCount ?? 0) > 0 ? 'bg-amber-500' : 'bg-emerald-500'}`}
                    style={{ width: (healthData?.activeIncidentCount ?? 0) > 0 ? '60%' : '100%' }}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* ── Intelligent Observability & Visualizations Deck ─────────────── */}
        <div className="mt-6 pt-5 border-t border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Activity className="w-4 h-4 text-blue-500" />
                Live Observability &amp; Telemetry Visualizations
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Real-time latency distribution, endpoint health breakdown, rolling trendlines, and live service topology
              </p>
            </div>
            <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-100 dark:bg-slate-900 self-start">
              <button
                type="button"
                onClick={() => setActiveVisualTab('telemetry')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  activeVisualTab === 'telemetry'
                    ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Telemetry Charts
              </button>
              <button
                type="button"
                onClick={() => setActiveVisualTab('topology')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  activeVisualTab === 'topology'
                    ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Architecture Topology
              </button>
            </div>
          </div>

          {activeVisualTab === 'telemetry' ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Chart 1: Rolling Latency & Heap Trend */}
              <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#111827] p-4">
                <div className="flex items-center justify-between mb-2">
                  <div>
                    <p className="text-xs font-bold text-slate-800 dark:text-slate-100">Fleet Latency &amp; Heap Trend</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Rolling probe ticks (ms vs heap %)</p>
                  </div>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
                    {telemetryHistory.length} samples
                  </span>
                </div>
                <div className="h-48 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={telemetryHistory.length > 0 ? telemetryHistory : [{ time: 'Now', latencyMs: summaryStats.avgLatency ?? 0, heapPct: summaryStats.avgHeapPct }]} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                      <defs>
                        <linearGradient id="latencyGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.35} />
                          <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                        </linearGradient>
                        <linearGradient id="heapGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#10b981" stopOpacity={0.3} />
                          <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                      <XAxis dataKey="time" tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                      <RechartsTooltip
                        contentStyle={{
                          backgroundColor: '#0f172a',
                          borderColor: '#334155',
                          borderRadius: '10px',
                          fontSize: '11px',
                          color: '#f8fafc'
                        }}
                      />
                      <Area type="monotone" dataKey="latencyMs" name="Avg Latency (ms)" stroke="#3b82f6" strokeWidth={2} fill="url(#latencyGrad)" />
                      <Area type="monotone" dataKey="heapPct" name="Heap Load (%)" stroke="#10b981" strokeWidth={2} fill="url(#heapGrad)" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Chart 2: Cross-Service Latency Bar Comparison */}
              <div className="lg:col-span-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#111827] p-4">
                <div className="flex items-center justify-between mb-2">
                  <div>
                    <p className="text-xs font-bold text-slate-800 dark:text-slate-100">Service Latency Map</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Live response time by component (ms)</p>
                  </div>
                </div>
                <div className="h-48 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={latencyChartData} margin={{ top: 8, right: 6, left: -18, bottom: 14 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                      <XAxis dataKey="name" tick={{ fontSize: 9, fill: '#94a3b8' }} interval={0} angle={-22} textAnchor="end" axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                      <RechartsTooltip
                        formatter={(val) => [`${val} ms`, 'Latency']}
                        contentStyle={{
                          backgroundColor: '#0f172a',
                          borderColor: '#334155',
                          borderRadius: '10px',
                          fontSize: '11px',
                          color: '#f8fafc'
                        }}
                      />
                      <Bar dataKey="latency" radius={[6, 6, 0, 0]} maxBarSize={24}>
                        {latencyChartData.map((entry, idx) => (
                          <Cell key={`bar-${idx}`} fill={entry.fill} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Chart 3: Endpoint Status Donut + Incident Severity */}
              <div className="lg:col-span-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#111827] p-4 flex flex-col justify-between">
                <div>
                  <p className="text-xs font-bold text-slate-800 dark:text-slate-100">Endpoint Status Split</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Live proportion across {summaryStats.totalTiles} probes</p>
                </div>
                <div className="relative h-32 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={statusPieData}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={36}
                        outerRadius={52}
                        paddingAngle={3}
                        stroke="none"
                      >
                        {statusPieData.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={entry.color} />
                        ))}
                      </Pie>
                      <RechartsTooltip
                        contentStyle={{
                          backgroundColor: '#0f172a',
                          borderColor: '#334155',
                          borderRadius: '10px',
                          fontSize: '11px',
                          color: '#f8fafc'
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-base font-extrabold text-slate-900 dark:text-white">{summaryStats.totalTiles}</span>
                    <span className="text-[9px] uppercase text-slate-400 font-semibold">Probes</span>
                  </div>
                </div>
                <div className="grid grid-cols-4 gap-1 pt-2 border-t border-slate-200 dark:border-slate-800 text-center">
                  {[
                    { label: 'Crit', count: incidentSeverityStats.critical, cls: 'text-rose-500' },
                    { label: 'High', count: incidentSeverityStats.high, cls: 'text-orange-500' },
                    { label: 'Med', count: incidentSeverityStats.medium, cls: 'text-amber-500' },
                    { label: 'Low', count: incidentSeverityStats.low, cls: 'text-blue-500' }
                  ].map((s) => (
                    <div key={s.label}>
                      <p className={`text-xs font-extrabold ${s.cls}`}>{s.count}</p>
                      <p className="text-[9px] text-slate-500 dark:text-slate-400 uppercase">{s.label}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            /* Interactive Live Architecture Topology Map */
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#111827] p-4 sm:p-5 overflow-x-auto">
              <div className="min-w-[680px] grid grid-cols-3 gap-6 items-center">
                {/* Tier 1: Frontend Edge */}
                <div className="space-y-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Edge &amp; Client Layer</p>
                  {clusters.filter(c => c.id === 'frontend-edge').map((edge) => {
                    const edgeStyle = getStatusStyle(edge.status);
                    return (
                      <button
                        key={edge.id}
                        type="button"
                        onClick={() => edge.tiles[0] && setSelectedNode({ ...edge.tiles[0], clusterTitle: edge.title })}
                        className="w-full text-left rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/80 p-3 hover:border-blue-500/50 transition-all shadow-sm"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                            <Globe className="w-3.5 h-3.5 text-blue-500" />
                            Frontend CDN
                          </span>
                          <span className={`w-2.5 h-2.5 rounded-full ${edgeStyle.dot} animate-pulse`} />
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">{edge.subtitle}</p>
                      </button>
                    );
                  })}
                </div>

                {/* Tier 2: 3 Backend Compute Servers */}
                <div className="space-y-2.5 relative">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Backend Compute Fleet</p>
                  {(clusters.find(c => c.id === 'backend-fleet')?.tiles || []).map((node) => {
                    const st = getStatusStyle(node.status);
                    return (
                      <button
                        key={node.id}
                        type="button"
                        onClick={() => setSelectedNode({ ...node, clusterTitle: 'Backend Compute Fleet' })}
                        className="w-full text-left rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/80 px-3 py-2.5 hover:border-blue-500/50 transition-all flex items-center justify-between gap-2 shadow-sm"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 dark:text-white truncate flex items-center gap-1.5">
                            <Server className="w-3.5 h-3.5 text-indigo-500 flex-shrink-0" />
                            {node.name}
                          </p>
                          <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                            {node.metrics.find(m => m[0] === 'Latency')?.[1] || 'Probe active'}
                          </p>
                        </div>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${st.badge}`}>
                          {st.label}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Tier 3: Data Stores & External APIs */}
                <div className="space-y-2">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Data, Cache &amp; External APIs</p>
                  <div className="grid grid-cols-2 gap-2">
                    {clusters.filter(c => !['backend-fleet', 'frontend-edge'].includes(c.id)).map((svc) => {
                      const st = getStatusStyle(svc.status);
                      const SvcIcon = svc.icon;
                      return (
                        <button
                          key={svc.id}
                          type="button"
                          onClick={() => svc.tiles[0] && setSelectedNode({ ...svc.tiles[0], clusterTitle: svc.title, providerKey: svc.providerKey })}
                          className="text-left rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/80 p-2.5 hover:border-blue-500/50 transition-all shadow-sm"
                        >
                          <div className="flex items-center justify-between gap-1">
                            <SvcIcon className="w-3.5 h-3.5 text-cyan-500 flex-shrink-0" />
                            <span className={`w-2 h-2 rounded-full ${st.dot}`} />
                          </div>
                          <p className="text-[11px] font-bold text-slate-900 dark:text-white truncate mt-1">{svc.title.replace(' Cluster', '').replace(' Email API & SMTP', '')}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* ── Filter Bar ────────────────────────────────────────────────── */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mt-6 pt-5 border-t border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            {[
              { id: 'all', label: `All (${clusters.length})` },
              { id: 'compute', label: 'Servers & Edge' },
              { id: 'data', label: 'MongoDB & Redis' },
              { id: 'external', label: 'Externals (Brevo, Cloudinary, Jobs, Institutes)' }
            ].map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setInfraCategory(pill.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                  infraCategory === pill.id
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer select-none">
              <span>Show only problems</span>
              <input
                type="checkbox"
                checked={onlyProblems}
                onChange={(e) => setOnlyProblems(e.target.checked)}
                className="sr-only peer"
              />
              <span className="w-9 h-5 bg-slate-200 dark:bg-slate-700 rounded-full relative transition-colors peer-checked:bg-rose-500 after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:w-4 after:h-4 after:bg-white after:rounded-full after:transition-transform peer-checked:after:translate-x-4" />
            </label>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={infraSearch}
                onChange={(e) => setInfraSearch(e.target.value)}
                placeholder="Search service or node..."
                className="pl-8 pr-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-200 outline-none focus:ring-2 focus:ring-blue-500/30 w-48 sm:w-56"
              />
            </div>

            <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
              <button
                type="button"
                aria-label="Grid view"
                onClick={() => setViewMode('grid')}
                className={`p-1.5 ${viewMode === 'grid' ? 'bg-blue-600 text-white' : 'bg-slate-50 dark:bg-slate-900 text-slate-500'}`}
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="List view"
                onClick={() => setViewMode('list')}
                className={`p-1.5 ${viewMode === 'list' ? 'bg-blue-600 text-white' : 'bg-slate-50 dark:bg-slate-900 text-slate-500'}`}
              >
                <List className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* ── Node Matrix Grid / List View ──────────────────────────────── */}
        {loadingFleet && !fleetData ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 mt-5">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <div key={n} className="h-36 rounded-2xl bg-slate-100 dark:bg-slate-800/60 animate-pulse" />
            ))}
          </div>
        ) : filteredClusters.length === 0 ? (
          <div className="mt-5 rounded-2xl border border-slate-200 dark:border-slate-800 p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            No infrastructure nodes match the current filter.
          </div>
        ) : viewMode === 'grid' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 mt-5">
            {filteredClusters.map((cluster) => {
              const Icon = cluster.icon;
              const clusterStyle = getStatusStyle(cluster.status);
              return (
                <div
                  key={cluster.id}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-[#111827] p-4 hover:border-blue-500/40 transition-all"
                >
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Icon className="w-4 h-4 text-blue-500 flex-shrink-0" />
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">{cluster.title}</h3>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">{cluster.subtitle}</p>
                    </div>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border flex-shrink-0 ${clusterStyle.badge}`}>
                      {clusterStyle.label}
                    </span>
                  </div>

                  {/* Mini Visual Health Ratio Bar */}
                  {cluster.tiles.length > 0 && (
                    <div className="mt-2.5 flex items-center gap-2">
                      <div className="flex-1 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden flex">
                        {cluster.tiles.map((t) => (
                          <div
                            key={`bar-${t.id}`}
                            className={`h-full flex-1 ${getStatusStyle(t.status).dot}`}
                          />
                        ))}
                      </div>
                      {cluster.providerKey && (
                        <button
                          type="button"
                          onClick={() => testIntegrationMutation.mutate(cluster.providerKey)}
                          disabled={testIntegrationMutation.isLoading}
                          className="text-[10px] font-semibold text-blue-600 dark:text-blue-400 hover:underline flex-shrink-0"
                        >
                          Test
                        </button>
                      )}
                    </div>
                  )}

                  {/* Interactive Cubbit-style Status Tiles */}
                  <div className="flex flex-wrap gap-2 mt-3">
                    {cluster.tiles.map((tile) => {
                      const tileStyle = getStatusStyle(tile.status);
                      const isSelected = selectedNode?.id === tile.id;
                      return (
                        <button
                          key={tile.id}
                          type="button"
                          onClick={() => setSelectedNode({ ...tile, clusterTitle: cluster.title, providerKey: cluster.providerKey })}
                          title={`${tile.name} (${tileStyle.label})`}
                          className={`group relative h-10 min-w-[3.25rem] px-2.5 rounded-lg text-white text-[11px] font-semibold shadow-sm transition-all flex items-center justify-center ${tileStyle.tile} ${
                            isSelected ? 'ring-2 ring-offset-2 ring-blue-500 dark:ring-offset-[#111827] scale-[1.03]' : ''
                          }`}
                        >
                          <span className="truncate max-w-[120px]">{tile.name.split(' ')[0]}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="mt-5 overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-100 dark:bg-slate-900 text-slate-500 dark:text-slate-400 uppercase text-[11px]">
                <tr>
                  <th className="px-4 py-3">Cluster / Integration</th>
                  <th className="px-4 py-3">Details</th>
                  <th className="px-4 py-3">Nodes</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filteredClusters.map((cluster) => {
                  const st = getStatusStyle(cluster.status);
                  return (
                    <tr
                      key={cluster.id}
                      onClick={() => setSelectedNode({ ...cluster.tiles[0], clusterTitle: cluster.title, providerKey: cluster.providerKey })}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                    >
                      <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">{cluster.title}</td>
                      <td className="px-4 py-3 text-slate-500 dark:text-slate-400">{cluster.subtitle}</td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{cluster.tiles.length}</td>
                      <td className="px-4 py-3">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${st.badge}`}>{st.label}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* ── Selected Node / External Inspector Drawer ─────────────────── */}
        <AnimatePresence>
          {selectedNode && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              className="mt-5 rounded-2xl border border-blue-500/30 bg-slate-50 dark:bg-[#111827] p-5 shadow-lg"
            >
              <div className="flex items-start justify-between gap-3 mb-4">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                    {selectedNode.clusterTitle}
                  </p>
                  <div className="flex items-center gap-2.5 mt-0.5">
                    <h4 className="text-base font-bold text-slate-900 dark:text-white">{selectedNode.name}</h4>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${getStatusStyle(selectedNode.status).badge}`}>
                      {getStatusStyle(selectedNode.status).label}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {selectedNode.providerKey && (
                    <button
                      type="button"
                      onClick={() => testIntegrationMutation.mutate(selectedNode.providerKey)}
                      disabled={testIntegrationMutation.isLoading}
                      className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors disabled:opacity-50"
                    >
                      {testIntegrationMutation.isLoading ? 'Testing...' : 'Test Live'}
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label="Close node inspector"
                    onClick={() => setSelectedNode(null)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {(selectedNode.metrics || []).map(([k, v]) => (
                  <div key={k} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b101b] p-3">
                    <p className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 font-semibold">{k}</p>
                    <p className="text-xs font-mono text-slate-900 dark:text-slate-100 mt-1 break-all">{v || '—'}</p>
                  </div>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* ── Communication, Presence & Call Diagnostics (Admin-Only) ───────── */}
      {commDiagData && (
        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b101b] p-5 sm:p-6 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Radio className="w-5 h-5 text-indigo-500" />
              <div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                  Real-Time Communication, Calling &amp; Presence Diagnostics
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Live backend coordination Redis writability, presence registry, WebRTC TURN readiness, and client signaling diagnostics.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => refetchCommDiag()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh Diagnostics
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-4">
              <p className="text-[11px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400">
                Shared Coordination Redis
              </p>
              <p className="text-sm font-bold text-slate-900 dark:text-white mt-1 capitalize">
                {commDiagData.coordinationRedis?.status || 'unknown'}
                {commDiagData.coordinationRedis?.permissionDenied ? ' (NOPERM Read-Only)' : ''}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Writable: {String(Boolean(commDiagData.coordinationRedis?.writable))} · Adapter: {commDiagData.coordinationRedis?.adapter?.mode || 'unknown'}
              </p>
              {commDiagData.coordinationRedis?.lastError && (
                <p className="text-[11px] text-rose-500 mt-1 truncate" title={commDiagData.coordinationRedis.lastError}>
                  {commDiagData.coordinationRedis.lastError}
                </p>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-4">
              <p className="text-[11px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400">
                Presence Registry
              </p>
              <p className="text-sm font-bold text-slate-900 dark:text-white mt-1">
                {commDiagData.presence?.activeUsersCount ?? commDiagData.coordinationRedis?.activeUsersCount ?? 0} online users
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Local sockets: {commDiagData.callFlowTelemetry?.connectedLocalSockets ?? 0} · Sessions: {commDiagData.coordinationRedis?.activeSessionsCount ?? 0}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                Cross-instance: {commDiagData.coordinationRedis?.crossInstanceCoordinated ? 'Active' : 'Degraded / Local'}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-4">
              <p className="text-[11px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400">
                WebRTC TURN &amp; LiveKit SFU
              </p>
              <p className="text-sm font-bold text-slate-900 dark:text-white mt-1 flex items-center gap-1.5">
                <PhoneCall className="w-3.5 h-3.5 text-emerald-500" />
                TURN: {commDiagData.webrtc?.turn?.configured ? commDiagData.webrtc?.turn?.provider : 'STUN-only'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Group SFU: {commDiagData.webrtc?.livekit?.configured ? 'Configured' : 'Disabled'}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                Call Attempts: {commDiagData.callFlowTelemetry?.callAttempts ?? 0} (Delivered: {commDiagData.callFlowTelemetry?.callDelivered ?? 0})
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-4">
              <p className="text-[11px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400">
                Client Socket &amp; Call Session
              </p>
              <p className="text-sm font-bold text-slate-900 dark:text-white mt-1">
                {socketConnected ? `Connected (${socketDiagnostics?.transport || 'ws'})` : (socketDiagnostics?.status || 'Disconnected')}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Call state: {callState || 'idle'} · TURN: {turnMeta?.turnConfigured ? turnMeta.turnProvider : 'stun-only'}
              </p>
              {callDiagnostics?.lastErrorCode && (
                <p className="text-[11px] text-rose-500 mt-1 truncate" title={callDiagnostics.lastErrorMessage || ''}>
                  Last error: {callDiagnostics.lastErrorCode}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Error Incidents Section ───────────────────────────────────────── */}
      <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b101b] p-5 sm:p-6 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-5 h-5 text-amber-500" />
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">System Incidents &amp; Alerts</h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search incidents..."
                className="pl-8 pr-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-200 outline-none"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
              className="px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200"
            >
              <option value="">All Statuses</option>
              <option value="open">Open</option>
              <option value="acknowledged">Acknowledged</option>
              <option value="investigating">Investigating</option>
              <option value="resolved">Resolved</option>
              <option value="ignored">Ignored</option>
            </select>
            <select
              value={severityFilter}
              onChange={(e) => { setSeverityFilter(e.target.value); setPage(1); }}
              className="px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200"
            >
              <option value="">All Severities</option>
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
          </div>
        </div>

        {loadingIncidents ? (
          <div className="h-24 rounded-2xl bg-slate-100 dark:bg-slate-800/50 animate-pulse" />
        ) : filteredIncidents.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto mb-2" />
            No system incidents match the active filters.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-100 dark:bg-slate-900 text-slate-500 dark:text-slate-400 uppercase text-[11px]">
                <tr>
                  <th className="px-4 py-3">Severity</th>
                  <th className="px-4 py-3">Provider</th>
                  <th className="px-4 py-3">Title</th>
                  <th className="px-4 py-3">Count</th>
                  <th className="px-4 py-3">Last Seen</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filteredIncidents.map((inc) => (
                  <tr key={inc._id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3">{getSeverityBadge(inc.severity)}</td>
                    <td className="px-4 py-3 font-mono text-slate-700 dark:text-slate-300">{inc.provider}</td>
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">{inc.title}</td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-400">{inc.occurrences || 1}</td>
                    <td className="px-4 py-3 text-slate-500 dark:text-slate-400">
                      {inc.lastSeen ? formatDistanceToNow(new Date(inc.lastSeen), { addSuffix: true }) : '—'}
                    </td>
                    <td className="px-4 py-3 capitalize font-semibold text-slate-700 dark:text-slate-300">{inc.status}</td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedIncident(inc)}
                        className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 font-semibold hover:underline"
                      >
                        <Eye className="w-3.5 h-3.5" /> View
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── Incident Detail Modal ─────────────────────────────────────────── */}
      <AnimatePresence>
        {selectedIncident && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b101b] p-6 shadow-2xl space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    {getSeverityBadge(selectedIncident.severity)}
                    <span className="text-xs font-mono text-slate-500">{selectedIncident.incidentCode}</span>
                  </div>
                  <h4 className="text-lg font-bold text-slate-900 dark:text-white mt-2">{selectedIncident.title}</h4>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedIncident(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {selectedIncident.recommendedAction && (
                <div className="rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 p-3 text-xs text-amber-800 dark:text-amber-300">
                  <strong>Recommended Action:</strong> {selectedIncident.recommendedAction}
                </div>
              )}

              {selectedIncident.sanitizedStack && (
                <div className="relative rounded-xl bg-slate-900 text-slate-100 p-3 text-[11px] font-mono overflow-x-auto">
                  <button
                    type="button"
                    onClick={() => handleCopy(selectedIncident.sanitizedStack, 'stack')}
                    className="absolute top-2 right-2 p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
                  >
                    {copiedKey === 'stack' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                  <pre className="whitespace-pre-wrap">{selectedIncident.sanitizedStack}</pre>
                </div>
              )}

              <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <textarea
                  value={adminNote}
                  onChange={(e) => setAdminNote(e.target.value)}
                  placeholder="Optional admin resolution note..."
                  rows={2}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white outline-none"
                />
                <div className="flex flex-wrap gap-2">
                  {['investigating', 'resolved', 'ignored'].map((st) => (
                    <button
                      key={st}
                      type="button"
                      disabled={updateStatusMutation.isLoading}
                      onClick={() => updateStatusMutation.mutate({ id: selectedIncident._id, status: st, note: adminNote })}
                      className="px-3.5 py-1.5 rounded-xl text-xs font-semibold capitalize bg-blue-600 hover:bg-blue-500 text-white transition-colors"
                    >
                      Mark {st}
                    </button>
                  ))}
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
