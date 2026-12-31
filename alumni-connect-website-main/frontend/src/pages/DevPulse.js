import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from 'react-query';
import {
  Activity, Code, GitCommit, Trophy, TrendingUp, AlertCircle, Settings,
  ExternalLink, Star, Zap, Target, ArrowLeft, CheckCircle2, XCircle,
  Loader2, RefreshCw, GitFork, Users, BookOpen, Globe, Heart, Plus
} from 'lucide-react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import CalendarHeatmap from 'react-calendar-heatmap';
import 'react-calendar-heatmap/dist/styles.css';
import { api } from '../utils/api';
import { getSafeExternalUrl } from '../utils/safeUrl';
import { useAuth } from '../contexts/AuthContext';
import UserAvatar from '../components/UserAvatar';
import {
  PieChart, Pie, Cell, Tooltip as RechartsTooltip, ResponsiveContainer,
  RadarChart, Radar, PolarGrid, PolarAngleAxis, PolarRadiusAxis,
  BarChart, Bar, XAxis, YAxis, CartesianGrid, LabelList, LineChart, Line
} from 'recharts';
import PlatformIcon from '../components/PlatformIcon';
import AddCustomPlatformModal from '../components/integrations/AddCustomPlatformModal';
import LogCustomActivityModal from '../components/integrations/LogCustomActivityModal';
import CustomPlatformCard from '../components/integrations/CustomPlatformCard';

// ── Heatmap styles ─────────────────────────────────────────────────────────
const heatmapStyles = `
  .react-calendar-heatmap .color-empty { fill: #1e293b; }
  .react-calendar-heatmap .color-scale-1 { fill: #0e4429; }
  .react-calendar-heatmap .color-scale-2 { fill: #006d32; }
  .react-calendar-heatmap .color-scale-3 { fill: #26a641; }
  .react-calendar-heatmap .color-scale-4 { fill: #39d353; }
  .react-calendar-heatmap text { font-size: 10px; fill: #64748b; font-weight: 500; }
  .react-calendar-heatmap rect { rx: 3px; ry: 3px; stroke: #0f172a; stroke-width: 2px; }
  .react-calendar-heatmap rect:hover { stroke: #94a3b8; stroke-width: 1px; }
`;

// ── Platform config ────────────────────────────────────────────────────────
const PLATFORMS = [
  { key: 'overview',   label: 'Overview',     icon: Activity,   color: '#6366f1' },
  { key: 'github',     label: 'GitHub',       icon: (props) => <PlatformIcon platform="github" {...props} />,  color: '#e2e8f0' },
  { key: 'leetcode',   label: 'LeetCode',     icon: (props) => <PlatformIcon platform="leetcode" {...props} />,       color: '#f59e0b' },
  { key: 'hackerrank', label: 'HackerRank',   icon: (props) => <PlatformIcon platform="hackerrank" {...props} />,     color: '#22c55e' },
  { key: 'gfg',        label: 'GeeksforGeeks',icon: (props) => <PlatformIcon platform="gfg" {...props} />, color: '#10b981' },
  { key: 'codechef',   label: 'CodeChef',     icon: (props) => <PlatformIcon platform="codechef" {...props} />,     color: '#8b5cf6' },
  { key: 'codeforces', label: 'Codeforces',   icon: (props) => <PlatformIcon platform="codeforces" {...props} />,        color: '#ef4444' },
  { key: 'duolingo',   label: 'Duolingo',     icon: (props) => <PlatformIcon platform="duolingo" {...props} />,      color: '#58CC02' },
  { key: 'others',     label: 'Others',       icon: Globe,      color: '#6366f1' },
];

const GITHUB_LANG_COLOR_MAP = {
  JavaScript: '#f1e05a',
  TypeScript: '#3178c6',
  Python: '#3572A5',
  Java: '#b07219',
  'C++': '#f34b7d',
  C: '#555555',
  'C#': '#178600',
  Go: '#00ADD8',
  Rust: '#dea584',
  HTML: '#e34c26',
  CSS: '#563d7c',
  SCSS: '#c6538c',
  Kotlin: '#A97BFF',
  Swift: '#F05138',
  Dart: '#00B4AB',
  PHP: '#4F5D95',
  Ruby: '#701516',
  Shell: '#89e051',
  'Jupyter Notebook': '#DA5B0B',
  Vue: '#41b883',
  Svelte: '#ff3e00',
  SQL: '#e38c00',
};

const LANG_PALETTE = [
  '#f1e05a',
  '#3178c6',
  '#10b981',
  '#f97316',
  '#f34b7d',
  '#8b5cf6',
  '#06b6d4',
  '#e34c26',
  '#22c55e',
  '#ec4899',
];

const resolveDistinctLanguages = (languages = []) => {
  if (!Array.isArray(languages) || languages.length === 0) return [];
  const used = new Set();
  const hasDuplicates = new Set(languages.map(l => (l.color || '').toLowerCase()).filter(Boolean)).size <= 1 && languages.length > 1;
  return languages.map((lang) => {
    const preferred = hasDuplicates ? (GITHUB_LANG_COLOR_MAP[lang.name] || null) : (lang.color || GITHUB_LANG_COLOR_MAP[lang.name]);
    let color = preferred;
    if (!color || used.has(color.toLowerCase())) {
      color = LANG_PALETTE.find(c => !used.has(c.toLowerCase())) || LANG_PALETTE[used.size % LANG_PALETTE.length];
    }
    used.add(color.toLowerCase());
    return { ...lang, color };
  });
};

const platformUrl = (stats, usernames, key) => {
  if (stats?.[key]?.url) return stats[key].url;
  const u = usernames?.[key]?.username;
  if (!u) return null;
  const bases = {
    github: `https://github.com/${u}`,
    leetcode: `https://leetcode.com/${u}`,
    hackerrank: `https://www.hackerrank.com/profile/${u}`,
    gfg: `https://www.geeksforgeeks.org/user/${u}/`,
    codechef: `https://www.codechef.com/users/${u}`,
    codeforces: `https://codeforces.com/profile/${u}`,
    duolingo: `https://www.duolingo.com/profile/${u}`,
  };
  return bases[key] || null;
};

// ── Sub-components ─────────────────────────────────────────────────────────

/** Animated score ring */
const ScoreRing = ({ score, max = 1000 }) => {
  const pct = Math.min(score / max, 1);
  const r = 48;
  const circ = 2 * Math.PI * r;
  return (
    <div className="relative w-32 h-32 flex items-center justify-center">
      <svg className="absolute inset-0 -rotate-90" viewBox="0 0 112 112">
        <circle cx="56" cy="56" r={r} fill="none" stroke="#1e293b" strokeWidth="10" />
        <motion.circle
          cx="56" cy="56" r={r} fill="none"
          stroke="url(#sg)" strokeWidth="10" strokeLinecap="round"
          strokeDasharray={circ}
          initial={{ strokeDashoffset: circ }}
          animate={{ strokeDashoffset: circ - pct * circ }}
          transition={{ duration: 1.4, ease: 'easeOut' }}
        />
        <defs>
          <linearGradient id="sg" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#6366f1" />
            <stop offset="50%" stopColor="#06b6d4" />
            <stop offset="100%" stopColor="#10b981" />
          </linearGradient>
        </defs>
      </svg>
      <div className="text-center z-10">
        <motion.div
          initial={{ opacity: 0, scale: 0.5 }} animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: 0.4, type: 'spring' }}
          className="text-3xl font-black text-gray-900 dark:text-white"
        >{score}</motion.div>
        <div className="text-[9px] uppercase tracking-widest text-gray-500 dark:text-slate-400 font-bold mt-0.5">Score</div>
      </div>
    </div>
  );
};

/** Platform connection status card */
const ConnectionStatus = ({ platformKey, stats, username, url, isPublicView, onRetry }) => {
  if (!username) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center">
        <div className="w-16 h-16 rounded-2xl bg-white dark:bg-slate-800/60 flex items-center justify-center mb-4 border border-gray-200 dark:border-slate-700/50">
          <XCircle className="w-8 h-8 text-gray-500 dark:text-slate-500" />
        </div>
        <p className="text-gray-700 dark:text-slate-300 font-semibold text-lg mb-1">Not Connected</p>
        <p className="text-gray-500 dark:text-slate-500 text-sm max-w-xs">
          {isPublicView ? 'This user hasn\'t connected this platform.' : 'Link your account in Settings to see your stats here.'}
        </p>
        {!isPublicView && (
          <Link to="/settings" className="mt-4 flex items-center gap-2 px-4 py-2 bg-indigo-500/10 border border-indigo-500/30 text-indigo-400 rounded-xl text-sm font-semibold hover:bg-indigo-500/20 transition-colors">
            <Settings className="w-4 h-4" /> Go to Settings
          </Link>
        )}
      </div>
    );
  }
  if (stats?.fetchError) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center">
        <div className="w-16 h-16 rounded-2xl bg-red-500/10 flex items-center justify-center mb-4 border border-red-500/20">
          <AlertCircle className="w-8 h-8 text-red-400" />
        </div>
        <p className="text-red-400 font-semibold text-lg mb-1">Sync Failed</p>
        <p className="text-gray-500 dark:text-slate-500 text-sm max-w-xs mb-4">
          Could not fetch data from {platformKey}. The profile may be private, the username may be incorrect, or the platform is temporarily unavailable.
        </p>
        {!isPublicView && (
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-sm font-semibold transition-colors"
              >
                <RefreshCw className="w-4 h-4" /> Retry Sync
              </button>
            )}
            <Link to="/settings" className="flex items-center gap-2 px-4 py-2 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-gray-700 dark:text-slate-300 rounded-xl text-sm font-semibold hover:bg-gray-100 dark:hover:bg-slate-700 transition-colors">
              <Settings className="w-4 h-4" /> Re-save Username to Retry
            </Link>
          </div>
        )}
      </div>
    );
  }
  if (!stats) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center">
        <Loader2 className="w-10 h-10 text-indigo-400 animate-spin mb-4" />
        <p className="text-gray-700 dark:text-slate-300 font-semibold">Syncing @{username}...</p>
        <p className="text-gray-500 dark:text-slate-500 text-sm mt-1">This may take a moment on first sync.</p>
      </div>
    );
  }
  return null; // stats are good, let parent render them
};

/** Badge card — shows real image when available */
const BadgeCard = ({ badge }) => {
  const [imgError, setImgError] = useState(false);
  const showImg = badge.imageUrl && !imgError;
  const earnedDate = badge.earnedAt ? (typeof badge.earnedAt === 'string' ? new Date(badge.earnedAt) : new Date(badge.earnedAt * 1000)) : null;
  return (
    <motion.div
      whileHover={{ y: -4, scale: 1.05 }}
      className="flex flex-col items-center gap-2 p-3 rounded-2xl border text-center cursor-default group"
      style={{ background: `${badge.color}12`, borderColor: `${badge.color}30` }}
      title={badge.name + (earnedDate ? ` · Earned ${earnedDate.toLocaleDateString()}` : '')}
    >
      <div className="w-12 h-12 flex items-center justify-center relative">
        {showImg ? (
          <img src={badge.imageUrl} alt={badge.name} onError={() => setImgError(true)} className="w-12 h-12 object-contain" loading="lazy" />
        ) : (
          <div className="w-10 h-10 rounded-xl flex items-center justify-center text-xl" style={{ background: `${badge.color}22` }}>
            {badge.icon || '🏅'}
          </div>
        )}
      </div>
      {badge.stars > 0 && (
        <div className="flex gap-0.5">
          {Array.from({ length: Math.min(badge.stars, 5) }).map((_, i) => (
            <span key={i} className="text-[10px]" style={{ color: badge.color }}>★</span>
          ))}
        </div>
      )}
      <p className="text-[11px] font-bold leading-tight line-clamp-2" style={{ color: badge.color }}>{badge.name}</p>
    </motion.div>
  );
};

/** Difficulty pill */
const DiffPill = ({ label, count, color }) => (
  <div className="flex items-center justify-between px-4 py-2.5 rounded-xl bg-gray-100 dark:bg-white/5 border border-gray-200 dark:border-white/10">
    <span className="text-sm font-semibold" style={{ color }}>{label}</span>
    <span className="text-sm font-black text-gray-900 dark:text-white">{count ?? '—'}</span>
  </div>
);

/** Stat pill */
const StatPill = ({ icon: Icon, label, value, color }) => (
  <div className="flex items-center gap-3 px-4 py-3 rounded-xl bg-gray-100 dark:bg-white/5 border border-gray-200 dark:border-white/10">
    {Icon && <Icon className="w-4 h-4 shrink-0" style={{ color }} />}
    <span className="text-sm text-gray-500 dark:text-slate-400 flex-1">{label}</span>
    <span className="text-sm font-black text-gray-900 dark:text-white">{value ?? '—'}</span>
  </div>
);

/** Platform header row */
const PlatformHeader = ({ label, username, icon: Icon, color, url, isLinked }) => (
  <div className="flex items-center justify-between mb-6">
    <div className="flex items-center gap-3">
      <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: `${color}20`, border: `1px solid ${color}30` }}>
        <Icon className="w-5 h-5" style={{ color }} />
      </div>
      <div>
        <h2 className="text-lg font-black text-gray-900 dark:text-white">{label}</h2>
        {username && <p className="text-xs text-gray-500 dark:text-slate-400">@{username}</p>}
      </div>
    </div>
    {getSafeExternalUrl(url) && (
      <a href={getSafeExternalUrl(url)} target="_blank" rel="noopener noreferrer"
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gray-100 dark:bg-white/5 border border-gray-200 dark:border-white/10 text-gray-500 dark:text-slate-400 hover:text-gray-900 dark:text-white text-xs font-semibold transition-colors">
        <ExternalLink className="w-3.5 h-3.5" /> Visit Profile
      </a>
    )}
  </div>
);

/** Clickable platform summary card for Overview tab */
const PlatformSummaryCard = ({ platformKey, label, icon: Icon, color, value, subtitle, onClick, hasError, isLinked }) => {
  return (
    <motion.div
      whileHover={{ y: -4, scale: 1.02 }}
      onClick={onClick}
      className="cursor-pointer h-full min-w-0 flex flex-col justify-between bg-white dark:bg-slate-800/40 rounded-2xl sm:rounded-3xl p-3.5 sm:p-5 border border-gray-200 dark:border-slate-700/50 hover:border-slate-500/50 transition-all relative overflow-hidden group"
    >
      <div className="absolute top-0 right-0 w-20 sm:w-24 h-20 sm:h-24 rounded-full blur-2xl opacity-20 group-hover:opacity-40 transition-opacity" style={{ background: color }}></div>
      <div className="flex items-start justify-between gap-1.5 mb-3 sm:mb-4">
        <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center border flex-shrink-0" style={{ background: `${color}15`, borderColor: `${color}30` }}>
          <Icon className="w-4 h-4 sm:w-5 sm:h-5" style={{ color }} />
        </div>
        <div className="relative z-10 flex items-center min-w-0">
          {hasError && <AlertCircle className="w-4 h-4 text-red-400 flex-shrink-0" title="Sync Failed" />}
          {!isLinked && !hasError && <span className="text-[10px] uppercase font-bold tracking-wider text-gray-500 dark:text-slate-500 text-right leading-tight">Not Linked</span>}
        </div>
      </div>
      <div className="relative z-10 min-w-0">
        <h3 className="text-xl sm:text-2xl font-black text-gray-900 dark:text-white mb-0.5 tabular-nums truncate">{value ?? '—'}</h3>
        <p className="text-[10.5px] sm:text-[11px] font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wider leading-snug break-words">{subtitle || label}</p>
      </div>
    </motion.div>
  );
};

// ── Main Component ─────────────────────────────────────────────────────────
const DevPulse = () => {
  const { user } = useAuth();
  const { userId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isPublicView = !!userId;
  const [activeTab, setActiveTab] = useState('overview');
  const [isForceSyncing, setIsForceSyncing] = useState(false);
  const [showAllLcTopics, setShowAllLcTopics] = useState(false);
  const [showAddCustomModal, setShowAddCustomModal] = useState(false);
  const [loggingCustomIntegration, setLoggingCustomIntegration] = useState(null);
  const [deletingCustomId, setDeletingCustomId] = useState(null);

  const queryKey = ['dev-activity', isPublicView ? userId : user?.email];
  const { data, isLoading, error } = useQuery(
    queryKey,
    () => isPublicView
      ? api.get(`/dev-activity/public/${userId}`)
      : api.get(`/dev-activity/${user?.email}`),
    {
      enabled: isPublicView ? !!userId : !!user?.email,
      retry: false,
    }
  );

  const stats = data?.data?.stats;
  const usernames = data?.data?.usernames;
  const customPlatforms = data?.data?.customPlatforms || { count: 0, items: [], selfReportedLogsCount: 0 };
  const alumnexScore = data?.data?.alumnexScore || 0;
  const profileName = isPublicView ? data?.data?.name : user?.name;
  const profilePhoto = isPublicView ? data?.data?.photo : user?.photo;

  const refreshCustomDevPulse = async () => {
    await queryClient.invalidateQueries(queryKey);
    queryClient.invalidateQueries(['custom-integrations']);
    queryClient.invalidateQueries(['activity-dashboard']);
  };

  const handleDeleteCustomPlatform = async (integration) => {
    setDeletingCustomId(integration._id);
    try {
      await api.delete(`/integrations/custom/${integration._id}`);
      await refreshCustomDevPulse();
    } catch (err) {
      console.error('Failed to remove custom platform:', err);
    } finally {
      setDeletingCustomId(null);
    }
  };

  const handleForceSync = async () => {
    if (isForceSyncing) return;
    setIsForceSyncing(true);
    try {
      const endpoint = isPublicView
        ? `/dev-activity/public/${userId}?force=true`
        : `/dev-activity/${user?.email}?force=true`;
      const freshRes = await api.get(endpoint);
      queryClient.setQueryData(queryKey, freshRes);
    } catch (err) {
      console.error('Force sync failed:', err);
    } finally {
      setIsForceSyncing(false);
    }
  };

  // ── Heatmap data ──
  const heatmapData = useMemo(() => {
    let points = [];
    let totalContributions = 0;
    let isReal = false;

    if (stats?.leetcode?.calendar && !stats.leetcode.fetchError) {
      isReal = true;
      for (const [ts, count] of Object.entries(stats.leetcode.calendar)) {
        const d = new Date(parseInt(ts) * 1000);
        points.push({ date: d.toISOString().split('T')[0], count });
        totalContributions += count;
      }
    }

    points.sort((a, b) => new Date(a.date) - new Date(b.date));

    let maxStreak = 0, currentStreak = 0;
    if (points.length > 0) {
      let temp = 1, prev = new Date(points[0].date);
      maxStreak = 1;
      for (let i = 1; i < points.length; i++) {
        const diff = Math.round((new Date(points[i].date) - prev) / 86400000);
        if (diff === 1) { temp++; } else if (diff > 1) { temp = 1; }
        maxStreak = Math.max(maxStreak, temp);
        prev = new Date(points[i].date);
      }
      const todayStr = new Date().toISOString().split('T')[0];
      const yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1);
      const yStr = yesterday.toISOString().split('T')[0];
      const start = points.some(p => p.date === todayStr) ? new Date() : (points.some(p => p.date === yStr) ? yesterday : null);
      if (start) {
        let d = new Date(start), cur = 0;
        while (true) {
          if (points.some(p => p.date === d.toISOString().split('T')[0])) { cur++; d.setDate(d.getDate() - 1); } else break;
        }
        currentStreak = cur;
      }
    }
    return { points, totalContributions, maxStreak, currentStreak, activeDays: points.length, isReal };
  }, [stats?.leetcode]);

  // ── Aggregate badges ──
  const allBadges = useMemo(() => {
    return ['github', 'leetcode', 'hackerrank', 'codechef', 'codeforces', 'duolingo'].flatMap(key =>
      (stats?.[key]?.badges || []).map(b => ({ ...b, platform: key }))
    );
  }, [stats]);

  // ── Loading & Error states ──
  if (isLoading) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-10 space-y-6 animate-pulse">
        <div className="h-48 rounded-3xl bg-white dark:bg-slate-800/60" />
        <div className="h-12 rounded-2xl bg-white dark:bg-slate-800/60 w-2/3" />
        <div className="h-64 rounded-3xl bg-white dark:bg-slate-800/60" />
      </div>
    );
  }

  const hasAnyLinkedPlatform = Boolean(
    usernames?.github?.username ||
    usernames?.leetcode?.username ||
    usernames?.hackerrank?.username ||
    usernames?.gfg?.username ||
    usernames?.codechef?.username ||
    usernames?.codeforces?.username ||
    usernames?.duolingo?.username ||
    customPlatforms?.count > 0
  );
  const notFound = error?.response?.status === 404 || !hasAnyLinkedPlatform;

  if (notFound) {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center text-center px-4">
        {isPublicView && (
          <button onClick={() => navigate(-1)} className="mb-8 flex items-center text-gray-500 dark:text-slate-400 hover:text-gray-900 dark:text-white transition-colors">
            <ArrowLeft className="w-4 h-4 mr-2" /> Back
          </button>
        )}
        <div className="w-24 h-24 rounded-3xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center mb-6">
          <Activity className="w-12 h-12 text-indigo-400" />
        </div>
        <h2 className="text-3xl font-black text-gray-900 dark:text-white mb-3">
          {isPublicView ? 'No DevPulse Found' : 'Welcome to DevPulse'}
        </h2>
        <p className="text-gray-500 dark:text-slate-400 max-w-md mb-8 text-base leading-relaxed">
          {isPublicView
            ? 'This user hasn\'t connected any coding platforms yet.'
            : 'Connect your coding profiles to track your progress, earn badges, and climb the leaderboard.'}
        </p>
        {!isPublicView && (
          <Link to="/settings" className="flex items-center gap-2 px-6 py-3 bg-gray-900 dark:bg-white text-white dark:text-slate-900 font-bold rounded-2xl hover:bg-slate-100 transition-all shadow-lg hover:-translate-y-0.5">
            <Settings className="w-5 h-5" /> Connect Accounts
          </Link>
        )}
      </div>
    );
  }

  // ── Tab content renderer ──
  const renderTab = () => {
    switch (activeTab) {
      // ────────────────────────────────────── OVERVIEW
      case 'overview': {
        const totalSolved = (stats?.leetcode?.totalSolved || 0) + (stats?.gfg?.problemsSolved || 0);
        const radarData = [
          { subject: 'Algorithms', A: Math.min((stats?.leetcode?.totalSolved || 0) / 3, 100) },
          { subject: 'Open Source', A: Math.min(((stats?.github?.publicRepos || 0) * 3) + ((stats?.github?.followers || 0) * 2), 100) },
          { subject: 'Competitive', A: Math.min((stats?.codeforces?.rating || stats?.codechef?.rating || 0) / 20, 100) },
          { subject: 'Consistency', A: Math.min(heatmapData.activeDays * 0.5, 100) },
          { subject: 'GFG', A: Math.min((stats?.gfg?.codingScore || 0) / 5, 100) },
        ];

        return (
          <div className="space-y-6">
            {/* Platform Summary Cards */}
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4 items-stretch">
              <PlatformSummaryCard 
                platformKey="github" label="GitHub" icon={GitCommit} color="#475569"
                value={stats?.github?.publicRepos ?? '—'} subtitle="Public Repos"
                isLinked={!!usernames?.github?.username} hasError={stats?.github?.fetchError}
                onClick={() => setActiveTab('github')}
              />
              <PlatformSummaryCard 
                platformKey="leetcode" label="LeetCode" icon={Code} color="#f59e0b" 
                value={stats?.leetcode?.totalSolved ?? '—'} subtitle="Problems Solved"
                isLinked={!!usernames?.leetcode?.username} hasError={stats?.leetcode?.fetchError}
                onClick={() => setActiveTab('leetcode')}
              />
              <PlatformSummaryCard 
                platformKey="hackerrank" label="HackerRank" icon={Trophy} color="#22c55e" 
                value={stats?.hackerrank?.badgesCount ?? '—'} subtitle="Badges Earned"
                isLinked={!!usernames?.hackerrank?.username} hasError={stats?.hackerrank?.fetchError}
                onClick={() => setActiveTab('hackerrank')}
              />
              <PlatformSummaryCard 
                platformKey="gfg" label="GeeksforGeeks" icon={TrendingUp} color="#10b981" 
                value={stats?.gfg?.codingScore ?? '—'} subtitle="Coding Score"
                isLinked={!!usernames?.gfg?.username} hasError={stats?.gfg?.fetchError}
                onClick={() => setActiveTab('gfg')}
              />
              <PlatformSummaryCard 
                platformKey="codechef" label="CodeChef" icon={Target} color="#8b5cf6" 
                value={stats?.codechef?.rating ?? '—'} subtitle="Rating"
                isLinked={!!usernames?.codechef?.username} hasError={stats?.codechef?.fetchError}
                onClick={() => setActiveTab('codechef')}
              />
              <PlatformSummaryCard 
                platformKey="codeforces" label="Codeforces" icon={Zap} color="#ef4444" 
                value={stats?.codeforces?.rating || (usernames?.codeforces?.username && !stats?.codeforces?.fetchError ? 'Unrated' : '—')} subtitle="Rating"
                isLinked={!!usernames?.codeforces?.username} hasError={stats?.codeforces?.fetchError}
                onClick={() => setActiveTab('codeforces')}
              />
              <PlatformSummaryCard 
                platformKey="duolingo" label="Duolingo" icon={Globe} color="#58CC02" 
                value={stats?.duolingo?.totalXp ?? '—'} subtitle="Total XP"
                isLinked={!!usernames?.duolingo?.username} hasError={stats?.duolingo?.fetchError}
                onClick={() => setActiveTab('duolingo')}
              />
            </div>

            {/* Optional Custom Platforms ("Others") Summary */}
            {customPlatforms?.count > 0 && (
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-5 border border-gray-200 dark:border-slate-700/50 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Globe className="w-4 h-4 text-indigo-500" />
                    <h3 className="font-bold text-gray-900 dark:text-white text-sm">
                      Custom Platforms ({customPlatforms.count})
                    </h3>
                    {customPlatforms.selfReportedLogsCount > 0 && (
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400">
                        {customPlatforms.selfReportedLogsCount} self-reported {customPlatforms.selfReportedLogsCount === 1 ? 'log' : 'logs'}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('others')}
                    className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    View all
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {(customPlatforms.items || []).slice(0, 3).map(integ => (
                    <CustomPlatformCard
                      key={integ._id}
                      integration={integ}
                      onLogActivity={!isPublicView ? (item) => setLoggingCustomIntegration(item) : null}
                      onDelete={!isPublicView ? handleDeleteCustomPlatform : null}
                      isDeleting={deletingCustomId === integ._id}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Heatmap */}
            {(() => {
              const ghHeatmap = !heatmapData.isReal && stats?.github?.heatmap && !stats.github.fetchError
                ? {
                    points: stats.github.heatmap.points || [],
                    maxStreak: stats.github.heatmap.maxStreak || 0,
                    currentStreak: stats.github.heatmap.currentStreak || 0,
                    totalContributions: stats.github.totalContributions || 0,
                    sourceLabel: '(GitHub — Real)',
                  }
                : null;
              const overviewCalendar = heatmapData.isReal
                ? { ...heatmapData, sourceLabel: '(LeetCode — Real)' }
                : (ghHeatmap || { ...heatmapData, sourceLabel: '(No data yet)' });
              return (
                <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-6 border border-gray-200 dark:border-slate-700/50">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                    <h3 className="font-black text-gray-900 dark:text-white flex items-center gap-2">
                      <PlatformIcon platform={ghHeatmap ? 'github' : 'leetcode'} className="w-5 h-5 text-emerald-400" />
                      Activity Calendar
                      <span className="text-xs font-normal text-gray-500 dark:text-slate-500 ml-1">{overviewCalendar.sourceLabel}</span>
                    </h3>
                    <div className="flex gap-3 text-xs font-semibold text-gray-500 dark:text-slate-400">
                      <span>Max Streak: <strong className="text-emerald-400">{overviewCalendar.maxStreak}d</strong></span>
                      <span>Current: <strong className="text-amber-400">{overviewCalendar.currentStreak}d</strong></span>
                      <span>Activity: <strong className="text-gray-900 dark:text-white">{(overviewCalendar.totalContributions || 0).toLocaleString()}</strong></span>
                    </div>
                  </div>
                  <div className="w-full overflow-x-auto touch-pan-x custom-scrollbar" onWheel={(e) => { if (e.deltaY !== 0) { e.currentTarget.scrollLeft += e.deltaY; } }}>
                    <div className="min-w-[700px]">
                      <CalendarHeatmap
                        startDate={new Date(new Date().setFullYear(new Date().getFullYear() - 1))}
                        endDate={new Date()}
                        values={overviewCalendar.points}
                        classForValue={v => !v ? 'color-empty' : `color-scale-${Math.min(v.count, 4)}`}
                        titleForValue={v => v ? `${v.count} on ${v.date}` : 'No activity'}
                        showWeekdayLabels
                        gutterSize={2}
                      />
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Skill Radar */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-6 border border-gray-200 dark:border-slate-700/50">
                <h3 className="font-black text-gray-900 dark:text-white mb-4">Skill Radar</h3>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <RadarChart data={radarData}>
                      <PolarGrid stroke="#334155" />
                      <PolarAngleAxis dataKey="subject" tick={{ fill: '#94a3b8', fontSize: 11, fontWeight: 600 }} />
                      <PolarRadiusAxis domain={[0, 100]} tick={false} axisLine={false} />
                      <Radar dataKey="A" stroke="#6366f1" fill="#6366f1" fillOpacity={0.25} strokeWidth={2} />
                    </RadarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Quick Links */}
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-6 border border-gray-200 dark:border-slate-700/50">
                <h3 className="font-black text-gray-900 dark:text-white mb-4">Connected Platforms</h3>
                <div className="space-y-2">
                  {PLATFORMS.filter(p => p.key !== 'overview').map(({ key, label, icon: Icon, color }) => {
                    const uname = usernames?.[key]?.username;
                    const url = platformUrl(stats, usernames, key);
                    const hasError = stats?.[key]?.fetchError;
                    const hasStat = stats?.[key] && !hasError;
                    return (
                      <div key={key} className="flex items-center justify-between px-4 py-2.5 rounded-xl bg-gray-100 dark:bg-white/5 border border-gray-200 dark:border-white/10">
                        <div className="flex items-center gap-2">
                          <Icon className="w-4 h-4" style={{ color }} />
                          <span className="text-sm font-semibold text-gray-700 dark:text-slate-300">{label}</span>
                          {uname && <span className="text-xs text-gray-500 dark:text-slate-500">@{uname}</span>}
                        </div>
                        <div className="flex items-center gap-2">
                          {hasStat && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
                          {hasError && <AlertCircle className="w-4 h-4 text-red-400" />}
                          {!uname && <span className="text-xs text-gray-500 dark:text-slate-600 italic">not linked</span>}
                          {getSafeExternalUrl(url) && <a href={getSafeExternalUrl(url)} target="_blank" rel="noopener noreferrer"><ExternalLink className="w-3.5 h-3.5 text-gray-500 dark:text-slate-500 hover:text-gray-900 dark:text-white" /></a>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* All Badges */}
            {allBadges.length > 0 && (
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-6 border border-gray-200 dark:border-slate-700/50">
                <h3 className="font-black text-gray-900 dark:text-white mb-2 flex items-center gap-2">
                  <span className="text-2xl">🏅</span> Badges &amp; Achievements
                  <span className="ml-auto text-sm font-semibold text-gray-500 dark:text-slate-400">{allBadges.length} total</span>
                </h3>
                <p className="text-gray-500 dark:text-slate-500 text-sm mb-5">Real badges earned from your connected platforms</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 lg:grid-cols-10 gap-3">
                  {allBadges.map((b, i) => <BadgeCard key={b.id || i} badge={b} />)}
                </div>
              </div>
            )}
          </div>
        );
      }

      // ────────────────────────────────────── GITHUB
      case 'github': {
        const g = stats?.github;
        const uname = usernames?.github?.username;
        const url = platformUrl(stats, usernames, 'github');
        if (!uname || !g || g.fetchError) return <ConnectionStatus platformKey="GitHub" stats={g} username={uname} url={url} isPublicView={isPublicView} onRetry={handleForceSync} />;

        return (
          <div className="space-y-6">
            <PlatformHeader label="GitHub" username={uname} icon={(props) => <PlatformIcon platform="github" {...props} />} color="#e2e8f0" url={url} />

            {/* Top Metrics Cards */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-5 border border-gray-200 dark:border-slate-700/50 flex flex-col justify-center">
                <h3 className="text-3xl font-black text-gray-900 dark:text-white mb-1">{g.totalContributions?.toLocaleString() || '—'}</h3>
                <p className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wider">Total Contributions</p>
              </div>
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-5 border border-gray-200 dark:border-slate-700/50 flex flex-col justify-center">
                <h3 className="text-3xl font-black text-gray-900 dark:text-white mb-1">{g.heatmap?.points?.length || '—'}</h3>
                <p className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wider">Total Active Days</p>
              </div>
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-5 border border-gray-200 dark:border-slate-700/50 flex flex-col justify-center">
                <h3 className="text-3xl font-black text-gray-900 dark:text-white mb-1">{g.followers?.toLocaleString() || '—'}</h3>
                <p className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wider">Followers</p>
              </div>
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-5 border border-gray-200 dark:border-slate-700/50 flex flex-col justify-center">
                <h3 className="text-3xl font-black text-gray-900 dark:text-white mb-1">{g.publicRepos?.toLocaleString() || '—'}</h3>
                <p className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wider">Public Repositories</p>
              </div>
            </div>

            {/* Contribution Heatmap */}
            {g.heatmap && (
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-6 border border-gray-200 dark:border-slate-700/50">
                <div className="flex items-center justify-between mb-6">
                  <div className="flex gap-6 text-xs font-semibold text-gray-500 dark:text-slate-400">
                    <span className="flex flex-col"><span className="text-gray-900 dark:text-white text-lg font-black">{g.totalContributions?.toLocaleString()}</span> Contributions</span>
                    <span className="flex flex-col"><span className="text-emerald-400 text-lg font-black">{g.heatmap.maxStreak}</span> Max Streak</span>
                    <span className="flex flex-col"><span className="text-amber-400 text-lg font-black">{g.heatmap.currentStreak}</span> Current Streak</span>
                  </div>
                </div>
                <div className="w-full overflow-x-auto touch-pan-x custom-scrollbar" onWheel={(e) => { if (e.deltaY !== 0) { e.currentTarget.scrollLeft += e.deltaY; } }}>
                  <div className="min-w-[700px]">
                    <CalendarHeatmap
                      startDate={new Date(new Date().setFullYear(new Date().getFullYear() - 1))}
                      endDate={new Date()}
                      values={g.heatmap.points}
                      classForValue={v => !v ? 'color-empty' : `color-github-${Math.min(v.count, 4)}`}
                      titleForValue={v => v ? `${v.count} contributions on ${v.date}` : 'No activity'}
                      showWeekdayLabels
                      gutterSize={2}
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Languages Breakdown */}
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-6 border border-gray-200 dark:border-slate-700/50 flex flex-col">
                <h3 className="font-bold text-gray-900 dark:text-white mb-6">Languages</h3>
                {(() => {
                  const displayLanguages = resolveDistinctLanguages(g.languages);
                  return displayLanguages.length > 0 ? (
                    <>
                      <div className="w-full h-4 rounded-full overflow-hidden flex mb-6 gap-0.5 bg-gray-100 dark:bg-slate-900/40">
                        {displayLanguages.map(lang => (
                          <div key={lang.name} style={{ width: `${lang.percentage}%`, backgroundColor: lang.color }} className="h-full" title={`${lang.name}: ${lang.percentage}%`} />
                        ))}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-y-3 gap-x-4">
                        {displayLanguages.map(lang => (
                          <div key={lang.name} className="flex items-center gap-2">
                            <div className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: lang.color }} />
                            <span className="text-sm font-semibold text-gray-700 dark:text-slate-300 flex-1 truncate">{lang.name}</span>
                            <span className="text-xs font-bold text-gray-500 dark:text-slate-500">{lang.percentage}%</span>
                          </div>
                        ))}
                      </div>
                    </>
                  ) : (
                    <div className="flex-1 flex items-center justify-center text-sm text-gray-500 dark:text-slate-500">No language data found.</div>
                  );
                })()}
              </div>

              {/* Stats */}
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-6 border border-gray-200 dark:border-slate-700/50 flex flex-col">
                <div className="flex items-center justify-between mb-6">
                  <h3 className="font-bold text-gray-900 dark:text-white">Stats</h3>
                  {g.createdAt && (
                    <span className="text-xs font-medium text-gray-500 dark:text-slate-400">
                      Joined {new Date(g.createdAt).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}
                    </span>
                  )}
                </div>
                <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <StatPill icon={Star} label="Stars" value={g.stars ?? 0} color="#fbbf24" />
                  <StatPill icon={(props) => <PlatformIcon platform="github" {...props} />} label="Contributions" value={g.totalContributions ?? 0} color="#f97316" />
                  <StatPill icon={GitFork} label="PRs" value={g.pullRequests ?? 0} color="#22c55e" />
                  <StatPill icon={AlertCircle} label="Issues" value={g.issues ?? 0} color="#ef4444" />
                  <StatPill icon={Code} label="Gists" value={g.gists ?? 0} color="#8b5cf6" />
                  <StatPill icon={Users} label="Following" value={g.following ?? 0} color="#06b6d4" />
                  <StatPill icon={Heart} label="Sponsorships" value={g.sponsorships ?? 0} color="#ec4899" />
                </div>
              </div>
            </div>

            {/* GitHub Organizations & Pinned Repos */}
            {(g.pinnedRepos?.length > 0 || g.organizations?.length > 0) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-6 mb-6">
                {/* Pinned Repos */}
                {g.pinnedRepos?.length > 0 && (
                  <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-6 border border-gray-200 dark:border-slate-700/50">
                    <h3 className="font-bold text-gray-900 dark:text-white mb-4 self-start">📌 Pinned Repositories</h3>
                    <div className="flex flex-col gap-4">
                      {g.pinnedRepos.map(repo => (
                        <a key={repo.name} href={getSafeExternalUrl(repo.url) || '#'} target={getSafeExternalUrl(repo.url) ? '_blank' : '_self'} rel="noopener noreferrer" className="block p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-700/50 hover:border-primary dark:hover:border-primary transition-colors">
                          <div className="flex items-center justify-between mb-2">
                            <h4 className="font-bold text-primary truncate mr-2">{repo.name}</h4>
                            <span className="flex items-center text-xs text-slate-500 font-semibold"><Star className="w-3 h-3 mr-1" />{repo.stargazerCount}</span>
                          </div>
                          <p className="text-sm text-slate-600 dark:text-slate-400 mb-3 line-clamp-2">{repo.description || 'No description'}</p>
                          {repo.primaryLanguage && (
                            <div className="flex items-center text-xs font-semibold text-slate-500">
                              <div className="w-2.5 h-2.5 rounded-full mr-2" style={{ backgroundColor: repo.primaryLanguage.color }} />
                              {repo.primaryLanguage.name}
                            </div>
                          )}
                        </a>
                      ))}
                    </div>
                  </div>
                )}
                
                {/* Organizations */}
                {g.organizations?.length > 0 && (
                  <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-6 border border-gray-200 dark:border-slate-700/50 h-fit">
                    <h3 className="font-bold text-gray-900 dark:text-white mb-4 self-start">🏢 Organizations</h3>
                    <div className="flex flex-wrap gap-4">
                      {g.organizations.map(org => (
                        <a key={org.login} href={`https://github.com/${org.login}`} target="_blank" rel="noopener noreferrer" className="block group">
                          <img src={org.avatarUrl} alt={org.login} className="w-14 h-14 rounded-xl border border-slate-200 dark:border-slate-700 group-hover:border-primary transition-colors shadow-sm" title={org.login} />
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}



            {/* Real GitHub Achievement Badges */}
            {g.badges?.length > 0 && (
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-6 border border-gray-200 dark:border-slate-700/50">
                <h3 className="font-bold text-gray-900 dark:text-white mb-4">🏆 GitHub Achievements</h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-8 gap-3">
                  {g.badges.map((b, i) => <BadgeCard key={b.id || i} badge={b} />)}
                </div>
              </div>
            )}
          </div>
        );
      }

      // ────────────────────────────────────── LEETCODE
      case 'leetcode': {
        const lc = stats?.leetcode;
        const uname = usernames?.leetcode?.username;
        const url = platformUrl(stats, usernames, 'leetcode');
        if (!uname || !lc || lc.fetchError) return <ConnectionStatus platformKey="LeetCode" stats={lc} username={uname} url={url} isPublicView={isPublicView} onRetry={handleForceSync} />;

        const totalDsa = (lc.easySolved || 0) + (lc.mediumSolved || 0) + (lc.hardSolved || 0);
        const dsaData = [
          { name: 'Easy', value: lc.easySolved || 0, color: '#10b981' },
          { name: 'Medium', value: lc.mediumSolved || 0, color: '#f59e0b' },
          { name: 'Hard', value: lc.hardSolved || 0, color: '#ef4444' },
        ];

        return (
          <div className="space-y-6">
            <PlatformHeader label="LeetCode" username={uname} icon={(props) => <PlatformIcon platform="leetcode" {...props} />} color="#f59e0b" url={url} />

            {/* Top Metrics Cards */}
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3 sm:gap-4">
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-5 border border-gray-200 dark:border-slate-700/50 flex flex-col justify-center">
                <h3 className="text-3xl font-black text-gray-900 dark:text-white mb-1">{totalDsa}</h3>
                <p className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wider">Questions Solved</p>
              </div>
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-5 border border-gray-200 dark:border-slate-700/50 flex flex-col justify-center">
                <h3 className="text-3xl font-black text-gray-900 dark:text-white mb-1">{heatmapData.points.filter(p => p.count > 0).length}</h3>
                <p className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wider">Active Days</p>
              </div>
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-5 border border-gray-200 dark:border-slate-700/50 flex flex-col justify-center">
                <h3 className="text-3xl font-black text-gray-900 dark:text-white mb-1">{lc.ranking ? `#${lc.ranking.toLocaleString()}` : '—'}</h3>
                <p className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wider">Global Rank</p>
              </div>
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-5 border border-gray-200 dark:border-slate-700/50 flex flex-col justify-center">
                <h3 className="text-3xl font-black text-gray-900 dark:text-white mb-1">{lc.contestRating ? Math.round(lc.contestRating) : (lc.attendedContestsCount === 0 ? 'Unrated' : '—')}</h3>
                <p className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wider">
                  Contest Rating{lc.contestTopPercentage != null ? ` · Top ${lc.contestTopPercentage}%` : ''}
                </p>
              </div>
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-5 border border-gray-200 dark:border-slate-700/50 flex flex-col justify-center">
                <h3 className="text-3xl font-black text-gray-900 dark:text-white mb-1">{(lc.reputation ?? 0).toLocaleString()}</h3>
                <p className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wider">Reputation</p>
              </div>
            </div>

            {/* LeetCode Activity Heatmap */}
            {heatmapData.isReal && (
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-6 border border-gray-200 dark:border-slate-700/50">
                <div className="flex items-center justify-between mb-6">
                  <div className="flex gap-6 text-xs font-semibold text-gray-500 dark:text-slate-400">
                    <span className="flex flex-col"><span className="text-gray-900 dark:text-white text-lg font-black">{heatmapData.totalContributions.toLocaleString()}</span> Submissions</span>
                    <span className="flex flex-col"><span className="text-emerald-400 text-lg font-black">{heatmapData.maxStreak}</span> Max Streak</span>
                    <span className="flex flex-col"><span className="text-amber-400 text-lg font-black">{heatmapData.currentStreak}</span> Current Streak</span>
                  </div>
                </div>
                <div className="w-full overflow-x-auto touch-pan-x custom-scrollbar" onWheel={(e) => { if (e.deltaY !== 0) { e.currentTarget.scrollLeft += e.deltaY; } }}>
                  <div className="min-w-[700px]">
                    <CalendarHeatmap
                      startDate={new Date(new Date().setFullYear(new Date().getFullYear() - 1))}
                      endDate={new Date()}
                      values={heatmapData.points}
                      classForValue={v => !v ? 'color-empty' : `color-scale-${Math.min(v.count, 4)}`}
                      titleForValue={v => v ? `${v.count} submissions on ${v.date}` : 'No activity'}
                      showWeekdayLabels
                      gutterSize={2}
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Doughnut */}
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-6 border border-gray-200 dark:border-slate-700/50 flex flex-col">
                <h3 className="font-bold text-gray-900 dark:text-white mb-5">DSA Problems Solved</h3>
                <div className="flex flex-col sm:flex-row items-center sm:items-start gap-6 flex-1">
                  <div className="relative w-36 h-36 shrink-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={dsaData.filter(d => d.value > 0)} cx="50%" cy="50%" innerRadius={48} outerRadius={65} paddingAngle={3} dataKey="value" stroke="none">
                          {dsaData.map((e, i) => <Cell key={i} fill={e.color} />)}
                        </Pie>
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="absolute inset-0 flex items-center justify-center">
                      <div className="text-center">
                        <div className="text-2xl font-black text-gray-900 dark:text-white">{totalDsa}</div>
                      </div>
                    </div>
                  </div>
                  <div className="flex-1 space-y-3">
                    {dsaData.map(d => (
                      <div key={d.name} className="flex items-center justify-between bg-gray-50 dark:bg-slate-900/50 rounded-lg px-4 py-2 border border-gray-200 dark:border-slate-700/30">
                        <span className="text-sm font-semibold" style={{ color: d.color }}>{d.name}</span>
                        <span className="font-black text-gray-900 dark:text-white">{d.value}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* LeetCode Topics Bar Chart */}
              {lc.topics?.length > 0 && (
                <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-6 border border-gray-200 dark:border-slate-700/50 flex flex-col">
                  <div className="flex items-center justify-between mb-5">
                    <h3 className="font-bold text-gray-900 dark:text-white">DSA Topic Analysis</h3>
                    {lc.topics.length > 15 && (
                      <button 
                        onClick={() => setShowAllLcTopics(!showAllLcTopics)}
                        className="text-xs font-semibold text-blue-400 hover:text-blue-300 transition-colors"
                      >
                        {showAllLcTopics ? 'Show Less' : `Show All (${lc.topics.length})`}
                      </button>
                    )}
                  </div>
                  <div className="flex-1" style={{ minHeight: showAllLcTopics ? `${lc.topics.length * 28}px` : '350px', transition: 'min-height 0.3s ease' }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={showAllLcTopics ? lc.topics : lc.topics.slice(0, 15)} layout="vertical" margin={{ top: 0, right: 10, left: 20, bottom: 0 }} barSize={14}>
                        <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#334155" opacity={0.3} />
                        <XAxis type="number" hide />
                        <YAxis dataKey="name" type="category" axisLine={false} tickLine={false} tick={{ fill: '#94a3b8', fontSize: 11, fontWeight: 500 }} width={110} />
                        <RechartsTooltip cursor={{ fill: '#334155', opacity: 0.2 }} contentStyle={{ backgroundColor: '#1e293b', border: 'none', borderRadius: '8px', color: '#fff', fontSize: '12px' }} />
                        <Bar dataKey="solved" fill="#3b82f6" radius={[0, 4, 4, 0]}>
                          { (showAllLcTopics ? lc.topics : lc.topics.slice(0, 15)).map((entry, index) => (
                            <Cell key={`cell-${index}`} fill={index < 3 ? '#2563eb' : '#3b82f6'} fillOpacity={1 - Math.min(index * 0.02, 0.4)} />
                          ))}
                          <LabelList dataKey="solved" position="insideLeft" fill="#ffffff" fontSize={10} fontWeight="bold" offset={10} />
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}
            </div>

            {/* LeetCode Contest & Ratings */}
            <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-6 border border-gray-200 dark:border-slate-700/50 flex flex-col">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                <h3 className="font-bold text-gray-900 dark:text-white flex items-center gap-2">
                  <Trophy className="w-5 h-5 text-amber-500" /> Contest &amp; Ratings
                </h3>
                <div className="flex flex-wrap gap-3 text-xs font-semibold">
                  <span className="px-3 py-1 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                    Rating: {lc.contestRating ? Math.round(lc.contestRating) : 'Unrated'}
                  </span>
                  <span className="px-3 py-1 rounded-xl bg-gray-100 dark:bg-slate-900/50 text-gray-700 dark:text-slate-300 border border-gray-200 dark:border-slate-700/40">
                    Attended: {lc.attendedContestsCount ?? lc.ratingHistory?.length ?? 0}
                  </span>
                  {lc.contestGlobalRanking && (
                    <span className="px-3 py-1 rounded-xl bg-gray-100 dark:bg-slate-900/50 text-gray-700 dark:text-slate-300 border border-gray-200 dark:border-slate-700/40">
                      Contest Rank: #{lc.contestGlobalRanking.toLocaleString()}
                      {lc.contestTotalParticipants ? ` / ${lc.contestTotalParticipants.toLocaleString()}` : ''}
                    </span>
                  )}
                  {lc.contestTopPercentage != null && (
                    <span className="px-3 py-1 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                      Top {lc.contestTopPercentage}%
                    </span>
                  )}
                </div>
              </div>
              {lc.ratingHistory && lc.ratingHistory.length > 0 ? (
                <div className="space-y-5">
                  <div className="w-full" style={{ height: 280 }} data-testid="leetcode-rating-chart">
                    <ResponsiveContainer width="100%" height={280}>
                      <LineChart
                        data={lc.ratingHistory.map(item => ({
                          ...item,
                          roundedRating: Math.round(item.rating),
                          contestTitle: item.contest?.title || 'Contest',
                        }))}
                        margin={{ top: 10, right: 24, left: 10, bottom: 5 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.25} />
                        <XAxis dataKey="contestTitle" hide />
                        <YAxis domain={['auto', 'auto']} tick={{ fill: '#94a3b8', fontSize: 11 }} />
                        <RechartsTooltip
                          contentStyle={{ backgroundColor: '#1e293b', border: '1px solid #334155', borderRadius: '10px', color: '#fff', fontSize: '12px' }}
                          formatter={(val) => [`${val}`, 'Rating']}
                          labelFormatter={(label, payload) => {
                            const row = payload?.[0]?.payload;
                            const rankText = row?.ranking ? ` • Rank #${row.ranking.toLocaleString()}` : '';
                            return `${row?.contestTitle || label}${rankText}`;
                          }}
                        />
                        <Line
                          type="monotone"
                          dataKey="roundedRating"
                          stroke="#f59e0b"
                          strokeWidth={3}
                          dot={{ r: 3.5, fill: '#f59e0b', strokeWidth: 0 }}
                          activeDot={{ r: 6, fill: '#f59e0b' }}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-2 border-t border-gray-200 dark:border-slate-700/40">
                    {lc.ratingHistory.slice(-3).reverse().map((item, idx) => (
                      <div key={idx} className="px-3.5 py-2.5 rounded-xl bg-gray-50 dark:bg-slate-900/50 border border-gray-200 dark:border-slate-700/30 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-gray-900 dark:text-white truncate">{item.contest?.title || 'Contest'}</p>
                          <p className="text-[11px] text-gray-500 dark:text-slate-400">
                            {item.ranking ? `Rank #${item.ranking.toLocaleString()}` : 'Rated'}
                            {item.contest?.startTime ? ` • ${new Date(item.contest.startTime * 1000).toLocaleDateString()}` : ''}
                          </p>
                        </div>
                        <span className="text-sm font-black text-amber-500 shrink-0">{Math.round(item.rating)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="text-sm text-gray-500 dark:text-slate-400 py-4">
                  No rated LeetCode contests participated in yet. Attend a Weekly or Biweekly Contest to unlock your rating curve.
                </p>
              )}
            </div>

            {/* LeetCode real badges */}
            {lc.badges?.length > 0 && (
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-6 border border-gray-200 dark:border-slate-700/50">
                <h3 className="font-bold text-gray-900 dark:text-white mb-4">🏅 LeetCode Medals &amp; Badges</h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-8 gap-3">
                  {lc.badges.map((b, i) => <BadgeCard key={b.id || i} badge={b} />)}
                </div>
              </div>
            )}
          </div>
        );
      }

      // ────────────────────────────────────── HACKERRANK
      case 'hackerrank': {
        const hr = stats?.hackerrank;
        const uname = usernames?.hackerrank?.username;
        const url = platformUrl(stats, usernames, 'hackerrank');
        if (!uname || !hr || hr.fetchError) return <ConnectionStatus platformKey="HackerRank" stats={hr} username={uname} url={url} isPublicView={isPublicView} onRetry={handleForceSync} />;

        // Separate domain badges from level badge
        const domainBadges = (hr.badges || []).filter(b => b.id !== 'hr-lvl');
        const levelBadge = (hr.badges || []).find(b => b.id === 'hr-lvl');

        return (
          <div className="space-y-6">
            <PlatformHeader label="HackerRank" username={uname} icon={(props) => <PlatformIcon platform="hackerrank" {...props} />} color="#22c55e" url={url} />

            {/* Top Metrics Cards */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-5 border border-gray-200 dark:border-slate-700/50 flex flex-col justify-center">
                <h3 className="text-3xl font-black text-gray-900 dark:text-white mb-1">{hr.level ?? '—'}</h3>
                <p className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wider">Hacker Level</p>
              </div>
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-5 border border-gray-200 dark:border-slate-700/50 flex flex-col justify-center">
                <h3 className="text-3xl font-black text-gray-900 dark:text-white mb-1">{hr.badgesCount ?? '—'}</h3>
                <p className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wider">Total Badges</p>
              </div>
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-5 border border-gray-200 dark:border-slate-700/50 flex flex-col justify-center">
                <h3 className="text-3xl font-black text-gray-900 dark:text-white mb-1">{hr.followers?.toLocaleString() ?? '—'}</h3>
                <p className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wider">Followers</p>
              </div>
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-5 border border-gray-200 dark:border-slate-700/50 flex flex-col justify-center">
                <h3 className="text-3xl font-black text-gray-900 dark:text-white mb-1">{levelBadge ? 'Yes' : 'No'}</h3>
                <p className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wider">Level Badge Earned</p>
              </div>
            </div>

            {/* Domain Badges — real from API */}
            {domainBadges.length > 0 ? (
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-6 border border-gray-200 dark:border-slate-700/50">
                <h3 className="font-bold text-gray-900 dark:text-white mb-1 flex items-center gap-2">
                  <span>⭐</span> Domain Badges
                  <span className="ml-auto text-sm font-semibold text-gray-500 dark:text-slate-400">{domainBadges.length}</span>
                </h3>
                <p className="text-gray-500 dark:text-slate-500 text-xs mb-5">Star ratings reflect mastery within each domain (1–5 stars)</p>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
                  {domainBadges.map((b, i) => <BadgeCard key={b.id || i} badge={b} />)}
                </div>
              </div>
            ) : (
              <div className="bg-white dark:bg-slate-800/40 rounded-2xl p-8 border border-gray-200 dark:border-slate-700/50 text-center text-gray-500 dark:text-slate-500 text-sm">
                No domain badges yet. Solve problems in specific domains to earn them!
              </div>
            )}

            {/* Certificates */}
            {hr.certificates?.length > 0 && (
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-6 border border-gray-200 dark:border-slate-700/50">
                <h3 className="font-bold text-gray-900 dark:text-white mb-4">📜 Verified Certificates</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {hr.certificates.map(cert => (
                    <a key={cert.id} href={getSafeExternalUrl(cert.url) || '#'} target={getSafeExternalUrl(cert.url) ? '_blank' : '_self'} rel="noopener noreferrer" className="flex flex-col p-4 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-100 dark:border-slate-700/50 hover:border-primary transition-colors">
                      <div className="flex items-center gap-3 mb-2">
                        <div className="w-10 h-10 rounded-full bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center shrink-0">
                          <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                        </div>
                        <div>
                          <h4 className="font-bold text-gray-900 dark:text-white text-sm line-clamp-1">{cert.name}</h4>
                          <p className="text-xs text-gray-500 dark:text-slate-400 uppercase tracking-wider">{cert.kind || 'Skill'}</p>
                        </div>
                      </div>
                      <div className="mt-auto pt-3 flex items-center justify-between border-t border-gray-200 dark:border-slate-700/50 text-xs text-gray-500 dark:text-slate-400 font-semibold">
                        <span>Issued: {new Date(cert.date).toLocaleDateString()}</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </div>
                    </a>
                  ))}
                </div>
              </div>
            )}
          </div>
        );
      }

      // ────────────────────────────────────── GFG
      case 'gfg': {
        const gfg = stats?.gfg;
        const uname = usernames?.gfg?.username;
        const url = platformUrl(stats, usernames, 'gfg');
        if (!uname || !gfg || gfg.fetchError) return <ConnectionStatus platformKey="GeeksforGeeks" stats={gfg} username={uname} url={url} isPublicView={isPublicView} onRetry={handleForceSync} />;

        const gfgData = [ { name: 'Total Solved', value: gfg.problemsSolved || 0, color: '#10b981' } ];

        return (
          <div className="space-y-6">
            <PlatformHeader label="GeeksforGeeks" username={uname} icon={(props) => <PlatformIcon platform="gfg" {...props} />} color="#10b981" url={url} />
            
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Problems Overview Doughnut */}
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-6 border border-gray-200 dark:border-slate-700/50 flex flex-col">
                <h3 className="font-bold text-gray-900 dark:text-white mb-5">Problems Overview</h3>
                <div className="flex items-center gap-6 flex-1">
                  <div className="relative w-40 h-40 shrink-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={gfgData.filter(d => d.value > 0)} cx="50%" cy="50%" innerRadius={55} outerRadius={75} paddingAngle={3} dataKey="value" stroke="none">
                          {gfgData.map((e, i) => <Cell key={i} fill={e.color} />)}
                        </Pie>
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="absolute inset-0 flex items-center justify-center">
                      <div className="text-center">
                        <div className="text-3xl font-black text-gray-900 dark:text-white">{gfg.problemsSolved ?? 0}</div>
                        <div className="text-[10px] text-gray-500 dark:text-slate-500 uppercase tracking-wider font-semibold leading-tight mt-1">Problems<br/>Solved</div>
                      </div>
                    </div>
                  </div>
                  <div className="flex-1 space-y-3">
                    <div className="flex items-center justify-between bg-gray-50 dark:bg-slate-900/50 rounded-lg px-4 py-2 border border-gray-200 dark:border-slate-700/30">
                       <span className="text-sm font-semibold text-emerald-400">Total Solved</span>
                       <span className="font-black text-gray-900 dark:text-white">{gfg.problemsSolved ?? 0}</span>
                    </div>
                    <div className="text-xs text-gray-500 dark:text-slate-500 italic mt-4 px-2">
                       Detailed difficulty breakdown is hidden by GFG's private API.
                    </div>
                  </div>
                </div>
              </div>

              {/* Top Metrics Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-6 border border-gray-200 dark:border-slate-700/50 flex flex-col justify-center">
                  <div className="w-10 h-10 rounded-xl bg-teal-500/10 flex items-center justify-center mb-3 border border-teal-500/20">
                    <PlatformIcon platform="gfg" className="w-5 h-5 text-teal-400" />
                  </div>
                  <h3 className="text-3xl font-black text-gray-900 dark:text-white mb-1">{gfg.codingScore ?? '—'}</h3>
                  <p className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wider">
                    Coding Score{gfg.monthlyScore ? ` · Monthly: ${gfg.monthlyScore}` : ''}
                  </p>
                </div>
                <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-6 border border-gray-200 dark:border-slate-700/50 flex flex-col justify-center">
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/10 flex items-center justify-center mb-3 border border-emerald-500/20">
                    <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                  </div>
                  <h3 className="text-3xl font-black text-gray-900 dark:text-white mb-1">{gfg.problemsSolved ?? '—'}</h3>
                  <p className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wider">Problems Solved</p>
                </div>
                <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-6 border border-gray-200 dark:border-slate-700/50 flex flex-col justify-center">
                  <h3 className="text-3xl font-black text-amber-500 mb-1">{gfg.currentStreak ?? gfg.potdStreak ?? 0}d</h3>
                  <p className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wider">
                    POTD Streak{gfg.longestStreak ? ` · Best: ${gfg.longestStreak}d` : ''}
                  </p>
                </div>
                <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-6 border border-gray-200 dark:border-slate-700/50 flex flex-col justify-center">
                  <h3 className="text-3xl font-black text-gray-900 dark:text-white mb-1">{gfg.articlesPublished ?? 0}</h3>
                  <p className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wider">Articles Published</p>
                </div>
                <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-6 border border-gray-200 dark:border-slate-700/50 flex flex-col justify-center sm:col-span-2">
                  <div className="flex items-center justify-between gap-4">
                     <div className="min-w-0">
                       <h3 className="text-3xl font-black text-gray-900 dark:text-white mb-1">{gfg.instituteRank ? `#${gfg.instituteRank}` : '—'}</h3>
                       <p className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wider">Institute Rank</p>
                       {gfg.instituteName && (
                         <p className="text-xs text-gray-600 dark:text-slate-300 mt-1 truncate">{gfg.instituteName}</p>
                       )}
                     </div>
                    <Trophy className="w-10 h-10 text-emerald-500/40 shrink-0" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      }

      // ────────────────────────────────────── CODECHEF
      case 'codechef': {
        const cc = stats?.codechef;
        const uname = usernames?.codechef?.username;
        const url = platformUrl(stats, usernames, 'codechef');
        if (!uname || !cc || cc.fetchError) return <ConnectionStatus platformKey="CodeChef" stats={cc} username={uname} url={url} isPublicView={isPublicView} onRetry={handleForceSync} />;

        return (
          <div className="space-y-6">
            <PlatformHeader label="CodeChef" username={uname} icon={(props) => <PlatformIcon platform="codechef" {...props} />} color="#8b5cf6" url={url} />
            
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="bg-gradient-to-br from-violet-900/40 to-slate-900 rounded-3xl p-6 border border-violet-700/30 text-center flex flex-col items-center justify-center relative overflow-hidden">
                <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-violet-500/20 via-transparent to-transparent opacity-50"></div>
                <PlatformIcon platform="codechef" className="w-10 h-10 text-violet-400 mb-4 relative z-10" />
                <h3 className="text-5xl font-black text-white mb-2 relative z-10">{cc.rating ?? '—'}</h3>
                <p className="text-sm font-semibold text-violet-300 relative z-10">
                  Contest Rating{cc.highestRating ? ` · Max ${cc.highestRating}` : ''}
                </p>
              </div>

              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-6 border border-gray-200 dark:border-slate-700/50 flex flex-col items-center justify-center text-center">
                <div className="text-amber-400 text-4xl mb-3 tracking-widest drop-shadow-[0_0_8px_rgba(251,191,36,0.5)]">
                  {cc.stars ? '★'.repeat(cc.stars) : '—'}
                </div>
                <h3 className="text-2xl font-black text-gray-900 dark:text-white mb-1">{cc.stars ? `${cc.stars} Star` : 'Unrated'}</h3>
                <p className="text-sm font-semibold text-gray-500 dark:text-slate-400">CodeChef Stars</p>
              </div>

              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-6 border border-gray-200 dark:border-slate-700/50 flex flex-col items-center justify-center text-center">
                <div className="w-16 h-16 rounded-full bg-fuchsia-500/10 border border-fuchsia-500/20 flex items-center justify-center mb-3">
                  <span className="text-3xl font-black text-fuchsia-400">{cc.division ?? '-'}</span>
                </div>
                <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-1">Division {cc.division ?? '—'}</h3>
                <p className="text-sm font-semibold text-gray-500 dark:text-slate-400">Current Division</p>
              </div>
            </div>
            
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mt-6">
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-6 border border-gray-200 dark:border-slate-700/50 flex items-center justify-between">
                <div>
                  <h3 className="text-3xl font-black text-gray-900 dark:text-white mb-1">{cc.problemsSolved ?? 0}</h3>
                  <p className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wider">Problems Solved</p>
                </div>
                <CheckCircle2 className="w-8 h-8 text-violet-500 opacity-80" />
              </div>
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-6 border border-gray-200 dark:border-slate-700/50 flex items-center justify-between">
                <div>
                  <h3 className="text-3xl font-black text-gray-900 dark:text-white mb-1">{cc.contestCount ?? cc.ratingHistory?.length ?? 0}</h3>
                  <p className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wider">Contests Attended</p>
                </div>
                <Trophy className="w-8 h-8 text-amber-500 opacity-80" />
              </div>
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-6 border border-gray-200 dark:border-slate-700/50 flex items-center justify-between">
                <div>
                  <h3 className="text-3xl font-black text-gray-900 dark:text-white mb-1">{cc.globalRank ? `#${cc.globalRank.toLocaleString()}` : '—'}</h3>
                  <p className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wider">Global Rank</p>
                </div>
                <Globe className="w-8 h-8 text-blue-500 opacity-80" />
              </div>
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-6 border border-gray-200 dark:border-slate-700/50 flex items-center justify-between">
                <div>
                  <h3 className="text-3xl font-black text-gray-900 dark:text-white mb-1">{cc.countryRank ? `#${cc.countryRank.toLocaleString()}` : '—'}</h3>
                  <p className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wider">Country Rank</p>
                </div>
                <Target className="w-8 h-8 text-emerald-500 opacity-80" />
              </div>
            </div>
            {cc.ratingHistory && cc.ratingHistory.length > 0 && (
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-6 border border-gray-200 dark:border-slate-700/50 flex flex-col">
                <h3 className="font-bold text-gray-900 dark:text-white mb-5">📈 CodeChef Contest Rating History</h3>
                <div className="w-full" style={{ height: 280 }}>
                  <ResponsiveContainer width="100%" height={280}>
                    <LineChart data={cc.ratingHistory} margin={{ top: 10, right: 24, left: 10, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.25} />
                      <XAxis dataKey="contestName" hide />
                      <YAxis domain={['auto', 'auto']} tick={{ fill: '#94a3b8', fontSize: 11 }} />
                      <RechartsTooltip
                        contentStyle={{ backgroundColor: '#1e293b', border: '1px solid #334155', borderRadius: '10px', color: '#fff', fontSize: '12px' }}
                        labelFormatter={(label, payload) => {
                          const row = payload?.[0]?.payload;
                          const rankTxt = row?.rank ? ` • Rank #${row.rank.toLocaleString()}` : '';
                          return `${row?.contestName || label}${rankTxt}`;
                        }}
                      />
                      <Line type="monotone" dataKey="rating" stroke="#8b5cf6" strokeWidth={3} dot={{ r: 3.5, fill: '#8b5cf6', strokeWidth: 0 }} activeDot={{ r: 6, fill: '#8b5cf6' }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}
            {cc.badges?.length > 0 && (
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-6 border border-gray-200 dark:border-slate-700/50">
                <h3 className="font-bold text-gray-900 dark:text-white mb-4">CodeChef Badges</h3>
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-3">
                  {cc.badges.map((b, i) => <BadgeCard key={b.id || i} badge={b} />)}
                </div>
              </div>
            )}
          </div>
        );
      }

      // ────────────────────────────────────── CODEFORCES
      case 'codeforces': {
        const cf = stats?.codeforces;
        const uname = usernames?.codeforces?.username;
        const url = platformUrl(stats, usernames, 'codeforces');
        if (!uname || !cf || cf.fetchError) return <ConnectionStatus platformKey="Codeforces" stats={cf} username={uname} url={url} isPublicView={isPublicView} onRetry={handleForceSync} />;

        return (
          <div className="space-y-6">
            <PlatformHeader label="Codeforces" username={uname} icon={(props) => <PlatformIcon platform="codeforces" {...props} />} color="#ef4444" url={url} />
            
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              <div className="bg-gradient-to-br from-red-900/40 to-slate-900 rounded-3xl p-6 border border-red-700/30 relative overflow-hidden flex flex-col justify-center items-center text-center">
                 <div className="absolute top-0 right-0 w-32 h-32 bg-red-500/20 rounded-full blur-3xl -mr-10 -mt-10 pointer-events-none"></div>
                 <PlatformIcon platform="codeforces" className="w-10 h-10 text-red-400 mb-3" />
                 <h3 className="text-5xl font-black text-gray-900 dark:text-white mb-2">{cf.rating || 'Unrated'}</h3>
                 <p className="text-sm font-semibold text-red-300">Current Rating</p>
              </div>

              <div className="grid grid-rows-2 gap-6">
                <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-5 border border-gray-200 dark:border-slate-700/50 flex items-center justify-between">
                  <div>
                    <p className="text-xs font-semibold text-gray-500 dark:text-slate-400 mb-1">Max Rating</p>
                    <p className="text-3xl font-black text-orange-400">{cf.maxRating || '—'}</p>
                  </div>
                  <TrendingUp className="w-8 h-8 text-orange-500/30" />
                </div>
                <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-5 border border-gray-200 dark:border-slate-700/50 flex items-center justify-between">
                  <div>
                    <p className="text-xs font-semibold text-gray-500 dark:text-slate-400 mb-1">Contests Participated</p>
                    <p className="text-3xl font-black text-amber-400">{cf.contestCount ?? '—'}</p>
                  </div>
                  <Trophy className="w-8 h-8 text-amber-500/30" />
                </div>
              </div>

              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-6 border border-gray-200 dark:border-slate-700/50 flex flex-col justify-center space-y-4">
                 <StatPill icon={Star} label="Current Rank" value={cf.rank || 'Newbie'} color="#ef4444" />
                 <StatPill icon={TrendingUp} label="Peak Rank" value={cf.maxRank || '—'} color="#f97316" />
                 <StatPill icon={CheckCircle2} label="Problems Solved" value={cf.problemsSolved || 0} color="#22c55e" />
                 <StatPill icon={Users} label="Friends" value={cf.friendOfCount || 0} color="#3b82f6" />
                 <StatPill icon={Activity} label="Contribution" value={cf.contribution || 0} color="#a855f7" />
              </div>
            </div>

            {/* Codeforces Rating History Chart */}
            {cf.ratingHistory && cf.ratingHistory.length > 0 && (
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-6 border border-gray-200 dark:border-slate-700/50 flex flex-col mt-6">
                <h3 className="font-bold text-gray-900 dark:text-white mb-5">📈 Contest Rating History</h3>
                <div className="w-full" style={{ height: 280 }}>
                  <ResponsiveContainer width="100%" height={280}>
                    <LineChart data={cf.ratingHistory} margin={{ top: 10, right: 24, left: 10, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.25} />
                      <XAxis dataKey="contestName" hide />
                      <YAxis domain={['auto', 'auto']} tick={{ fill: '#94a3b8', fontSize: 11 }} />
                      <RechartsTooltip 
                        contentStyle={{ backgroundColor: '#1e293b', border: '1px solid #334155', borderRadius: '10px', color: '#fff', fontSize: '12px' }} 
                        labelFormatter={(label, payload) => payload?.[0]?.payload?.contestName || label}
                      />
                      <Line type="monotone" dataKey="newRating" stroke="#ef4444" strokeWidth={3} dot={{ r: 3, fill: '#ef4444', strokeWidth: 0 }} activeDot={{ r: 6, fill: '#ef4444' }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}
            {cf.badges?.length > 0 && (
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-6 border border-gray-200 dark:border-slate-700/50">
                <h3 className="font-bold text-gray-900 dark:text-white mb-4">Codeforces Rank Badges</h3>
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-3">
                  {cf.badges.map((b, i) => <BadgeCard key={b.id || i} badge={b} />)}
                </div>
              </div>
            )}
          </div>
        );
      }

      // ────────────────────────────────────── DUOLINGO
      case 'duolingo': {
        const duo = stats?.duolingo;
        const uname = usernames?.duolingo?.username;
        const url = platformUrl(stats, usernames, 'duolingo');
        if (!uname || !duo || duo.fetchError) return <ConnectionStatus platformKey="Duolingo" stats={duo} username={uname} url={url} isPublicView={isPublicView} onRetry={handleForceSync} />;

        return (
          <div className="space-y-6">
            <PlatformHeader label="Duolingo" username={uname} icon={(props) => <PlatformIcon platform="duolingo" {...props} />} color="#58CC02" url={url} />

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-5 border border-gray-200 dark:border-slate-700/50 flex flex-col justify-center">
                <h3 className="text-3xl font-black text-gray-900 dark:text-white mb-1">{duo.totalXp?.toLocaleString() || '—'}</h3>
                <p className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wider">Total XP</p>
              </div>
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-5 border border-gray-200 dark:border-slate-700/50 flex flex-col justify-center">
                <h3 className="text-3xl font-black text-gray-900 dark:text-white mb-1">{duo.streak?.toLocaleString() || '—'}</h3>
                <p className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wider">Day Streak</p>
              </div>
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-5 border border-gray-200 dark:border-slate-700/50 flex flex-col justify-center">
                <h3 className="text-3xl font-black text-gray-900 dark:text-white mb-1">{duo.hasPlus ? 'Yes' : 'No'}</h3>
                <p className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wider">Super Duolingo</p>
              </div>
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-5 border border-gray-200 dark:border-slate-700/50 flex flex-col justify-center">
                <h3 className="text-3xl font-black text-gray-900 dark:text-white mb-1">{duo.creationDate ? new Date(duo.creationDate * 1000).getFullYear() : '—'}</h3>
                <p className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wider">Joined</p>
              </div>
            </div>

            {(duo.bio || duo.location) && (
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-6 border border-gray-200 dark:border-slate-700/50">
                <h3 className="font-bold text-gray-900 dark:text-white mb-3">About</h3>
                {duo.bio && <p className="text-gray-700 dark:text-slate-300 text-sm mb-2">{duo.bio}</p>}
                {duo.location && <p className="text-gray-500 dark:text-slate-500 text-xs flex items-center gap-1">📍 {duo.location}</p>}
              </div>
            )}

            {duo.courses?.length > 0 && (
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-6 border border-gray-200 dark:border-slate-700/50">
                <h3 className="font-bold text-gray-900 dark:text-white mb-4">📚 Language Courses ({duo.courses.length})</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {duo.courses.map((c, idx) => (
                    <div key={c.id || idx} className="p-4 rounded-2xl bg-gray-50 dark:bg-slate-900/50 border border-gray-200 dark:border-slate-700/40 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-sm text-gray-900 dark:text-white truncate">{c.title}</p>
                        <p className="text-xs text-gray-500 dark:text-slate-400">
                          {(c.crowns ?? 0) > 0 ? `${c.crowns} Crowns` : c.learningLanguage?.toUpperCase() || 'Course'}
                        </p>
                      </div>
                      <span className="text-sm font-black text-emerald-500 shrink-0">{(c.xp || 0).toLocaleString()} XP</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {duo.badges?.length > 0 && (
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-6 border border-gray-200 dark:border-slate-700/50">
                <h3 className="font-bold text-gray-900 dark:text-white mb-4">🌍 Active Courses</h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-8 gap-3">
                  {duo.badges.map((b, i) => <BadgeCard key={b.id || i} badge={b} />)}
                </div>
              </div>
            )}
          </div>
        );
      }

      case 'others': {
        const items = customPlatforms?.items || [];
        return (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-slate-800/40 rounded-3xl p-6 border border-gray-200 dark:border-slate-700/50">
              <div>
                <h3 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
                  <Globe className="w-5 h-5 text-indigo-500" />
                  <span>Others (Custom Platforms)</span>
                </h3>
                <p className="text-xs text-gray-500 dark:text-slate-400 mt-1">
                  {items.length} connected · {customPlatforms?.selfReportedLogsCount || 0} self-reported activity logs
                </p>
              </div>
              {!isPublicView && (
                <button
                  type="button"
                  onClick={() => setShowAddCustomModal(true)}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add Custom Platform</span>
                </button>
              )}
            </div>

            {items.length === 0 ? (
              <div className="bg-white dark:bg-slate-800/40 rounded-3xl p-10 border border-dashed border-gray-300 dark:border-slate-700 text-center space-y-3">
                <Globe className="w-10 h-10 text-indigo-400 mx-auto opacity-80" />
                <h4 className="font-bold text-gray-900 dark:text-white">No custom platforms connected yet</h4>
                <p className="text-xs text-gray-500 dark:text-slate-400 max-w-md mx-auto">
                  Connect Codeberg, Substack, Kaggle, personal blogs, or any portfolio URL via "Others".
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {items.map((integ) => (
                  <CustomPlatformCard
                    key={integ._id}
                    integration={integ}
                    onLogActivity={!isPublicView ? (item) => setLoggingCustomIntegration(item) : null}
                    onDelete={!isPublicView ? handleDeleteCustomPlatform : null}
                    isDeleting={deletingCustomId === integ._id}
                  />
                ))}
              </div>
            )}
          </div>
        );
      }

      default: return null;
    }
  };

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div className="max-w-6xl mx-auto w-full min-w-0 space-y-6 pb-16 px-2 sm:px-6 lg:px-8 py-6 selection:bg-indigo-500/20 max-h-[calc(100vh-80px)] overflow-y-auto custom-scrollbar">
      <style>{heatmapStyles}</style>

      {/* Back button for public view */}
      {isPublicView && (
        <button onClick={() => navigate(-1)} className="flex items-center text-gray-500 dark:text-slate-400 hover:text-gray-900 dark:text-white transition-colors font-medium text-sm">
          <ArrowLeft className="w-4 h-4 mr-1.5" /> Back to Leaderboard
        </button>
      )}

      {/* ── Hero Card */}
      <motion.div
        initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}
        className="rounded-3xl overflow-hidden border border-gray-200 dark:border-white/10 bg-gray-50 dark:bg-slate-900 shadow-2xl relative"
      >
        <div className="absolute inset-0 bg-gradient-to-br from-indigo-900/20 via-transparent to-cyan-900/10 pointer-events-none" />
        <div className="relative z-10 p-6 md:p-8 flex flex-col sm:flex-row items-center sm:items-start gap-6">
          <div className="relative shrink-0">
            <div className="absolute inset-0 bg-gradient-to-br from-indigo-500 to-cyan-500 rounded-2xl blur-xl opacity-30" />
            <div className="w-24 h-24 rounded-2xl overflow-hidden relative z-10 border-2 border-gray-200 dark:border-white/20 bg-white dark:bg-slate-800">
              <UserAvatar src={profilePhoto} name={profileName} className="w-full h-full" />
            </div>
          </div>

          <div className="flex-1 text-center sm:text-left">
            <div className="flex items-center gap-2 justify-center sm:justify-start mb-1">
              <Activity className="w-4 h-4 text-indigo-400" />
              <span className="text-xs font-bold tracking-widest text-indigo-400 uppercase">DevPulse</span>
            </div>
            <h1 className="text-2xl md:text-3xl font-black text-gray-900 dark:text-white mb-1">{profileName}'s Coding Profile</h1>
            {data?.data?.lastUpdated && (
              <p className="text-xs text-gray-500 dark:text-slate-500 flex items-center gap-1 justify-center sm:justify-start mt-2">
                <RefreshCw className="w-3 h-3" />
                Last synced: {new Date(data.data.lastUpdated).toLocaleString()}
                {!isPublicView && (
                  <button onClick={handleForceSync} disabled={isForceSyncing} className="hover:text-indigo-400 transition-colors ml-2 font-bold underline underline-offset-2">
                    {isForceSyncing ? 'Syncing...' : 'Sync Now'}
                  </button>
                )}
              </p>
            )}
            {!isPublicView && (
              <Link to="/settings" className="inline-flex items-center gap-1.5 mt-3 text-xs text-gray-500 dark:text-slate-400 hover:text-gray-900 dark:text-white transition-colors">
                <Settings className="w-3.5 h-3.5" /> Manage connected accounts
              </Link>
            )}
          </div>

          <div className="shrink-0 flex flex-col items-center">
            <ScoreRing score={alumnexScore} />
            <p className="text-xs text-gray-500 dark:text-slate-500 mt-1 font-semibold">Alumnex Score</p>
          </div>
        </div>
      </motion.div>

      {/* ── Platform Tab Bar */}
      <div className="w-full overflow-x-auto pb-1 touch-pan-x custom-scrollbar" onWheel={(e) => { if (e.deltaY !== 0) { e.currentTarget.scrollLeft += e.deltaY; } }}>
        <div className="flex gap-2 min-w-max">
          {PLATFORMS.map(({ key, label, icon: Icon, color }) => {
            const isActive = activeTab === key;
            const hasError = key !== 'overview' && key !== 'others' && stats?.[key]?.fetchError;
            const isGithubTab = key === 'github';
            return (
              <button
                key={key}
                onClick={() => setActiveTab(key)}
                className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold transition-all border whitespace-nowrap
                  ${isActive
                    ? isGithubTab
                      ? 'bg-slate-900/10 dark:bg-slate-200/15 border-slate-900/30 dark:border-slate-200/35 text-slate-900 dark:text-slate-100 shadow-lg'
                      : 'text-gray-900 dark:text-white border-transparent shadow-lg'
                    : 'text-gray-600 dark:text-slate-400 border-gray-200 dark:border-slate-700/50 bg-white dark:bg-slate-800/40 hover:text-gray-900 dark:hover:text-white hover:border-slate-600'
                  }`}
                style={isActive && !isGithubTab ? { background: `${color}18`, borderColor: `${color}45`, color } : {}}
              >
                <Icon className="w-4 h-4" style={isActive && !isGithubTab ? { color } : {}} />
                {label}
                {hasError && <AlertCircle className="w-3 h-3 text-red-400" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* ── Tab Content */}
      <AnimatePresence mode="wait">
        <motion.div
          key={activeTab}
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -12 }}
          transition={{ duration: 0.2 }}
        >
          {renderTab()}
        </motion.div>
      </AnimatePresence>

      {!isPublicView && (
        <>
          <AddCustomPlatformModal
            isOpen={showAddCustomModal}
            onClose={() => setShowAddCustomModal(false)}
            onSuccess={refreshCustomDevPulse}
          />
          <LogCustomActivityModal
            integration={loggingCustomIntegration}
            isOpen={Boolean(loggingCustomIntegration)}
            onClose={() => setLoggingCustomIntegration(null)}
            onSuccess={refreshCustomDevPulse}
          />
        </>
      )}
    </div>
  );
};

export default DevPulse;
