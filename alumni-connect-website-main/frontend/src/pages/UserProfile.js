import React, { useState, useRef, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from 'react-query';
import { motion, AnimatePresence } from 'framer-motion';
import toast from 'react-hot-toast';
import {
  MapPin, Briefcase, MessageSquare, Users,
  Activity, Code, GitCommit, Trophy, TrendingUp,
  ExternalLink, Zap, Target, FolderGit2, Globe, Building2,
  AlertTriangle, X, FileText, UserX, ArrowLeft,
  UserPlus, UserCheck, UserMinus, Ban, MoreHorizontal, Clock, ShieldOff,
  Heart, Eye, Lock
} from 'lucide-react';
import { api } from '../utils/api';
import { getSafeExternalUrl } from '../utils/safeUrl';
import { useAuth } from '../contexts/AuthContext';
import { useOptionalSocket } from '../contexts/SocketContext';
import { useTheme } from '../contexts/ThemeContext';
import { resolvePresenceInfo, getPresenceMeta } from '../utils/presence';
import DefaultAvatar from '../components/DefaultAvatar';
import BlockUserModal from '../components/BlockUserModal';
import {
  RadarChart, Radar, PolarGrid, PolarAngleAxis, PolarRadiusAxis,
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip as RechartsTooltip, Cell
} from 'recharts';

// ── Helpers ───────────────────────────────────────────────────────────────────
const getPlatformUrl = (stats, usernames, platform) => {
  if (stats?.[platform]?.url) return stats[platform].url;
  const u = usernames?.[platform]?.username;
  if (!u) return null;
  const bases = {
    github: `https://github.com/${u}`,
    leetcode: `https://leetcode.com/${u}`,
    hackerrank: `https://www.hackerrank.com/profile/${u}`,
    gfg: `https://www.geeksforgeeks.org/user/${u}/`,
  };
  return bases[platform] || null;
};

// ── Mini Platform Card ────────────────────────────────────────────────────────
const PlatformChip = ({ icon: Icon, label, value, sub, color, url }) => {
  const inner = (
    <div
      className="flex items-center gap-3 p-4 rounded-2xl bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-white/10 hover:border-slate-300 dark:hover:border-white/20 shadow-sm dark:shadow-none transition-colors"
    >
      <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: `${color}20` }}>
        <Icon className="w-4 h-4" style={{ color }} />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">{label}</p>
        <p className="text-lg font-black text-slate-900 dark:text-white leading-tight">{value ?? '—'}</p>
        {sub && <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{sub}</p>}
      </div>
      {url && <ExternalLink className="w-3 h-3 text-slate-400 dark:text-slate-500 flex-shrink-0" />}
    </div>
  );
  const safeChipUrl = getSafeExternalUrl(url);
  return safeChipUrl ? <a href={safeChipUrl} target="_blank" rel="noopener noreferrer">{inner}</a> : <div>{inner}</div>;
};

// ── Score Ring ────────────────────────────────────────────────────────────────
const ScoreRing = ({ score, max = 1000, isDark = false }) => {
  const r = 44;
  const circ = 2 * Math.PI * r;
  const dash = (Math.min(score / max, 1)) * circ;
  return (
    <div className="relative w-28 h-28 flex items-center justify-center">
      <svg className="absolute inset-0 -rotate-90" viewBox="0 0 96 96">
        <circle cx="48" cy="48" r={r} fill="none" stroke={isDark ? '#1e293b' : '#e2e8f0'} strokeWidth="8" />
        <motion.circle
          cx="48" cy="48" r={r} fill="none"
          stroke="url(#g2)" strokeWidth="8" strokeLinecap="round"
          strokeDasharray={circ}
          initial={{ strokeDashoffset: circ }}
          animate={{ strokeDashoffset: circ - dash }}
          transition={{ duration: 1.4, ease: 'easeOut' }}
        />
        <defs>
          <linearGradient id="g2" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#6366f1" />
            <stop offset="100%" stopColor="#06b6d4" />
          </linearGradient>
        </defs>
      </svg>
      <div className="text-center z-10">
        <div className="text-2xl font-black text-slate-900 dark:text-white">{score}</div>
        <div className="text-xs text-slate-500 dark:text-slate-400">/ {max}</div>
      </div>
    </div>
  );
};

// ── Main Component ────────────────────────────────────────────────────────────
const UserProfile = () => {
  const { id } = useParams();
  const { user: me } = useAuth();
  const { onlineUsersMap, getUserPresence } = useOptionalSocket();
  const { isDark } = useTheme();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState('about');
  const [showReportModal, setShowReportModal] = useState(false);
  const [showBlockModal, setShowBlockModal] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [reportDetails, setReportDetails] = useState('');

  // Fetch the target user's profile
  const { data: profileData, isLoading: profileLoading, error: profileError } = useQuery(
    ['user-profile', id],
    () => api.get(`/users/${id}`),
    { enabled: !!id, retry: false }
  );

  // Fetch current user's connections to determine follow / follower state
  const myId = me?._id || me?.id;
  const { data: myConnData } = useQuery(
    ['user-connections', myId],
    () => api.get(`/users/${myId}/connections`),
    { enabled: !!myId }
  );

  const isBlockedByMe = !!profileData?.data?.isBlockedByMe;
  const isPrivateRestricted = !!profileData?.data?.isPrivateRestricted;
  const isOwnProfile = myId === id;
  const isFollowing = (myConnData?.data?.following || []).some(u => (u._id || u) === id);

  // Fetch their dev stats (skip when blocked or private restricted)
  const { data: devData } = useQuery(
    ['dev-activity-public', id],
    () => api.get(`/dev-activity/public/${id}`),
    { enabled: !!id && !isBlockedByMe && !isPrivateRestricted, retry: false }
  );

  // Fetch connections count (skip when blocked or private restricted)
  const { data: connData, isLoading: connLoading } = useQuery(
    ['user-connections', id],
    () => api.get(`/users/${id}/connections`),
    { enabled: !!id && !isBlockedByMe && !isPrivateRestricted }
  );

  // Fetch user projects (skip when blocked or private restricted)
  const { data: projectsData, isLoading: projectsLoading } = useQuery(
    ['user-projects', id],
    () => api.get(`/projects/user/${id}`).then(res => res.data),
    { enabled: !!id && !isBlockedByMe && !isPrivateRestricted }
  );

  // Fetch user's forum posts (followers-only: skip when non-follower, blocked, or private)
  const { data: userPostsData, isLoading: postsLoading } = useQuery(
    ['user-posts', id],
    () => api.get('/forum', { params: { author: id, limit: 50 } }).then(res => res.data),
    { enabled: !!id && !isBlockedByMe && !isPrivateRestricted && (isOwnProfile || isFollowing) }
  );

  const lastUserRef = useRef(null);

  useEffect(() => {
    if (profileData?.data?.user) {
      lastUserRef.current = profileData.data.user;
    }
  }, [profileData?.data?.user]);

  // Keep targetUser valid during route exit animations to prevent flashing empty states or 404
  const targetUser = profileData?.data?.user || lastUserRef.current;
  const stats = devData?.data?.stats;
  const usernames = devData?.data?.usernames;
  const alumnexScore = devData?.data?.alumnexScore || 0;
  const hasDevProfile = !!devData?.data;

  const radarData = [
    { subject: 'Algorithms', A: Math.min((stats?.leetcode?.totalSolved || 0) / 5, 100) },
    { subject: 'Consistency', A: Math.min(alumnexScore / 10, 100) },
    { subject: 'Open Source', A: Math.min(((stats?.github?.followers || 0) * 5) + ((stats?.github?.publicRepos || 0) * 2), 100) },
    { subject: 'Competitions', A: Math.min((stats?.hackerrank?.badgesCount || 0) * 15, 100) },
    { subject: 'Core CS', A: Math.min((stats?.gfg?.codingScore || 0) / 5, 100) },
  ];

  const lcBar = stats?.leetcode ? [
    { name: 'Easy', value: stats.leetcode.easySolved || 0, fill: '#10b981' },
    { name: 'Medium', value: stats.leetcode.mediumSolved || 0, fill: '#f59e0b' },
    { name: 'Hard', value: stats.leetcode.hardSolved || 0, fill: '#ef4444' },
  ] : [];

  const isFollower = (myConnData?.data?.followers || []).some(u => (u._id || u) === id);
  const isRequested = Boolean(
    profileData?.data?.isRequestedByMe ||
    (targetUser?.followRequests || []).some(reqId => String(reqId) === String(myId))
  );

  const invalidateRelationshipQueries = () => {
    queryClient.invalidateQueries(['user-profile', id]);
    queryClient.invalidateQueries(['user-connections', id]);
    queryClient.invalidateQueries(['user-connections', myId]);
    queryClient.invalidateQueries(['network-users']);
    queryClient.invalidateQueries(['blocked-users']);
    queryClient.invalidateQueries(['user-chats']);
  };

  const followMutation = useMutation(
    () => api.post(`/users/${id}/follow`),
    {
      onSuccess: (res) => {
        toast.success(res.data?.message || 'Follow updated');
        invalidateRelationshipQueries();
      },
      onError: (err) => toast.error(err.response?.data?.message || 'Failed to follow user')
    }
  );

  const cancelFollowMutation = useMutation(
    () => api.post(`/users/${id}/cancel-follow`),
    {
      onSuccess: () => {
        toast.success('Follow request cancelled');
        invalidateRelationshipQueries();
      },
      onError: (err) => toast.error(err.response?.data?.message || 'Failed to cancel request')
    }
  );

  const unfollowMutation = useMutation(
    () => api.post(`/users/${id}/unfollow`),
    {
      onSuccess: () => {
        toast.success(`Unfollowed ${targetUser?.name || 'user'}`);
        setShowMoreMenu(false);
        invalidateRelationshipQueries();
      },
      onError: (err) => toast.error(err.response?.data?.message || 'Failed to unfollow user')
    }
  );

  const removeFollowerMutation = useMutation(
    () => api.post(`/users/${id}/remove-follower`),
    {
      onSuccess: () => {
        toast.success(`Removed ${targetUser?.name || 'user'} from followers`);
        setShowMoreMenu(false);
        invalidateRelationshipQueries();
      },
      onError: (err) => toast.error(err.response?.data?.message || 'Failed to remove follower')
    }
  );

  const blockMutation = useMutation(
    () => api.post(`/users/${id}/block`),
    {
      onSuccess: () => {
        toast.success(`Blocked ${targetUser?.name || 'user'}`);
        setShowBlockModal(false);
        setShowMoreMenu(false);
        invalidateRelationshipQueries();
      },
      onError: (err) => toast.error(err.response?.data?.message || 'Failed to block user')
    }
  );

  const unblockMutation = useMutation(
    () => api.post(`/users/${id}/unblock`),
    {
      onSuccess: () => {
        toast.success(`Unblocked ${targetUser?.name || 'user'}`);
        invalidateRelationshipQueries();
      },
      onError: (err) => toast.error(err.response?.data?.message || 'Failed to unblock user')
    }
  );

  const reportUserMutation = useMutation(
    (data) => api.post(`/users/${id}/report`, data),
    {
      onSuccess: () => {
        toast.success('Report submitted successfully. Admins will review it.');
        setShowReportModal(false);
        setReportReason('');
        setReportDetails('');
      },
      onError: (err) => {
        toast.error(err.response?.data?.message || 'Failed to submit report');
      }
    }
  );

  const handleReportSubmit = (e) => {
    e.preventDefault();
    if (!reportReason) {
      toast.error('Please select a reason');
      return;
    }
    reportUserMutation.mutate({ reason: reportReason, details: reportDetails });
  };

  // If navigating away, let the cached targetUser finish its exit animation smoothly
  if (!id && !targetUser) {
    return null;
  }

  // Loading state when no cached user exists yet
  if (profileLoading && !targetUser) {
    return (
      <div className="max-w-4xl mx-auto space-y-6 animate-pulse px-4 sm:px-6 lg:px-8">
        <div className="h-48 rounded-3xl bg-slate-200/80 dark:bg-slate-800/60" />
        <div className="h-64 rounded-3xl bg-slate-200/80 dark:bg-slate-800/60" />
      </div>
    );
  }

  // Graceful in-page error handler without flashing the global 404 page
  if (profileError && !targetUser) {
    if (profileError.response?.status === 404) {
      return (
        <div className="min-h-[60vh] flex flex-col items-center justify-center text-center px-4">
          <div className="w-20 h-20 rounded-3xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/60 flex items-center justify-center mb-5 text-slate-500 dark:text-slate-400 shadow-lg">
            <UserX className="w-10 h-10 text-indigo-500 dark:text-indigo-400" />
          </div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white mb-2">Member Profile Not Found</h2>
          <p className="text-slate-600 dark:text-slate-400 max-w-md mb-6 text-sm">
            This user profile does not exist, may have been deactivated, or the link is incorrect.
          </p>
          <button
            onClick={() => navigate('/network')}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl font-semibold text-white bg-indigo-600 hover:bg-indigo-500 transition-colors shadow-md text-sm"
          >
            <ArrowLeft className="w-4 h-4" /> Back to Network
          </button>
        </div>
      );
    }
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center">
        <p className="text-2xl font-bold text-red-600 dark:text-red-400 mb-2">Failed to load profile</p>
        <button onClick={() => navigate(-1)} className="text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white mt-2 transition-colors">Go back</button>
      </div>
    );
  }

  if (!targetUser) {
    return (
      <div className="max-w-4xl mx-auto space-y-6 animate-pulse px-4 sm:px-6 lg:px-8">
        <div className="h-48 rounded-3xl bg-slate-200/80 dark:bg-slate-800/60" />
        <div className="h-64 rounded-3xl bg-slate-200/80 dark:bg-slate-800/60" />
      </div>
    );
  }

  const tabs = [
    { key: 'about', label: 'About' },
    { key: 'posts', label: 'Posts' },
    { key: 'devpulse', label: '⚡ DevPulse' },
    { key: 'projects', label: 'Projects' },
    { key: 'network', label: 'Network' },
  ];

  return (
    <div className="max-w-4xl mx-auto w-full min-w-0 space-y-6 pb-10 px-2 sm:px-0">

      {/* ⭐ Hero Card ⭐ */}
      <motion.div
        initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}
        className="rounded-3xl overflow-hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 shadow-xl"
      >
        <div className="p-8">
          <div className="flex flex-col sm:flex-row items-center sm:items-start gap-6">
            {/* Avatar */}
            <div className="relative flex-shrink-0">
              <div className="w-24 h-24 rounded-2xl overflow-hidden border-2 border-white dark:border-slate-800 shadow-2xl">
                {targetUser.photo && targetUser.photo !== 'default-avatar.png' ? (
                  <img loading="lazy" src={targetUser.photo} alt={targetUser.name} className="w-full h-full object-cover" />
                ) : (
                  <DefaultAvatar className="w-full h-full" />
                )}
              </div>
              {(() => {
                const profilePresence = getPresenceMeta(resolvePresenceInfo(targetUser, { getUserPresence, onlineUsersMap }));
                return profilePresence.isOnline ? (
                  <span
                    className={`absolute -top-1.5 -right-1.5 w-4 h-4 ${profilePresence.dotClass} border-2 border-white dark:border-slate-900 rounded-full shadow`}
                    title={profilePresence.label}
                  />
                ) : null;
              })()}
              {hasDevProfile && (
                <div className="absolute -bottom-2 -right-2 bg-indigo-500 rounded-lg px-2 py-0.5 text-xs font-bold text-white shadow">
                  {alumnexScore}pts
                </div>
              )}
            </div>

            {/* Info */}
            <div className="flex-1 text-center sm:text-left">
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 mb-1">
                <h1 className="text-2xl font-black text-slate-900 dark:text-white">{targetUser.name}</h1>
                {(() => {
                  const profilePresence = getPresenceMeta(resolvePresenceInfo(targetUser, { getUserPresence, onlineUsersMap }));
                  return (
                    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-0.5 rounded-full border ${profilePresence.pillClass}`}>
                      <span className={`w-2 h-2 rounded-full ${profilePresence.dotClass}`} />
                      {profilePresence.label}
                    </span>
                  );
                })()}
              </div>
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-3 text-sm text-slate-500 dark:text-slate-400 mb-3">
                <span className="capitalize bg-slate-100 dark:bg-white/5 px-2 py-0.5 rounded-lg border border-slate-200 dark:border-white/10">{targetUser.role}</span>
                
                {/* Gamification Badges */}
                {targetUser.role === 'alumni' && targetUser.adminVerifiedMentor && (
                  <span className="flex items-center gap-1 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 px-2 py-0.5 rounded-lg border border-emerald-500/20 font-semibold" title="Verified by Admin">
                    <Zap className="w-3 h-3" /> Verified Mentor
                  </span>
                )}
                {targetUser.rewardPoints > 50 && (
                  <span className="flex items-center gap-1 bg-amber-500/10 text-amber-600 dark:text-amber-400 px-2 py-0.5 rounded-lg border border-amber-500/20 font-semibold" title={`Earned ${targetUser.rewardPoints} points!`}>
                    <Trophy className="w-3 h-3" /> Top Contributor
                  </span>
                )}

                {targetUser.location && (
                  <span className="flex items-center gap-1"><MapPin className="w-3 h-3" />{targetUser.location}</span>
                )}
                {targetUser.country && (
                  <span className="flex items-center gap-1"><Globe className="w-3 h-3" />{targetUser.country}</span>
                )}
                {targetUser.college && (
                  <span className="flex items-center gap-1"><Building2 className="w-3 h-3" />{targetUser.college}</span>
                )}
                {targetUser.department && (
                  <span className="flex items-center gap-1"><FileText className="w-3 h-3" />{targetUser.department}</span>
                )}
                {targetUser.role === 'alumni' && targetUser.alumniInfo?.company && (
                  <span className="flex items-center gap-1"><Briefcase className="w-3 h-3" />{targetUser.alumniInfo.company}</span>
                )}
              </div>
              {targetUser.bio && <p className="text-slate-600 dark:text-slate-400 text-sm leading-relaxed max-w-lg">{targetUser.bio}</p>}
            </div>

            {/* Actions */}
            {!isOwnProfile && (
              <div className="flex flex-wrap sm:flex-col items-center sm:items-end gap-2 relative">
                {isBlockedByMe ? (
                  <button
                    onClick={() => unblockMutation.mutate()}
                    disabled={unblockMutation.isLoading}
                    className="flex items-center gap-2 px-4 py-2 bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-900 dark:text-white text-sm font-semibold rounded-xl transition-colors"
                  >
                    <ShieldOff className="w-4 h-4" />
                    {unblockMutation.isLoading ? 'Unblocking...' : 'Unblock'}
                  </button>
                ) : (
                  <div className="flex items-center gap-2 flex-wrap justify-center sm:justify-end">
                    {/* Follow / Unfollow / Cancel Request Button */}
                    {isFollowing ? (
                      <button
                        onClick={() => unfollowMutation.mutate()}
                        disabled={unfollowMutation.isLoading}
                        className="flex items-center gap-1.5 px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-900/20 dark:hover:text-red-400 text-slate-800 dark:text-slate-200 text-sm font-semibold rounded-xl border border-slate-200 dark:border-slate-700 transition-colors"
                        title="Click to unfollow"
                      >
                        <UserCheck className="w-4 h-4" />
                        {unfollowMutation.isLoading ? 'Updating...' : 'Following'}
                      </button>
                    ) : isRequested ? (
                      <button
                        onClick={() => cancelFollowMutation.mutate()}
                        disabled={cancelFollowMutation.isLoading}
                        className="flex items-center gap-1.5 px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 text-sm font-semibold rounded-xl border border-slate-200 dark:border-slate-700 transition-colors"
                        title="Click to cancel request"
                      >
                        <Clock className="w-4 h-4" />
                        {cancelFollowMutation.isLoading ? 'Cancelling...' : 'Requested'}
                      </button>
                    ) : (
                      <button
                        onClick={() => followMutation.mutate()}
                        disabled={followMutation.isLoading}
                        className="flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold rounded-xl transition-colors shadow-sm"
                      >
                        <UserPlus className="w-4 h-4" />
                        {followMutation.isLoading ? 'Sending...' : isFollower ? 'Follow Back' : 'Follow'}
                      </button>
                    )}

                    <button
                      onClick={() => navigate('/chat', { state: { startChatWith: targetUser.email } })}
                      className="flex items-center gap-2 px-4 py-2 bg-slate-900 dark:bg-white/10 hover:bg-slate-800 dark:hover:bg-white/20 text-white text-sm font-semibold rounded-xl transition-colors"
                    >
                      <MessageSquare className="w-4 h-4" /> Message
                    </button>

                    {/* Instagram-style More Menu (Unfollow, Remove Follower, Block, Report) */}
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setShowMoreMenu(prev => !prev)}
                        aria-label="More user options"
                        className="p-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl border border-slate-200 dark:border-slate-700 transition-colors"
                      >
                        <MoreHorizontal className="w-5 h-5" />
                      </button>

                      {showMoreMenu && (
                        <>
                          <div className="fixed inset-0 z-30" onClick={() => setShowMoreMenu(false)} />
                          <div className="absolute right-0 mt-2 w-48 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-2xl py-1.5 z-40">
                            {isFollowing && (
                              <button
                                type="button"
                                onClick={() => unfollowMutation.mutate()}
                                className="w-full flex items-center gap-2.5 px-4 py-2 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/60 transition-colors"
                              >
                                <UserMinus className="w-4 h-4" /> Unfollow
                              </button>
                            )}
                            {isFollower && (
                              <button
                                type="button"
                                onClick={() => removeFollowerMutation.mutate()}
                                className="w-full flex items-center gap-2.5 px-4 py-2 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/60 transition-colors"
                              >
                                <UserX className="w-4 h-4" /> Remove Follower
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setShowMoreMenu(false);
                                setShowBlockModal(true);
                              }}
                              className="w-full flex items-center gap-2.5 px-4 py-2 text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 font-medium transition-colors"
                            >
                              <Ban className="w-4 h-4" /> Block User
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setShowMoreMenu(false);
                                setShowReportModal(true);
                              }}
                              className="w-full flex items-center gap-2.5 px-4 py-2 text-sm text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-900/20 transition-colors"
                            >
                              <AlertTriangle className="w-4 h-4" /> Report User
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Follower stats (hidden while user is blocked) */}
          {!isBlockedByMe && (
          <div className="flex flex-wrap gap-6 mt-6 pt-6 border-t border-slate-100 dark:border-white/5">
            <div className="text-center">
              {connLoading ? (
                <div className="w-10 h-7 bg-slate-200 dark:bg-slate-700 animate-pulse mx-auto rounded mb-1"></div>
              ) : (
                <p className="text-xl font-black text-slate-900 dark:text-white">{connData?.data?.followers?.length ?? 0}</p>
              )}
              <p className="text-xs text-slate-500">Followers</p>
            </div>
            <div className="text-center">
              {connLoading ? (
                <div className="w-10 h-7 bg-slate-200 dark:bg-slate-700 animate-pulse mx-auto rounded mb-1"></div>
              ) : (
                <p className="text-xl font-black text-slate-900 dark:text-white">{connData?.data?.following?.length ?? 0}</p>
              )}
              <p className="text-xs text-slate-500">Following</p>
            </div>
            {hasDevProfile && (
              <div className="text-center">
                <p className="text-xl font-black text-transparent bg-clip-text bg-gradient-to-r from-indigo-500 to-cyan-500">{alumnexScore}</p>
                <p className="text-xs text-slate-500">Alumnex Score</p>
              </div>
            )}
          </div>
          )}
        </div>
      </motion.div>

      {isBlockedByMe ? (
        <div className="rounded-3xl p-8 text-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 shadow-md">
          <div className="w-14 h-14 mx-auto mb-3 rounded-full bg-red-50 dark:bg-red-900/20 text-red-500 flex items-center justify-center">
            <Ban className="w-7 h-7" />
          </div>
          <h3 className="text-lg font-bold text-slate-900 dark:text-white mb-1">
            You blocked {targetUser.name}
          </h3>
          <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto mb-5">
            You can&apos;t follow, message, or view each other&apos;s posts and activity while blocked.
          </p>
          <button
            type="button"
            onClick={() => unblockMutation.mutate()}
            disabled={unblockMutation.isLoading}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold transition-colors"
          >
            <ShieldOff className="w-4 h-4" />
            {unblockMutation.isLoading ? 'Unblocking...' : 'Unblock User'}
          </button>
        </div>
      ) : isPrivateRestricted ? (
        <div className="rounded-3xl p-10 text-center border border-slate-200 dark:border-slate-700/50 bg-white dark:bg-slate-900 shadow-sm dark:shadow-none">
          <div className="w-16 h-16 rounded-2xl bg-indigo-50 dark:bg-indigo-500/10 border border-indigo-200 dark:border-indigo-500/20 flex items-center justify-center mx-auto mb-4 text-indigo-600 dark:text-indigo-400">
            <Lock className="w-8 h-8" />
          </div>
          <h3 className="text-xl font-bold text-slate-900 dark:text-white mb-2">This Account is Private</h3>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto mb-5">
            Follow {targetUser.name} to see their posts, projects, DevPulse stats, and network details.
          </p>
          <div className="flex items-center justify-center gap-6 text-xs text-slate-500 dark:text-slate-400 mb-6">
            <span><strong className="text-slate-900 dark:text-white">{targetUser.followersCount ?? 0}</strong> Followers</span>
            <span><strong className="text-slate-900 dark:text-white">{targetUser.followingCount ?? 0}</strong> Following</span>
          </div>
          {!isOwnProfile && (
            isRequested ? (
              <button
                type="button"
                onClick={() => cancelFollowMutation.mutate()}
                disabled={cancelFollowMutation.isLoading}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-amber-700 dark:text-amber-300 text-sm font-semibold hover:bg-amber-100 transition-colors"
              >
                <Clock className="w-4 h-4" />
                {cancelFollowMutation.isLoading ? 'Cancelling...' : 'Follow Request Sent'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => followMutation.mutate()}
                disabled={followMutation.isLoading}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold transition-colors shadow-sm"
              >
                <UserPlus className="w-4 h-4" />
                {followMutation.isLoading ? 'Sending...' : 'Request to Follow'}
              </button>
            )
          )}
        </div>
      ) : (
      <>
      {/* ── Tabs ── */}
      <div className="flex border-b border-slate-200 dark:border-slate-700/50 gap-1 overflow-x-auto whitespace-nowrap custom-scrollbar">
        {tabs.map(tab => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`px-5 py-3 text-sm font-semibold transition-colors relative ${
              activeTab === tab.key ? 'text-indigo-600 dark:text-white' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'
            }`}
          >
            {tab.label}
            {activeTab === tab.key && (
              <motion.div layoutId="upTab" className="absolute bottom-0 left-0 right-0 h-0.5 bg-indigo-600 dark:bg-gradient-to-r from-indigo-500 to-cyan-500" />
            )}
          </button>
        ))}
      </div>

      {/* ── About Tab ── */}
      {activeTab === 'about' && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-4">
          {targetUser.bio && (
            <div className="rounded-2xl p-6 border border-slate-200 dark:border-slate-700/50 bg-white dark:bg-slate-900 shadow-sm dark:shadow-none">
              <h3 className="text-sm font-bold text-slate-500 dark:text-slate-400 uppercase tracking-widest mb-3">Bio</h3>
              <p className="text-slate-700 dark:text-slate-300 text-sm leading-relaxed whitespace-pre-line">{targetUser.bio}</p>
            </div>
          )}
          {targetUser.role === 'student' && (targetUser.studentInfo?.course || targetUser.studentInfo?.branch || targetUser.studentInfo?.graduationYear || targetUser.department || targetUser.college) && (
            <div className="rounded-2xl p-6 border border-slate-200 dark:border-slate-700/50 bg-white dark:bg-slate-900 shadow-sm dark:shadow-none">
              <h3 className="text-sm font-bold text-slate-500 dark:text-slate-400 uppercase tracking-widest mb-3">Academic Background</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                {targetUser.college && (
                  <div>
                    <span className="text-xs text-slate-500 dark:text-slate-400 block">Institution</span>
                    <span className="font-semibold text-slate-900 dark:text-white">{targetUser.college}</span>
                  </div>
                )}
                {(targetUser.studentInfo?.course || targetUser.department) && (
                  <div>
                    <span className="text-xs text-slate-500 dark:text-slate-400 block">Program / Department</span>
                    <span className="font-semibold text-slate-900 dark:text-white">{targetUser.studentInfo?.course || targetUser.department}</span>
                  </div>
                )}
                {targetUser.studentInfo?.branch && (
                  <div>
                    <span className="text-xs text-slate-500 dark:text-slate-400 block">Specialization</span>
                    <span className="font-semibold text-slate-900 dark:text-white">{targetUser.studentInfo.branch}</span>
                  </div>
                )}
                {targetUser.studentInfo?.graduationYear && (
                  <div>
                    <span className="text-xs text-slate-500 dark:text-slate-400 block">Expected Graduation</span>
                    <span className="font-semibold text-slate-900 dark:text-white">Class of {targetUser.studentInfo.graduationYear}</span>
                  </div>
                )}
              </div>
            </div>
          )}
          {targetUser.skills?.length > 0 && (
            <div className="rounded-2xl p-6 border border-slate-200 dark:border-slate-700/50 bg-white dark:bg-slate-900 shadow-sm dark:shadow-none">
              <h3 className="text-sm font-bold text-slate-500 dark:text-slate-400 uppercase tracking-widest mb-4">Skills</h3>
              <div className="flex flex-wrap gap-2">
                {targetUser.skills.map(s => (
                  <span key={s} className="px-3 py-1 rounded-full text-sm bg-indigo-50 dark:bg-indigo-500/10 border border-indigo-200 dark:border-indigo-500/20 text-indigo-700 dark:text-indigo-300 font-medium">{s}</span>
                ))}
              </div>
            </div>
          )}
          {targetUser.role === 'alumni' && (targetUser.alumniInfo?.company || targetUser.alumniInfo?.position) && (
            <div className="rounded-2xl p-6 border border-slate-200 dark:border-slate-700/50 bg-white dark:bg-slate-900 shadow-sm dark:shadow-none">
              <h3 className="text-sm font-bold text-slate-500 dark:text-slate-400 uppercase tracking-widest mb-4">Work</h3>
              <p className="text-slate-900 dark:text-white font-semibold">{targetUser.alumniInfo?.position}</p>
              <p className="text-slate-600 dark:text-slate-400 text-sm">
                {[targetUser.alumniInfo?.company, targetUser.alumniInfo?.industry].filter(Boolean).join(' · ')}
              </p>
            </div>
          )}
          {targetUser.socialLinks && Object.values(targetUser.socialLinks).some(Boolean) && (
            <div className="rounded-2xl p-6 border border-slate-200 dark:border-slate-700/50 bg-white dark:bg-slate-900 shadow-sm dark:shadow-none">
              <h3 className="text-sm font-bold text-slate-500 dark:text-slate-400 uppercase tracking-widest mb-4">Links</h3>
              <div className="flex flex-wrap gap-3">
                {getSafeExternalUrl(targetUser.socialLinks.github) && <a href={getSafeExternalUrl(targetUser.socialLinks.github)} target="_blank" rel="noopener noreferrer" className="text-sm text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1"><ExternalLink className="w-3 h-3"/>GitHub</a>}
                {getSafeExternalUrl(targetUser.socialLinks.linkedin) && <a href={getSafeExternalUrl(targetUser.socialLinks.linkedin)} target="_blank" rel="noopener noreferrer" className="text-sm text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1"><ExternalLink className="w-3 h-3"/>LinkedIn</a>}
                {getSafeExternalUrl(targetUser.socialLinks.website) && <a href={getSafeExternalUrl(targetUser.socialLinks.website)} target="_blank" rel="noopener noreferrer" className="text-sm text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1"><ExternalLink className="w-3 h-3"/>Website</a>}
                {getSafeExternalUrl(targetUser.socialLinks.portfolio) && <a href={getSafeExternalUrl(targetUser.socialLinks.portfolio)} target="_blank" rel="noopener noreferrer" className="text-sm text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1"><ExternalLink className="w-3 h-3"/>Portfolio</a>}
              </div>
            </div>
          )}
          {!targetUser.bio &&
            !targetUser.skills?.length &&
            !(targetUser.role === 'student' && (targetUser.studentInfo?.course || targetUser.studentInfo?.branch || targetUser.studentInfo?.graduationYear || targetUser.department || targetUser.college)) &&
            !(targetUser.role === 'alumni' && (targetUser.alumniInfo?.company || targetUser.alumniInfo?.position)) &&
            !(targetUser.socialLinks && Object.values(targetUser.socialLinks).some(Boolean)) && (
            <div className="rounded-2xl p-10 text-center border border-slate-200 dark:border-slate-700/50 bg-white dark:bg-slate-900 shadow-sm dark:shadow-none">
              <p className="text-slate-600 dark:text-slate-400 font-semibold">No additional profile details yet</p>
              <p className="text-slate-500 text-sm mt-1">{targetUser.name} hasn&apos;t added skills or work links yet.</p>
            </div>
          )}
        </motion.div>
      )}

      {/* ── Posts Tab ── */}
      {activeTab === 'posts' && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-4">
          {!isOwnProfile && !isFollowing ? (
            <div className="flex flex-col items-center justify-center py-16 px-4 text-center rounded-2xl border border-slate-200 dark:border-slate-700/50 bg-white dark:bg-slate-900 shadow-sm dark:shadow-none">
              <div className="w-12 h-12 rounded-2xl bg-indigo-50 dark:bg-indigo-500/10 flex items-center justify-center mb-3 text-indigo-600 dark:text-indigo-400">
                <Lock className="w-6 h-6" />
              </div>
              <p className="text-slate-900 dark:text-white text-lg font-semibold">Followers Only</p>
              <p className="text-slate-500 dark:text-slate-400 text-sm mt-1 max-w-sm mb-4">
                Only followers can view {targetUser.name}&apos;s posts. Follow this user to see what they share.
              </p>
              {isRequested ? (
                <button
                  type="button"
                  onClick={() => cancelFollowMutation.mutate()}
                  disabled={cancelFollowMutation.isLoading}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs font-semibold"
                >
                  <Clock className="w-3.5 h-3.5" />
                  Requested
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => followMutation.mutate()}
                  disabled={followMutation.isLoading}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition-colors"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  Follow
                </button>
              )}
            </div>
          ) : postsLoading ? (
            <div className="flex justify-center py-12">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-500"></div>
            </div>
          ) : userPostsData?.posts?.length > 0 ? (
            <div className="space-y-4">
              {userPostsData.posts.map(post => (
                <div
                  key={post._id}
                  onClick={() => navigate('/forum', { state: { openPostId: post._id, openPostCategory: post.category } })}
                  className="rounded-2xl p-5 border border-slate-200 dark:border-slate-700/50 bg-white dark:bg-slate-900 shadow-sm dark:shadow-none hover:border-indigo-300 dark:hover:border-indigo-500/40 cursor-pointer transition-all"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {post.category && (
                        <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold capitalize bg-indigo-50 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-500/20">
                          {String(post.category).replace(/_/g, ' ')}
                        </span>
                      )}
                      {post.postType && (
                        <span className="px-2.5 py-0.5 rounded-full text-xs font-medium capitalize bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          {String(post.postType).replace(/_/g, ' ')}
                        </span>
                      )}
                    </div>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {post.createdAt ? new Date(post.createdAt).toLocaleDateString() : ''}
                    </span>
                  </div>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white mb-1.5 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors">
                    {post.title}
                  </h3>
                  <p className="text-slate-600 dark:text-slate-300 text-sm line-clamp-2 mb-3.5 leading-relaxed">
                    {post.content}
                  </p>
                  {post.tags?.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mb-3.5">
                      {post.tags.slice(0, 3).map((tag, i) => (
                        <span key={i} className="px-2 py-0.5 rounded-md text-xs bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          #{tag}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-5 text-xs text-slate-500 dark:text-slate-400 pt-3 border-t border-slate-100 dark:border-slate-800">
                    <span className="inline-flex items-center gap-1.5">
                      <Heart className="w-3.5 h-3.5 text-rose-500" />
                      {post.likes?.length || 0} Likes
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <MessageSquare className="w-3.5 h-3.5 text-indigo-500" />
                      {post.comments?.length || 0} Comments
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Eye className="w-3.5 h-3.5 text-slate-400" />
                      {post.views || 0} Views
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center py-16 text-center rounded-2xl border border-slate-200 dark:border-slate-700/50 bg-white dark:bg-slate-900 shadow-sm dark:shadow-none">
              <FileText className="w-12 h-12 text-slate-300 dark:text-slate-600 mb-4" />
              <p className="text-slate-700 dark:text-slate-400 text-lg font-semibold">No Posts Yet</p>
              <p className="text-slate-500 text-sm mt-1">{targetUser.name} hasn&apos;t shared any forum posts yet.</p>
            </div>
          )}
        </motion.div>
      )}

      {/* ── DevPulse Tab ── */}
      {activeTab === 'devpulse' && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-5">
          {!hasDevProfile ? (
            <div className="flex flex-col items-center justify-center py-16 text-center rounded-2xl border border-slate-200 dark:border-slate-700/50 bg-white dark:bg-slate-900 shadow-sm dark:shadow-none">
              <Activity className="w-12 h-12 text-slate-300 dark:text-slate-600 mb-4" />
              <p className="text-slate-700 dark:text-slate-400 text-lg font-semibold">No DevPulse data yet</p>
              <p className="text-slate-500 text-sm mt-1">{targetUser.name} hasn&apos;t linked any coding profiles.</p>
            </div>
          ) : (
            <>
              {/* Score Banner */}
              <div
                className="rounded-3xl p-6 flex flex-col sm:flex-row items-center gap-6 border border-slate-200 dark:border-slate-700/50 bg-white dark:bg-slate-900 shadow-sm dark:shadow-none"
              >
                <ScoreRing score={alumnexScore} isDark={isDark} />
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <Zap className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />
                    <span className="text-xs font-bold tracking-widest text-indigo-500 dark:text-indigo-400 uppercase">Alumnex Score</span>
                  </div>
                  <p className="text-3xl font-black text-slate-900 dark:text-white">{alumnexScore} <span className="text-base text-slate-500 dark:text-slate-400 font-medium">/ 1000</span></p>
                  <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 flex items-center gap-1"><Target className="w-3 h-3" /> Based on problems solved, repos &amp; badges</p>
                </div>
              </div>

              {/* Platform chips */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <PlatformChip icon={GitCommit} label="GitHub Repos" value={stats?.github?.publicRepos} sub={`${stats?.github?.followers ?? 0} followers`} color="#64748b" url={getPlatformUrl(stats, usernames, 'github')} />
                <PlatformChip icon={Code} label="LeetCode Solved" value={stats?.leetcode?.totalSolved} sub={`Rank #${stats?.leetcode?.ranking?.toLocaleString() ?? '—'}`} color="#f59e0b" url={getPlatformUrl(stats, usernames, 'leetcode')} />
                <PlatformChip icon={Trophy} label="HackerRank Badges" value={stats?.hackerrank?.badgesCount} sub={`Level ${stats?.hackerrank?.level ?? 1}`} color="#22c55e" url={getPlatformUrl(stats, usernames, 'hackerrank')} />
                <PlatformChip icon={TrendingUp} label="GFG Coding Score" value={stats?.gfg?.codingScore} sub={`${stats?.gfg?.problemsSolved ?? 0} problems`} color="#10b981" url={getPlatformUrl(stats, usernames, 'gfg')} />
              </div>

              {/* Charts */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="rounded-2xl p-5 border border-slate-200 dark:border-slate-700/50 bg-white dark:bg-slate-900 shadow-sm dark:shadow-none">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-1">Skill Radar</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">Normalized performance</p>
                  <div style={{ height: 220 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <RadarChart cx="50%" cy="50%" outerRadius="70%" data={radarData}>
                        <PolarGrid stroke={isDark ? '#1e293b' : '#cbd5e1'} />
                        <PolarAngleAxis dataKey="subject" tick={{ fill: isDark ? '#94a3b8' : '#475569', fontSize: 10 }} />
                        <PolarRadiusAxis angle={30} domain={[0, 100]} tick={false} axisLine={false} />
                        <Radar name="Skills" dataKey="A" stroke="#6366f1" fill="#6366f1" fillOpacity={0.3} strokeWidth={2} />
                      </RadarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
                <div className="rounded-2xl p-5 border border-slate-200 dark:border-slate-700/50 bg-white dark:bg-slate-900 shadow-sm dark:shadow-none">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-1">Activity Trend</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">Problems &amp; Commits over time</p>
                  <div style={{ height: 220 }}>
                    {lcBar.length > 0 ? (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={lcBar} barCategoryGap="35%">
                          <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#1e293b' : '#e2e8f0'} />
                          <XAxis dataKey="name" tick={{ fill: isDark ? '#94a3b8' : '#475569', fontSize: 11 }} axisLine={false} tickLine={false} />
                          <YAxis tick={{ fill: isDark ? '#94a3b8' : '#475569', fontSize: 10 }} axisLine={false} tickLine={false} />
                          <RechartsTooltip
                            contentStyle={{
                              background: isDark ? '#1e293b' : '#ffffff',
                              border: isDark ? '1px solid #334155' : '1px solid #e2e8f0',
                              borderRadius: '10px',
                              color: isDark ? '#ffffff' : '#0f172a',
                              boxShadow: '0 10px 25px -5px rgba(15, 23, 42, 0.12)',
                            }}
                            cursor={{ fill: isDark ? 'rgba(30, 41, 59, 0.6)' : 'rgba(241, 245, 249, 0.8)' }}
                          />
                          <Bar dataKey="value" radius={[6, 6, 0, 0]}>
                            {lcBar.map((e, i) => <Cell key={i} fill={e.fill} />)}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    ) : (
                      <div className="flex flex-col items-center justify-center h-full text-slate-400 dark:text-slate-600">
                        <Code className="w-8 h-8 mb-2" />
                        <p className="text-sm">No LeetCode data</p>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </motion.div>
      )}

      {/* ── Projects Tab ── */}
      {activeTab === 'projects' && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-5">
          {projectsLoading ? (
            <div className="flex justify-center py-12"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-500"></div></div>
          ) : projectsData?.projects?.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {projectsData.projects.map(project => (
                <div key={project._id} className="rounded-2xl p-5 border border-slate-200 dark:border-slate-700/50 bg-white dark:bg-slate-900 shadow-sm dark:shadow-none flex flex-col h-full">
                  <div className="flex justify-between items-start mb-3">
                    <h3 className="text-lg font-bold text-slate-900 dark:text-white line-clamp-1">{project.title}</h3>
                    <div className="flex space-x-2">
                      {getSafeExternalUrl(project.githubLink) && <a href={getSafeExternalUrl(project.githubLink)} target="_blank" rel="noopener noreferrer" className="text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white transition-colors"><Code className="w-4 h-4"/></a>}
                      {getSafeExternalUrl(project.liveLink) && <a href={getSafeExternalUrl(project.liveLink)} target="_blank" rel="noopener noreferrer" className="text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white transition-colors"><ExternalLink className="w-4 h-4"/></a>}
                    </div>
                  </div>
                  <p className="text-slate-600 dark:text-slate-400 text-sm mb-4 line-clamp-3 flex-1">{project.description}</p>
                  <div className="flex flex-wrap gap-2">
                    {project.tags?.slice(0, 3).map((tag, i) => (
                      <span key={i} className="px-2 py-1 bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 text-xs font-medium rounded-lg border border-indigo-200 dark:border-indigo-500/20">{tag}</span>
                    ))}
                    {project.tags?.length > 3 && <span className="px-2 py-1 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 text-xs font-medium rounded-lg">+{project.tags.length - 3}</span>}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center py-16 text-center rounded-2xl border border-slate-200 dark:border-slate-700/50 bg-white dark:bg-slate-900 shadow-sm dark:shadow-none">
              <FolderGit2 className="w-12 h-12 text-slate-300 dark:text-slate-600 mb-4" />
              <p className="text-slate-700 dark:text-slate-400 text-lg font-semibold">No Projects</p>
              <p className="text-slate-500 text-sm mt-1">{targetUser.name} hasn&apos;t added any projects yet.</p>
            </div>
          )}
        </motion.div>
      )}

      {/* ── Network Tab ── */}
      {activeTab === 'network' && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="grid grid-cols-2 gap-3 sm:gap-6">
          {[
            { label: 'Followers', data: connData?.data?.followers },
            { label: 'Following', data: connData?.data?.following },
          ].map(({ label, data }) => (
            <div key={label} className="rounded-2xl p-5 border border-slate-200 dark:border-slate-700/50 bg-white dark:bg-slate-900 shadow-sm dark:shadow-none">
              <h3 className="text-sm font-bold text-slate-600 dark:text-slate-400 uppercase tracking-widest mb-4 flex items-center gap-2">
                <Users className="w-4 h-4" />{label} ({data?.length ?? 0})
              </h3>
              <div className="space-y-3 max-h-72 overflow-y-auto">
                {(!data || data.length === 0) ? (
                  <p className="text-slate-400 dark:text-slate-500 text-sm italic">None yet</p>
                ) : data.map(u => (
                  <div
                    key={u._id}
                    onClick={() => navigate(`/users/${u._id}`)}
                    className="flex items-center gap-3 p-3 rounded-xl hover:bg-slate-50 dark:hover:bg-white/5 cursor-pointer transition-colors"
                  >
                    {u.photo && u.photo !== 'default-avatar.png' ? (
                      <img loading="lazy" src={u.photo} alt={u.name} className="w-9 h-9 rounded-full object-cover flex-shrink-0" />
                    ) : (
                      <DefaultAvatar className="w-9 h-9 flex-shrink-0" />
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{u.name}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 capitalize truncate">{u.role}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </motion.div>
      )}
      </>
      )}

      {/* ── Block Confirmation Modal ── */}
      <BlockUserModal
        isOpen={showBlockModal}
        targetUser={targetUser}
        isLoading={blockMutation.isLoading}
        onClose={() => setShowBlockModal(false)}
        onConfirm={() => blockMutation.mutate()}
      />

      {/* ── Report Modal ── */}
      <AnimatePresence>
        {showReportModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-md shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden"
            >
              <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center">
                <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <AlertTriangle className="w-5 h-5 text-red-500" /> Report User
                </h2>
                <button onClick={() => setShowReportModal(false)} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-300">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <form onSubmit={handleReportSubmit} className="p-6 space-y-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Reason</label>
                  <select 
                    value={reportReason} 
                    onChange={e => setReportReason(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-red-500 text-slate-900 dark:text-white"
                  >
                    <option value="">Select a reason</option>
                    <option value="spam">Spam or Unsolicited Promotion</option>
                    <option value="harassment">Harassment or Hate Speech</option>
                    <option value="fake_profile">Fake Profile or Impersonation</option>
                    <option value="inappropriate">Inappropriate Content</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Details (Optional)</label>
                  <textarea 
                    value={reportDetails}
                    onChange={e => setReportDetails(e.target.value)}
                    rows="3"
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-red-500 text-slate-900 dark:text-white"
                    placeholder="Provide more details about why you are reporting this user..."
                  ></textarea>
                </div>
                <div className="pt-2 flex justify-end gap-3">
                  <button type="button" onClick={() => setShowReportModal(false)} className="px-4 py-2 text-slate-600 dark:text-slate-400 font-medium hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors">
                    Cancel
                  </button>
                  <button type="submit" disabled={reportUserMutation.isLoading} className="px-4 py-2 bg-red-500 text-white font-medium rounded-xl hover:bg-red-600 transition-colors disabled:opacity-50 flex items-center gap-2">
                    {reportUserMutation.isLoading ? 'Submitting...' : 'Submit Report'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

    </div>
  );
};

export default UserProfile;
