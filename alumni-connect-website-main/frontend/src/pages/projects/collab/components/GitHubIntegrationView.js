import React, { useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useQuery, useQueryClient } from 'react-query';
import {
  GitBranch,
  GitCommit,
  GitPullRequest,
  CircleDot,
  Tag,
  PlayCircle,
  Users,
  RefreshCw,
  Plus,
  ExternalLink,
  Trash2,
  Lock,
  Globe,
  Search,
  CheckCircle2,
  AlertCircle,
  X,
  Unlink
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useConfirm } from '../../../../contexts/ConfirmContext';
import { workspaceApi } from '../services/workspaceApi';

const fmtTime = (d) => (d ? new Date(d).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'Never');

const TABS = [
  { id: 'commit', label: 'Commits', icon: GitCommit },
  { id: 'issue', label: 'Issues', icon: CircleDot },
  { id: 'pull_request', label: 'Pull Requests', icon: GitPullRequest },
  { id: 'release', label: 'Releases', icon: Tag },
  { id: 'workflow_run', label: 'Actions', icon: PlayCircle },
  { id: 'contributors', label: 'Contributors', icon: Users }
];

const GitHubIntegrationView = ({ projectKey }) => {
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const location = useLocation();

  const [tab, setTab] = useState('commit');
  const [search, setSearch] = useState('');
  const [selectedRepoId, setSelectedRepoId] = useState('');
  const [syncingId, setSyncingId] = useState(null);

  const [pickerOpen, setPickerOpen] = useState(false);
  const [repoSearch, setRepoSearch] = useState('');
  const [repoVisibility, setRepoVisibility] = useState('all');
  const [repoPage, setRepoPage] = useState(1);
  const [connecting, setConnecting] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const gh = params.get('github');
    if (gh === 'connected') {
      toast.success('GitHub account connected successfully.');
      queryClient.invalidateQueries(['github-status']);
    } else if (gh === 'error') {
      toast.error(`GitHub connection failed: ${params.get('reason') || 'authorization denied'}`);
    }
  }, [location.search, queryClient]);

  const statusQuery = useQuery(['github-status'], () => workspaceApi.getGitHubStatus(), { staleTime: 15000 });
  const connectedReposQuery = useQuery(
    ['github-project-repos', projectKey],
    () => workspaceApi.listProjectGitHubRepos(projectKey),
    { staleTime: 10000 }
  );
  const activityQuery = useQuery(
    ['github-project-activity', projectKey, tab, selectedRepoId, search],
    () => workspaceApi.getProjectGitHubActivity(projectKey, {
      objectType: tab === 'contributors' ? 'commit' : tab,
      repoId: selectedRepoId,
      search
    }),
    { staleTime: 10000 }
  );
  const discoverQuery = useQuery(
    ['github-discover-repos', repoSearch, repoVisibility, repoPage, pickerOpen],
    () => workspaceApi.listGitHubRepos({ search: repoSearch, visibility: repoVisibility, page: repoPage, perPage: 100 }),
    { enabled: Boolean(pickerOpen && statusQuery.data?.connected), staleTime: 15000 }
  );

  const status = statusQuery.data || {};
  const connectedRepos = connectedReposQuery.data?.repositories || [];
  const activityItems = activityQuery.data?.items || [];
  const contributors = activityQuery.data?.contributors || [];
  const discoveredRepos = discoverQuery.data?.repositories || [];
  const connectedIds = new Set(connectedRepos.map(r => r.githubRepoId));

  const refreshAll = () => {
    queryClient.invalidateQueries(['github-status']);
    queryClient.invalidateQueries(['github-project-repos', projectKey]);
    queryClient.invalidateQueries(['github-project-activity', projectKey]);
  };

  const handleConnectGitHub = async () => {
    try {
      const res = await workspaceApi.startGitHubOAuth(projectKey);
      if (res.authorizationUrl) {
        window.location.assign(res.authorizationUrl);
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Unable to start GitHub authorization.');
    }
  };

  const handleDisconnectGitHub = async () => {
    const ok = await confirm({
      title: 'Disconnect GitHub Account',
      description: 'Revoke stored credentials for your GitHub account? Already-synced historical snapshots remain visible.',
      confirmLabel: 'Disconnect',
      variant: 'danger'
    });
    if (!ok) return;
    try {
      await workspaceApi.disconnectGitHub();
      toast.success('GitHub account disconnected.');
      refreshAll();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Unable to disconnect GitHub.');
    }
  };

  const handleConnectRepo = async (repo) => {
    setConnecting(true);
    try {
      const res = await workspaceApi.connectProjectGitHubRepo(projectKey, { owner: repo.owner, name: repo.name });
      const s = res.initialSync;
      if (s && !s.error) {
        toast.success(`Connected ${repo.fullName} — synced ${s.commits || 0} commits, ${s.issues || 0} issues, ${s.pullRequests || 0} PRs, ${s.releases || 0} releases, ${s.workflows || 0} runs, ${s.contributors || 0} contributors.`);
      } else if (s?.error) {
        toast.success(`Connected ${repo.fullName}. Initial sync warning: ${s.error}`);
      } else {
        toast.success(`Connected ${repo.fullName}.`);
      }
      refreshAll();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Unable to connect repository.');
    } finally {
      setConnecting(false);
    }
  };

  const handleSyncAll = async () => {
    if (connectedRepos.length === 0) return;
    setSyncingId('ALL');
    try {
      for (const repo of connectedRepos) {
        await workspaceApi.syncProjectGitHubRepo(projectKey, repo._id);
      }
      toast.success(`Synced ${connectedRepos.length} connected repositor${connectedRepos.length === 1 ? 'y' : 'ies'}.`);
      refreshAll();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Synchronization failed.');
    } finally {
      setSyncingId(null);
    }
  };

  const handleDisconnectRepo = async (repo) => {
    const ok = await confirm({
      title: 'Disconnect Repository',
      description: `Disconnect ${repo.fullName} from project ${projectKey}?`,
      confirmLabel: 'Disconnect',
      variant: 'danger'
    });
    if (!ok) return;
    try {
      await workspaceApi.disconnectProjectGitHubRepo(projectKey, repo._id);
      toast.success(`Disconnected ${repo.fullName}.`);
      if (selectedRepoId === repo._id) setSelectedRepoId('');
      refreshAll();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Unable to disconnect repository.');
    }
  };

  const handleSyncRepo = async (repo) => {
    setSyncingId(repo._id);
    try {
      const res = await workspaceApi.syncProjectGitHubRepo(projectKey, repo._id);
      const s = res.synced || {};
      toast.success(`Synced ${repo.fullName}: ${s.commits || 0} commits, ${s.issues || 0} issues, ${s.pullRequests || 0} PRs, ${s.releases || 0} releases, ${s.workflows || 0} runs, ${s.contributors || 0} contributors.`);
      refreshAll();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Synchronization failed.');
    } finally {
      setSyncingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <GitBranch className="w-5 h-5 text-primary-600" />
            GitHub Integration
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Connect your GitHub account, choose repositories, and view live commits, issues, pull requests, releases, and build activity.
          </p>
        </div>
        {status.connected && (
          <div className="flex items-center gap-2 shrink-0">
            {connectedRepos.length > 0 && (
              <button
                type="button"
                disabled={syncingId !== null}
                onClick={handleSyncAll}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingId === 'ALL' ? 'animate-spin' : ''}`} />
                {syncingId === 'ALL' ? 'Syncing...' : 'Sync Now'}
              </button>
            )}
            <button
              type="button"
              onClick={() => { setRepoPage(1); setPickerOpen(true); }}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-xs font-semibold"
            >
              <Plus className="w-4 h-4" /> Connect Repository
            </button>
          </div>
        )}
      </div>

      {/* OAuth Connection Card */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        {statusQuery.isLoading ? (
          <div className="h-14 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
        ) : statusQuery.isError && !statusQuery.data ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2 text-xs text-red-700 dark:text-red-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                {statusQuery.error?.response?.data?.message || 'Unable to check GitHub connection status right now. Please try again.'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => statusQuery.refetch()}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Retry
            </button>
          </div>
        ) : status.connected ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              {status.connection?.avatarUrl && (
                <img src={status.connection.avatarUrl} alt={status.connection.githubLogin} className="w-10 h-10 rounded-full border border-slate-200 dark:border-slate-700" />
              )}
              <div>
                <div className="flex items-center gap-2">
                  <a href={status.connection?.profileUrl} target="_blank" rel="noreferrer" className="text-sm font-bold text-slate-900 dark:text-slate-100 hover:underline flex items-center gap-1">
                    @{status.connection?.githubLogin} <ExternalLink className="w-3 h-3" />
                  </a>
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                    <CheckCircle2 className="w-3 h-3" /> Connected
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Account active · Connected {fmtTime(status.connection?.connectedAt)}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleDisconnectGitHub}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 text-xs font-semibold"
              >
                <Unlink className="w-3.5 h-3.5" /> Disconnect
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-sm font-bold text-slate-900 dark:text-slate-100">Connect your GitHub account</div>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xl">
                Sign in with your GitHub account and choose which repositories to link with this project. Private repositories are never imported unless you select them, and your connection is stored securely.
              </p>
              {statusQuery.isSuccess && status.oauthConfigured === false && (
                <div className="inline-flex items-center gap-1.5 text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 px-2.5 py-1 rounded-lg mt-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  GitHub sign-in has not been enabled by your site administrator yet.
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={handleConnectGitHub}
              disabled={statusQuery.isSuccess && status.oauthConfigured === false}
              className="inline-flex items-center gap-2 h-9 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold shrink-0"
            >
              <GitBranch className="w-4 h-4" /> Connect GitHub
            </button>
          </div>
        )}
      </div>

      {/* Connected Repositories */}
      <div className="space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
          Connected Repositories ({connectedRepos.length})
        </h2>
        {connectedReposQuery.isError ? (
          <div className="rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-900/20 p-4 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-2">
            <span>{connectedReposQuery.error?.response?.data?.message || 'Unable to load connected repositories.'}</span>
            <button type="button" onClick={() => connectedReposQuery.refetch()} className="underline font-semibold shrink-0">Retry</button>
          </div>
        ) : connectedRepos.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center text-xs text-slate-500">
            No repositories connected to <strong>{projectKey}</strong> yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {connectedRepos.map((repo) => (
              <div key={repo._id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <a href={repo.htmlUrl} target="_blank" rel="noreferrer" className="text-sm font-bold text-slate-900 dark:text-slate-100 hover:underline flex items-center gap-1.5 truncate">
                      {repo.isPrivate ? <Lock className="w-3.5 h-3.5 text-amber-500 shrink-0" /> : <Globe className="w-3.5 h-3.5 text-emerald-500 shrink-0" />}
                      <span className="truncate">{repo.fullName}</span>
                    </a>
                    {repo.description && <p className="text-xs text-slate-500 mt-0.5 line-clamp-2">{repo.description}</p>}
                  </div>
                  <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full shrink-0 ${
                    repo.syncStatus === 'synced' ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300' :
                    repo.syncStatus === 'error' ? 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300' :
                    'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                  }`}>
                    {repo.syncStatus}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                  {repo.language && <span>{repo.language}</span>}
                  <span>Branch: <strong>{repo.defaultBranch}</strong></span>
                  <span>{repo.openIssuesCount} open issues</span>
                  <span>Last sync: {fmtTime(repo.lastSyncedAt)}</span>
                </div>
                {repo.lastSyncError && (
                  <p className="text-[11px] text-red-600 dark:text-red-400">{repo.lastSyncError}</p>
                )}
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={syncingId === repo._id}
                    onClick={() => handleSyncRepo(repo)}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-primary-50 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300 hover:bg-primary-100 text-xs font-semibold disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncingId === repo._id ? 'animate-spin' : ''}`} />
                    {syncingId === repo._id ? 'Syncing...' : 'Sync Now'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDisconnectRepo(repo)}
                    aria-label={`Disconnect ${repo.fullName}`}
                    className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 text-xs"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Activity Tabs */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
          <div className="flex flex-wrap gap-1">
            {TABS.map(t => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    tab === t.id
                      ? 'bg-primary-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" /> {t.label}
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-2">
            {connectedRepos.length > 1 && (
              <select
                value={selectedRepoId}
                onChange={(e) => setSelectedRepoId(e.target.value)}
                aria-label="Filter by repository"
                className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              >
                <option value="">All repos</option>
                {connectedRepos.map(r => <option key={r._id} value={r._id}>{r.fullName}</option>)}
              </select>
            )}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search..."
                className="h-8 pl-8 pr-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              />
            </div>
          </div>
        </div>

        {activityQuery.isError ? (
          <div className="rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-900/20 p-4 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-2">
            <span>{activityQuery.error?.response?.data?.message || 'Unable to load GitHub activity.'}</span>
            <button type="button" onClick={() => activityQuery.refetch()} className="underline font-semibold shrink-0">Retry</button>
          </div>
        ) : tab === 'contributors' ? (
          contributors.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">No contributors synced yet. Click Sync Now to refresh.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {contributors.map(c => (
                <div key={c.login} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 flex items-center gap-3">
                  {c.avatarUrl ? (
                    <img src={c.avatarUrl} alt={c.login} className="w-9 h-9 rounded-full" />
                  ) : (
                    <div className="w-9 h-9 rounded-full bg-slate-200 dark:bg-slate-700 flex items-center justify-center text-xs font-bold">{c.login[0]}</div>
                  )}
                  <div className="min-w-0">
                    {c.htmlUrl ? (
                      <a href={c.htmlUrl} target="_blank" rel="noreferrer" className="text-xs font-bold truncate hover:underline block">{c.login}</a>
                    ) : (
                      <div className="text-xs font-bold truncate">{c.login}</div>
                    )}
                    <div className="text-[11px] text-slate-500">{c.commits} contribution{c.commits === 1 ? '' : 's'}</div>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : activityItems.length === 0 ? (
          <p className="text-xs text-slate-500 py-6 text-center">No synchronized {tab.replace('_', ' ')} items yet.</p>
        ) : (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
            {activityItems.map(item => (
              <div key={item._id} className="p-3.5 flex items-start justify-between gap-3 text-xs">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    {item.githubNumber ? <span className="font-mono text-primary-600">#{item.githubNumber}</span> : null}
                    {item.commitSha ? <span className="font-mono text-slate-400">{item.commitSha.slice(0, 7)}</span> : null}
                    <a href={item.htmlUrl} target="_blank" rel="noreferrer" className="font-semibold text-slate-900 dark:text-slate-100 hover:underline truncate">
                      {item.title}
                    </a>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {item.repo?.fullName} · {item.authorLogin}{item.branch ? ` · ${item.branch}` : ''} · {fmtTime(item.eventTimestamp)}
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold uppercase shrink-0">
                  {item.state}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Repository Picker Modal */}
      {pickerOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" className="w-full max-w-2xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-5 space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Select Repositories to Connect</h3>
              <button type="button" onClick={() => setPickerOpen(false)} aria-label="Close"><X className="w-4 h-4" /></button>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={repoSearch}
                onChange={(e) => { setRepoSearch(e.target.value); setRepoPage(1); }}
                placeholder="Search repositories (e.g. SrimanKumarV/FSD)..."
                className="flex-1 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              />
              <select
                value={repoVisibility}
                onChange={(e) => { setRepoVisibility(e.target.value); setRepoPage(1); }}
                aria-label="Filter visibility"
                className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              >
                <option value="all">All</option>
                <option value="public">Public</option>
                <option value="private">Private</option>
              </select>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl">
              {discoverQuery.isLoading ? (
                <p className="p-6 text-center text-xs text-slate-500">Loading accessible repositories...</p>
              ) : discoverQuery.isError ? (
                <div className="p-6 text-center space-y-2">
                  <p className="text-xs text-red-600 dark:text-red-400">
                    {discoverQuery.error?.response?.data?.message || 'Unable to load GitHub repositories. Please reconnect or retry.'}
                  </p>
                  <button type="button" onClick={() => discoverQuery.refetch()} className="h-8 px-3 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-semibold">
                    Retry
                  </button>
                </div>
              ) : discoveredRepos.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-500">No matching repositories found.</p>
              ) : (
                discoveredRepos.map(r => {
                  const already = connectedIds.has(r.githubRepoId);
                  return (
                    <div key={r.githubRepoId} className="p-3 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <div className="font-semibold flex items-center gap-1.5">
                          {r.isPrivate ? <Lock className="w-3 h-3 text-amber-500" /> : <Globe className="w-3 h-3 text-emerald-500" />}
                          {r.fullName}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">{r.description || 'No description'}</div>
                      </div>
                      <button
                        type="button"
                        disabled={already || connecting}
                        onClick={() => handleConnectRepo(r)}
                        className="h-8 px-3 rounded-lg bg-primary-600 hover:bg-primary-700 disabled:bg-slate-200 dark:disabled:bg-slate-700 disabled:text-slate-500 text-white font-semibold shrink-0"
                      >
                        {already ? 'Connected' : connecting ? 'Connecting...' : 'Connect'}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
            {(repoPage > 1 || discoverQuery.data?.hasMore) && (
              <div className="flex items-center justify-between text-xs pt-1">
                <button
                  type="button"
                  disabled={repoPage <= 1 || discoverQuery.isFetching}
                  onClick={() => setRepoPage(p => Math.max(1, p - 1))}
                  className="h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-40"
                >
                  Previous
                </button>
                <span className="text-slate-500">Page {repoPage}</span>
                <button
                  type="button"
                  disabled={!discoverQuery.data?.hasMore || discoverQuery.isFetching}
                  onClick={() => setRepoPage(p => p + 1)}
                  className="h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default GitHubIntegrationView;
