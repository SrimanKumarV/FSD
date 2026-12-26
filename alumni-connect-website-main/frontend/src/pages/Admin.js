import React, { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from 'react-query';
import { useConfirm } from '../contexts/ConfirmContext';
import notify from '../utils/notify';
import { motion, AnimatePresence } from 'framer-motion';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer, PieChart, Pie, Cell, BarChart, Bar, Legend } from 'recharts';
import { 
  Users, 
  Shield, 
  Settings, 
  BarChart3, 
  Flag, 
  CheckCircle, 
  XCircle, 
  MoreVertical,
  Search,
  Filter,
  Eye,
  Edit,
  Trash2,
  Ban,
  Unlock,
  Crown,
  UserCheck,
  UserX,
  TrendingUp,
  Activity,
  Calendar,
  MessageSquare,
  Briefcase,
  Trophy,
  Clock,
  Bell,
  MessageSquarePlus,
  LifeBuoy,
  Star,
  Send,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  Mail,
  RefreshCw,
  Zap,
  ShieldAlert
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../contexts/AuthContext';
import { api } from '../utils/api';
import DefaultAvatar from '../components/DefaultAvatar';

const MandatoryTasksAdminTab = React.lazy(() => import('../components/admin/MandatoryTasksAdminTab'));
const SystemHealthAdminTab = React.lazy(() => import('../components/admin/SystemHealthAdminTab'));

const Admin = () => {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState('dashboard');
  const [selectedUser, setSelectedUser] = useState(null);
  const [showUserModal, setShowUserModal] = useState(false);
  const [suspendPrompt, setSuspendPrompt] = useState(null); // { userId, reason }
  const [userPage, setUserPage] = useState(1);
  const [filters, setFilters] = useState({
    role: '',
    status: '',
    search: ''
  });

  useEffect(() => {
    setUserPage(1);
  }, [filters.role, filters.status, filters.search]);

  // Fetch admin dashboard data
  const { data: dashboardData, isLoading: dashboardLoading } = useQuery(
    ['admin-dashboard'],
    () => api.get('/admin/dashboard').then(res => res.data),
    { enabled: !!user, staleTime: 30000 }
  );

  // Fetch admin analytics data for charts
  const { data: analyticsData, isLoading: analyticsLoading } = useQuery(
    ['admin-analytics'],
    () => api.get('/admin/analytics').then(res => res.data),
    { enabled: !!user && activeTab === 'dashboard', staleTime: 30000 }
  );

  // Fetch paginated users for User Management
  const { data: usersData, isLoading: usersLoading } = useQuery(
    ['admin-users', filters, userPage],
    () => api.get('/admin/users', {
      params: {
        role: filters.role || undefined,
        status: filters.status || undefined,
        q: filters.search || undefined,
        page: userPage,
        limit: 50
      }
    }).then(res => res.data),
    { enabled: !!user && activeTab === 'users', keepPreviousData: true, staleTime: 15000 }
  );

  // Fetch feedback for admin
  const [fbPage, setFbPage] = useState(1);
  const [fbStatus, setFbStatus] = useState('');
  const { data: feedbackData, isLoading: feedbackLoading, refetch: refetchFeedback } = useQuery(
    ['admin-feedback', fbPage, fbStatus, activeTab],
    () => api.get('/feedback', { params: { page: fbPage, status: fbStatus } }).then(res => res.data),
    { enabled: activeTab === 'feedback' && !!user }
  );

  // Fetch help desk tickets for admin
  const [hdPage, setHdPage] = useState(1);
  const [hdStatus, setHdStatus] = useState('');
  const { data: helpdeskData, isLoading: helpdeskLoading, refetch: refetchHelpdesk } = useQuery(
    ['admin-helpdesk', hdPage, hdStatus, activeTab],
    () => api.get('/helpdesk', { params: { page: hdPage, status: hdStatus } }).then(res => res.data),
    { enabled: activeTab === 'helpdesk' && !!user }
  );

  // Approve user mutation
  const approveUserMutation = useMutation(
    ({ userId, isApproved }) => api.put(`/admin/users/${userId}/approval`, { isApproved }),
    {
      onSuccess: () => {
        queryClient.invalidateQueries(['admin-users']);
        queryClient.invalidateQueries(['admin-dashboard']);
        toast.success('User approval updated successfully');
      },
      onError: (error) => {
        toast.error(error.response?.data?.message || 'Failed to update user approval');
      }
    }
  );

  // Suspend user mutation
  const suspendUserMutation = useMutation(
    ({ userId, isSuspended, reason }) => api.put(`/admin/users/${userId}/suspend`, { isSuspended, reason: reason || (isSuspended ? 'Suspended by admin' : '') }),
    {
      onSuccess: (data, variables) => {
        queryClient.invalidateQueries(['admin-users']);
        queryClient.invalidateQueries(['admin-dashboard']);
        toast.success(`User ${variables.isSuspended ? 'suspended' : 'unsuspended'} successfully`);
      },
      onError: (error) => {
        toast.error(error.response?.data?.message || 'Failed to update user suspension');
      }
    }
  );

  // Update user role mutation
  const updateUserRoleMutation = useMutation(
    ({ userId, role }) => api.put(`/admin/users/${userId}/role`, { role }),
    {
      onSuccess: () => {
        queryClient.invalidateQueries(['admin-users']);
        queryClient.invalidateQueries(['admin-dashboard']);
        toast.success('User role updated successfully');
      },
      onError: (error) => {
        toast.error(error.response?.data?.message || 'Failed to update user role');
      }
    }
  );

  const handleApproveUser = (userId, isApproved) => {
    approveUserMutation.mutate({ userId, isApproved });
  };

  const handleSuspendUser = (userId, isSuspended) => {
    if (isSuspended) {
      setSuspendPrompt({ userId, reason: '' });
      return;
    }
    suspendUserMutation.mutate({ userId, isSuspended, reason: '' });
  };

  const confirmSuspendWithReason = (e) => {
    e.preventDefault();
    if (!suspendPrompt) return;
    suspendUserMutation.mutate({
      userId: suspendPrompt.userId,
      isSuspended: true,
      reason: suspendPrompt.reason.trim(),
    });
    setSuspendPrompt(null);
  };

  const handleUpdateUserRole = (userId, role) => {
    updateUserRoleMutation.mutate({ userId, role });
  };

  const tabs = [
    { id: 'dashboard', label: 'Dashboard', icon: BarChart3 },
    { id: 'users', label: 'User Management', icon: Users },
    { id: 'health', label: 'System Health', icon: ShieldAlert },
    { id: 'feedback', label: 'Feedback', icon: MessageSquarePlus },
    { id: 'helpdesk', label: 'Help Desk', icon: LifeBuoy },
    { id: 'content', label: 'Content Moderation', icon: Flag },
    { id: 'tasks', label: 'Mandatory Tasks', icon: AlertCircle },
    { id: 'settings', label: 'System Settings', icon: Settings }
  ];

  const stats = [
    { label: 'Total Users', value: dashboardData?.stats?.totalUsers || 0, icon: Users, color: 'text-blue-500', bg: 'bg-blue-500/10' },
    { label: 'Active Users', value: dashboardData?.stats?.activeUsers ?? analyticsData?.analytics?.userGrowth?.active ?? dashboardData?.stats?.totalUsers ?? 0, icon: UserCheck, color: 'text-green-500', bg: 'bg-green-500/10' },
    { label: 'Pending Approvals', value: dashboardData?.stats?.pendingApprovals || 0, icon: Clock, color: 'text-yellow-500', bg: 'bg-yellow-500/10' },
    { label: 'Total Posts', value: dashboardData?.stats?.totalPosts ?? dashboardData?.stats?.totalForumPosts ?? 0, icon: MessageSquare, color: 'text-purple-500', bg: 'bg-purple-500/10' },
    { label: 'Active Jobs', value: dashboardData?.stats?.activeJobs || 0, icon: Briefcase, color: 'text-indigo-500', bg: 'bg-indigo-500/10' },
    { label: 'Ongoing Contests', value: dashboardData?.stats?.ongoingContests ?? dashboardData?.stats?.activeContests ?? 0, icon: Trophy, color: 'text-orange-500', bg: 'bg-orange-500/10' }
  ];

  if (dashboardLoading || (activeTab === 'dashboard' && analyticsLoading)) {
    return (
      <div className="flex items-center justify-center h-96">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary-500"></div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold text-gray-900 dark:text-white">Admin Dashboard</h1>
        <p className="mt-2 text-gray-600 dark:text-gray-400">Manage your platform and monitor system performance</p>
      </div>

      {/* Navigation Tabs */}
      <div className="border-b border-gray-200 dark:border-gray-700">
        <nav className="-mb-px flex space-x-8 overflow-x-auto">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`py-2 px-1 border-b-2 font-medium text-sm transition-colors whitespace-nowrap ${
                  activeTab === tab.id
                    ? 'border-primary-500 text-primary-600 dark:text-primary-400'
                    : 'border-transparent text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:border-gray-300 dark:hover:border-gray-600'
                }`}
              >
                <Icon className="w-5 h-5 inline mr-2" />
                {tab.label}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Tab Content */}
      <AnimatePresence mode="wait">
        <motion.div
          key={activeTab}
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -20 }}
          transition={{ duration: 0.2 }}
        >
          {activeTab === 'dashboard' && (
            <DashboardTab data={dashboardData} analyticsData={analyticsData} stats={stats} />
          )}
          {activeTab === 'users' && (
            <UsersTab
              data={usersData}
              loading={usersLoading}
              filters={filters}
              setFilters={setFilters}
              userPage={userPage}
              setUserPage={setUserPage}
              onApproveUser={handleApproveUser}
              onSuspendUser={handleSuspendUser}
              onUpdateRole={handleUpdateUserRole}
              onSelectUser={setSelectedUser}
              onShowModal={setShowUserModal}
            />
          )}
          {activeTab === 'health' && (
            <React.Suspense fallback={<div className="p-8 text-center text-sm text-gray-500">Loading System Health...</div>}>
              <SystemHealthAdminTab />
            </React.Suspense>
          )}
          {activeTab === 'feedback' && (
            <FeedbackAdminTab
              data={feedbackData}
              loading={feedbackLoading}
              page={fbPage}
              setPage={setFbPage}
              status={fbStatus}
              setStatus={setFbStatus}
              refetch={refetchFeedback}
              queryClient={queryClient}
            />
          )}
          {activeTab === 'helpdesk' && (
            <HelpDeskAdminTab
              data={helpdeskData}
              loading={helpdeskLoading}
              page={hdPage}
              setPage={setHdPage}
              status={hdStatus}
              setStatus={setHdStatus}
              refetch={refetchHelpdesk}
              queryClient={queryClient}
            />
          )}
          {activeTab === 'content' && (
            <ContentModerationTab />
          )}
          {activeTab === 'tasks' && (
            <React.Suspense fallback={<div className="p-8 text-center text-sm text-gray-500">Loading Mandatory Tasks...</div>}>
              <MandatoryTasksAdminTab />
            </React.Suspense>
          )}
          {activeTab === 'settings' && (
            <SystemSettingsTab />
          )}
        </motion.div>
      </AnimatePresence>

      {/* User Detail Modal */}
      {showUserModal && selectedUser && (
        <UserDetailModal
          user={selectedUser}
          onClose={() => {
            setShowUserModal(false);
            setSelectedUser(null);
          }}
          onApproveUser={handleApproveUser}
          onSuspendUser={handleSuspendUser}
          onUpdateRole={handleUpdateUserRole}
        />
      )}

      {/* Suspend Reason Modal */}
      {suspendPrompt && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-gray-800 rounded-2xl max-w-md w-full p-6 shadow-2xl border border-gray-200 dark:border-gray-700">
            <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-2">Suspend User Account</h3>
            <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
              Provide an optional moderation reason for suspending this user.
            </p>
            <form onSubmit={confirmSuspendWithReason} className="space-y-4">
              <textarea
                rows="3"
                aria-label="Suspension reason"
                value={suspendPrompt.reason}
                onChange={(e) => setSuspendPrompt((p) => ({ ...p, reason: e.target.value }))}
                placeholder="Reason for suspension..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-white text-sm resize-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setSuspendPrompt(null)}
                  className="px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-700 text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold"
                >
                  Suspend User
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

// Dashboard Tab Component
const DashboardTab = ({ data, analyticsData, stats }) => {
  const PIE_COLORS = ['#3B82F6', '#10B981', '#8B5CF6', '#F59E0B'];
  
  // Format content growth data for pie chart
  const contentData = [
    { name: 'Jobs', value: analyticsData?.analytics?.contentGrowth?.jobs || 0 },
    { name: 'Events', value: analyticsData?.analytics?.contentGrowth?.events || 0 },
    { name: 'Posts', value: analyticsData?.analytics?.contentGrowth?.posts || 0 },
    { name: 'Contests', value: analyticsData?.analytics?.contentGrowth?.contests || 0 },
  ].filter(item => item.value > 0);

  // Fallback if no new content
  if (contentData.length === 0) {
    contentData.push({ name: 'No New Content', value: 1 });
  }

  const userGrowthData = analyticsData?.analytics?.userGrowthSeries || [];

  return (
    <div className="space-y-6">
      {/* Dynamic Stats Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {stats.map((stat, index) => {
          const Icon = stat.icon;
          return (
            <motion.div
              key={stat.label}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: index * 0.1 }}
              whileHover={{ y: -5, scale: 1.02 }}
              className="glass-card rounded-2xl p-6 relative overflow-hidden group border border-white/20 dark:border-gray-700/50"
            >
              <div className="absolute top-0 right-0 w-32 h-32 bg-gradient-to-br from-white/40 to-transparent dark:from-white/5 rounded-full blur-2xl -translate-y-1/2 translate-x-1/2 group-hover:scale-150 transition-transform duration-500"></div>
              <div className="relative z-10 flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-gray-600 dark:text-gray-400">{stat.label}</p>
                  <p className="text-3xl font-bold text-gray-900 dark:text-white mt-1">{stat.value.toLocaleString()}</p>
                </div>
                <div className={`p-4 rounded-xl ${stat.bg} shadow-inner`}>
                  <Icon className={`w-7 h-7 ${stat.color}`} />
                </div>
              </div>
            </motion.div>
          );
        })}
      </div>

      {/* Analytics Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* User Growth Area Chart */}
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: 0.2 }}
          className="bg-white dark:bg-gray-800 rounded-2xl shadow-lg border border-gray-100 dark:border-gray-700 p-6"
        >
          <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-6">User Growth (Last 30 Days)</h3>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={userGrowthData} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="colorUsers" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.8}/>
                    <stop offset="95%" stopColor="#3B82F6" stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <XAxis dataKey="name" stroke="#9CA3AF" />
                <YAxis stroke="#9CA3AF" />
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E5E7EB" opacity={0.2} />
                <RechartsTooltip 
                  contentStyle={{ backgroundColor: '#1F2937', borderRadius: '12px', border: 'none', color: '#fff' }}
                  itemStyle={{ color: '#60A5FA' }}
                />
                <Area type="monotone" dataKey="Users" stroke="#3B82F6" strokeWidth={3} fillOpacity={1} fill="url(#colorUsers)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </motion.div>

        {/* Content Distribution Pie Chart */}
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: 0.3 }}
          className="bg-white dark:bg-gray-800 rounded-2xl shadow-lg border border-gray-100 dark:border-gray-700 p-6 flex flex-col"
        >
          <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-2">New Content Distribution</h3>
          <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">Breakdown of platform activity (Last 30 days)</p>
          <div className="h-64 flex-1">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={contentData}
                  cx="50%"
                  cy="50%"
                  innerRadius={60}
                  outerRadius={90}
                  paddingAngle={5}
                  dataKey="value"
                  stroke="none"
                >
                  {contentData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={PIE_COLORS[index % PIE_COLORS.length]} />
                  ))}
                </Pie>
                <RechartsTooltip 
                  contentStyle={{ backgroundColor: '#1F2937', borderRadius: '12px', border: 'none', color: '#fff' }}
                />
                <Legend verticalAlign="bottom" height={36} iconType="circle" />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </motion.div>
      </div>

      {/* Engagement & Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Engagement Stats */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.4 }}
          className="bg-gradient-to-br from-primary-600 to-indigo-700 rounded-2xl p-6 text-white shadow-lg relative overflow-hidden"
        >
          <div className="absolute top-0 right-0 w-64 h-64 bg-white/10 rounded-full blur-3xl -translate-y-1/2 translate-x-1/3"></div>
          <div className="relative z-10">
            <h3 className="text-lg font-bold mb-6 flex items-center"><Activity className="w-5 h-5 mr-2"/> Engagement Overview</h3>
            <div className="space-y-6">
              <div className="bg-white/10 backdrop-blur-md rounded-xl p-4 border border-white/20">
                <p className="text-primary-100 text-sm">Total Network Connections</p>
                <p className="text-3xl font-bold">{analyticsData?.analytics?.engagement?.totalConnections || 0}</p>
              </div>
              <div className="bg-white/10 backdrop-blur-md rounded-xl p-4 border border-white/20">
                <p className="text-primary-100 text-sm">Active Mentorships</p>
                <p className="text-3xl font-bold">{analyticsData?.analytics?.engagement?.totalMentorships || 0}</p>
              </div>
              <div className="bg-white/10 backdrop-blur-md rounded-xl p-4 border border-white/20">
                <p className="text-primary-100 text-sm">Messages Exchanged</p>
                <p className="text-3xl font-bold">{analyticsData?.analytics?.engagement?.totalMessages || 0}</p>
              </div>
            </div>
          </div>
        </motion.div>

        {/* Recent Activity List */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.5 }}
          className="lg:col-span-2 bg-white dark:bg-gray-800 rounded-2xl shadow-lg border border-gray-100 dark:border-gray-700"
        >
          <div className="p-6 border-b border-gray-100 dark:border-gray-700 flex justify-between items-center">
            <h3 className="text-lg font-bold text-gray-900 dark:text-white">Recent System Activity</h3>
          </div>
          <div className="p-6">
            <div className="space-y-4">
              {data?.recentActivities?.users?.slice(0, 5).map((user, index) => (
                <div key={`user-${index}`} className="flex items-center space-x-4 p-3 hover:bg-gray-50 dark:hover:bg-gray-700/50 rounded-xl transition-colors">
                  <div className="w-10 h-10 rounded-full bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center flex-shrink-0">
                    <UserCheck className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-gray-900 dark:text-white truncate">New user registered: {user.name}</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400">{user.email} • {user.role}</p>
                  </div>
                  <div className="text-xs font-medium text-gray-500 dark:text-gray-500 bg-gray-100 dark:bg-gray-700 px-2 py-1 rounded-md">
                    {new Date(user.createdAt).toLocaleDateString()}
                  </div>
                </div>
              ))}
              {data?.recentActivities?.jobs?.slice(0, 5).map((job, index) => (
                <div key={`job-${index}`} className="flex items-center space-x-4 p-3 hover:bg-gray-50 dark:hover:bg-gray-700/50 rounded-xl transition-colors">
                  <div className="w-10 h-10 rounded-full bg-indigo-100 dark:bg-indigo-900/30 flex items-center justify-center flex-shrink-0">
                    <Briefcase className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-gray-900 dark:text-white truncate">New job posted: {job.title}</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400">{job.company}</p>
                  </div>
                  <div className="text-xs font-medium text-gray-500 dark:text-gray-500 bg-gray-100 dark:bg-gray-700 px-2 py-1 rounded-md">
                    {new Date(job.createdAt).toLocaleDateString()}
                  </div>
                </div>
              ))}
              
              {(!data?.recentActivities?.users?.length && !data?.recentActivities?.jobs?.length) && (
                <div className="text-center py-8 text-gray-500 dark:text-gray-400">
                  <p>No recent activity found on the platform.</p>
                </div>
              )}
            </div>
          </div>
        </motion.div>
      </div>
    </div>
  );
};

// Users Tab Component
const UsersTab = ({ data, loading, filters, setFilters, userPage, setUserPage, onApproveUser, onSuspendUser, onUpdateRole, onSelectUser, onShowModal }) => {
  const getStatusColor = (user) => {
    if (user.isSuspended) return 'bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20';
    if (user.role === 'alumni' && !user.isApproved) return 'bg-yellow-500/10 text-yellow-600 dark:text-yellow-400 border-yellow-500/20';
    return 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20';
  };

  const getStatusText = (user) => {
    if (user.isSuspended) return 'Suspended';
    if (user.role === 'alumni' && !user.isApproved) return 'Pending Approval';
    return 'Active';
  };

  const getRoleColor = (role) => {
    switch (role) {
      case 'admin': return 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20';
      case 'alumni': return 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20';
      case 'student': return 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20';
      default: return 'bg-gray-500/10 text-gray-600 dark:text-gray-400 border-gray-500/20';
    }
  };

  return (
    <div className="space-y-6">
      {/* Filters (Glassmorphism) */}
      <motion.div 
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="glass-card rounded-2xl border border-white/20 dark:border-gray-700/50 p-6"
      >
        <div className="flex flex-col lg:flex-row gap-4">
          <div className="flex-1">
            <div className="relative">
              <Search className="absolute left-4 top-1/2 transform -translate-y-1/2 text-gray-500 w-5 h-5" />
              <input
                type="text"
                placeholder="Search users by name or email..."
                value={filters.search}
                onChange={(e) => setFilters({ ...filters, search: e.target.value })}
                className="w-full pl-12 pr-4 py-3 bg-white/50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 rounded-xl focus:ring-2 focus:ring-primary-500 focus:border-transparent transition-all outline-none text-gray-900 dark:text-white"
              />
            </div>
          </div>
          <select
            value={filters.role}
            onChange={(e) => setFilters({ ...filters, role: e.target.value })}
            className="px-4 py-3 bg-white/50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 rounded-xl text-gray-700 dark:text-gray-300 focus:ring-2 focus:ring-primary-500 transition-all outline-none"
          >
            <option value="">All Roles</option>
            <option value="admin">Admin</option>
            <option value="alumni">Alumni</option>
            <option value="student">Student</option>
            <option value="college">College</option>
          </select>
          <select
            value={filters.status}
            onChange={(e) => setFilters({ ...filters, status: e.target.value })}
            className="px-4 py-3 bg-white/50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 rounded-xl text-gray-700 dark:text-gray-300 focus:ring-2 focus:ring-primary-500 transition-all outline-none"
          >
            <option value="">All Status</option>
            <option value="active">Active</option>
            <option value="pending">Pending Approval</option>
            <option value="suspended">Suspended</option>
          </select>
        </div>
      </motion.div>

      {/* Users Modern Table */}
      <motion.div 
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.1 }}
        className="glass-card rounded-2xl border border-white/20 dark:border-gray-700/50 overflow-hidden"
      >
        <div className="px-6 py-5 border-b border-gray-200/50 dark:border-gray-700/50 flex justify-between items-center bg-white/30 dark:bg-gray-800/30">
          <h3 className="text-lg font-bold text-gray-900 dark:text-white">User Directory</h3>
          <span className="text-sm font-medium text-gray-500 dark:text-gray-400">
            Showing {data?.users?.length || 0} of {data?.pagination?.total ?? (data?.users?.length || 0)} users
          </span>
        </div>
        
        {loading ? (
          <div className="p-12 flex justify-center">
            <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-primary-500"></div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200/50 dark:divide-gray-700/50">
              <thead className="bg-gray-50/50 dark:bg-gray-800/50">
                <tr>
                  <th className="px-6 py-4 text-left text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider">User</th>
                  <th className="px-6 py-4 text-left text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Role</th>
                  <th className="px-6 py-4 text-left text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Status</th>
                  <th className="px-6 py-4 text-left text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Joined</th>
                  <th className="px-6 py-4 text-right text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200/50 dark:divide-gray-700/50">
                {data?.users?.length === 0 ? (
                  <tr>
                    <td colSpan="5" className="px-6 py-12 text-center text-gray-500 dark:text-gray-400">
                      No users found matching the filters.
                    </td>
                  </tr>
                ) : data?.users?.map((user) => (
                  <tr key={user._id} className="hover:bg-white/50 dark:hover:bg-gray-800/50 transition-colors">
                    <td className="px-6 py-4 whitespace-nowrap">
                      <div className="flex items-center">
                        {user.photo && user.photo !== 'default-avatar.png' ? (
                          <img loading="lazy" src={user.photo} alt={user.name} className="w-10 h-10 rounded-xl object-cover shadow-sm border border-gray-200 dark:border-gray-700" />
                        ) : (
                          <DefaultAvatar className="w-10 h-10 flex-shrink-0" />
                        )}
                        <div className="ml-4">
                          <div className="text-sm font-bold text-gray-900 dark:text-white">{user.name}</div>
                          <div className="text-sm text-gray-500 dark:text-gray-400">{user.email}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <span className={`px-3 py-1 inline-flex text-xs leading-5 font-semibold rounded-lg border ${getRoleColor(user.role)}`}>
                        {user.role.charAt(0).toUpperCase() + user.role.slice(1)}
                      </span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <span className={`px-3 py-1 inline-flex text-xs leading-5 font-semibold rounded-lg border ${getStatusColor(user)}`}>
                        {getStatusText(user)}
                      </span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 dark:text-gray-400">
                      {new Date(user.createdAt).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium space-x-2">
                      <button
                        onClick={() => {
                          onSelectUser(user);
                          onShowModal(true);
                        }}
                        className="text-gray-500 hover:text-primary-600 dark:hover:text-primary-400 transition-colors p-2 bg-gray-100 dark:bg-gray-800 rounded-lg"
                        title="Edit User"
                      >
                        <Settings className="w-4 h-4" />
                      </button>
                      
                      {user.role === 'alumni' && !user.isApproved && (
                        <button
                          onClick={() => onApproveUser(user._id, true)}
                          className="text-emerald-500 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors p-2 bg-emerald-50 dark:bg-emerald-900/20 rounded-lg"
                          title="Approve Alumni"
                        >
                          <CheckCircle className="w-4 h-4" />
                        </button>
                      )}
                      
                      <button
                        onClick={() => onSuspendUser(user._id, !user.isSuspended)}
                        className={`${user.isSuspended ? 'text-green-500 hover:text-green-600 bg-green-50 dark:bg-green-900/20' : 'text-red-500 hover:text-red-600 bg-red-50 dark:bg-red-900/20'} transition-colors p-2 rounded-lg`}
                        title={user.isSuspended ? "Unsuspend User" : "Suspend User"}
                      >
                        {user.isSuspended ? <CheckCircle className="w-4 h-4" /> : <Ban className="w-4 h-4" />}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data?.pagination?.pages > 1 && (
          <div className="px-6 py-4 border-t border-gray-200/50 dark:border-gray-700/50 flex items-center justify-between bg-white/30 dark:bg-gray-800/30">
            <span className="text-xs font-medium text-gray-500 dark:text-gray-400">
              Page {data.pagination.current || userPage} of {data.pagination.pages}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setUserPage((p) => Math.max(1, p - 1))}
                disabled={!data.pagination.hasPrev}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-gray-200 dark:border-gray-700 disabled:opacity-40 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700"
              >
                Previous
              </button>
              <button
                type="button"
                onClick={() => setUserPage((p) => p + 1)}
                disabled={!data.pagination.hasNext}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-gray-200 dark:border-gray-700 disabled:opacity-40 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </motion.div>
    </div>
  );
};

// Content Moderation Tab Component
const ContentModerationTab = () => {
  const queryClient = useQueryClient();
  const [activeModTab, setActiveModTab] = useState('jobs');
  const [modReasonPrompt, setModReasonPrompt] = useState(null); // { type, id, action, reason }
  
  // Fetch flagged content
  const { data: moderationData, isLoading } = useQuery(
    ['admin-moderation'],
    () => api.get('/admin/moderation')
  );

  // Moderate content mutation — optimistic
  const moderateMutation = useMutation(
    ({ type, id, action, reason }) => api.put(`/admin/moderate/${type}/${id}`, { action, reason }),
    {
      onMutate: async ({ type, id }) => {
        // Cancel any outgoing refetches
        await queryClient.cancelQueries(['admin-moderation']);

        // Snapshot previous data for rollback
        const prevData = queryClient.getQueryData(['admin-moderation']);

        // Optimistically remove the item from the moderation queue
        queryClient.setQueryData(['admin-moderation'], (old) => {
          if (!old?.data) return old;
          const key = type === 'posts' ? 'posts' : type;
          return {
            ...old,
            data: {
              ...old.data,
              [key]: (old.data[key] || []).filter(item => item._id !== id)
            }
          };
        });

        return { prevData };
      },
      onSuccess: () => {
        notify.success('Moderation action applied.');
      },
      onError: (error, variables, context) => {
        // Rollback on failure
        if (context?.prevData) {
          queryClient.setQueryData(['admin-moderation'], context.prevData);
        }
        notify.fromError(error, 'Failed to apply moderation action.');
      },
      onSettled: () => {
        queryClient.invalidateQueries(['admin-moderation']);
      }
    }
  );

  const handleModerate = (type, id, action) => {
    if (action === 'reject' || action === 'warn') {
      setModReasonPrompt({ type, id, action, reason: '' });
      return;
    }
    moderateMutation.mutate({ type, id, action, reason: '' });
  };

  const confirmModerationWithReason = (e) => {
    e.preventDefault();
    if (!modReasonPrompt) return;
    moderateMutation.mutate({
      type: modReasonPrompt.type,
      id: modReasonPrompt.id,
      action: modReasonPrompt.action,
      reason: modReasonPrompt.reason.trim(),
    });
    setModReasonPrompt(null);
  };

  const modTabs = [
    { id: 'jobs', label: 'Jobs', icon: Briefcase },
    { id: 'events', label: 'Events', icon: Calendar },
    { id: 'posts', label: 'Forum Posts', icon: MessageSquare },
    { id: 'contests', label: 'Contests', icon: Trophy }
  ];

  const renderContentList = (items, type) => {
    if (!items || items.length === 0) {
      return (
        <div className="p-12 text-center text-gray-500 dark:text-gray-400">
          <Shield className="w-12 h-12 mx-auto mb-4 opacity-20" />
          <p>No flagged {type} found. Queue is clean!</p>
        </div>
      );
    }

    return (
      <div className="space-y-4">
        {items.map((item) => (
          <div key={item._id} className="p-5 border border-gray-200 dark:border-gray-700 rounded-xl hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-colors">
            <div className="flex justify-between items-start">
              <div>
                <h4 className="font-bold text-gray-900 dark:text-white">{item.title || item.content?.substring(0, 50)}</h4>
                <p className="text-sm text-gray-500 mt-1">Posted by: {item.author?.name || item.creator?.name || 'Unknown User'}</p>
                <div className="mt-2 text-sm text-gray-600 dark:text-gray-300 bg-gray-100 dark:bg-gray-900 p-3 rounded-lg">
                  {item.description || item.content}
                </div>
                {item.moderationFlags?.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {item.moderationFlags.map((flag, idx) => (
                      <span key={idx} className="px-2 py-1 bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400 text-xs font-semibold rounded-md flex items-center">
                        <Flag className="w-3 h-3 mr-1" /> {flag.reason}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex flex-col space-y-2 ml-4">
                <button
                  onClick={() => handleModerate(type, item._id, 'approve')}
                  disabled={moderateMutation.isLoading}
                  className="px-4 py-2 bg-emerald-50 text-emerald-600 dark:bg-emerald-900/20 dark:text-emerald-400 hover:bg-emerald-100 rounded-lg text-sm font-bold flex items-center justify-center transition-colors"
                >
                  <CheckCircle className="w-4 h-4 mr-1" /> Approve
                </button>
                <button
                  onClick={() => handleModerate(type, item._id, 'reject')}
                  disabled={moderateMutation.isLoading}
                  className="px-4 py-2 bg-red-50 text-red-600 dark:bg-red-900/20 dark:text-red-400 hover:bg-red-100 rounded-lg text-sm font-bold flex items-center justify-center transition-colors"
                >
                  <Ban className="w-4 h-4 mr-1" /> Reject
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <motion.div 
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="glass-card rounded-2xl border border-white/20 dark:border-gray-700/50 overflow-hidden"
      >
        <div className="p-6 border-b border-gray-200/50 dark:border-gray-700/50 bg-white/30 dark:bg-gray-800/30 flex justify-between items-center">
          <div>
            <h3 className="text-lg font-bold text-gray-900 dark:text-white flex items-center">
              <Shield className="w-5 h-5 mr-2 text-primary-500" />
              Content Moderation Queue
            </h3>
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Review flagged content reported by users or automated systems.</p>
          </div>
        </div>

        <div className="border-b border-gray-200 dark:border-gray-700 px-6">
          <nav className="-mb-px flex space-x-6 overflow-x-auto">
            {modTabs.map(tab => {
              const Icon = tab.icon;
              const isActive = activeModTab === tab.id;
              const count = moderationData?.data?.flaggedContent?.[tab.id]?.length || 0;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveModTab(tab.id)}
                  className={`py-4 px-1 inline-flex items-center text-sm font-bold border-b-2 transition-colors ${
                    isActive
                      ? 'border-primary-500 text-primary-600 dark:text-primary-400'
                      : 'border-transparent text-gray-500 hover:text-gray-700 dark:hover:text-gray-300'
                  }`}
                >
                  <Icon className="w-4 h-4 mr-2" />
                  {tab.label}
                  {count > 0 && (
                    <span className={`ml-2 px-2 py-0.5 rounded-full text-xs ${isActive ? 'bg-primary-100 text-primary-600 dark:bg-primary-900/30 dark:text-primary-400' : 'bg-gray-100 text-gray-600 dark:bg-gray-700'}`}>
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-6 bg-gray-50/50 dark:bg-gray-900/20">
          {isLoading ? (
            <div className="p-12 flex justify-center">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-500"></div>
            </div>
          ) : (
            renderContentList(moderationData?.data?.flaggedContent?.[activeModTab], activeModTab)
          )}
        </div>
      </motion.div>

      {/* Moderation Reason Modal */}
      {modReasonPrompt && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-gray-800 rounded-2xl max-w-md w-full p-6 shadow-2xl border border-gray-200 dark:border-gray-700">
            <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-2 capitalize">
              Confirm {modReasonPrompt.action}
            </h3>
            <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
              Provide a clear reason for this moderation decision.
            </p>
            <form onSubmit={confirmModerationWithReason} className="space-y-4">
              <textarea
                rows="3"
                aria-label="Moderation reason"
                value={modReasonPrompt.reason}
                onChange={(e) => setModReasonPrompt((p) => ({ ...p, reason: e.target.value }))}
                placeholder={`Reason for ${modReasonPrompt.action}...`}
                className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-white text-sm resize-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModReasonPrompt(null)}
                  className="px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-700 text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold capitalize"
                >
                  {modReasonPrompt.action}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

// System Settings Tab Component
const SystemSettingsTab = () => {
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [type, setType] = useState('announcement');
  const [recipients, setRecipients] = useState('all');
  const [specificUsers, setSpecificUsers] = useState([]);
  const [userSearch, setUserSearch] = useState('');
  const [scheduledFor, setScheduledFor] = useState('');
  const [sendEmailBroadcast, setSendEmailBroadcast] = useState(true);

  // Weekly Engagement Digest State
  const { user: currentUser } = useAuth();
  const [testEmail, setTestEmail] = useState(currentUser?.email || '');
  const [isTriggering, setIsTriggering] = useState(false);
  const [isSendingTest, setIsSendingTest] = useState(false);

  const { data: engagementData, isLoading: loadingEngagement, refetch: refetchEngagement } = useQuery(
    ['admin-engagement-stats'],
    () => api.get('/admin/engagement-stats').then(res => res.data),
    { staleTime: 30000 }
  );

  const handleSendTestEmail = async () => {
    if (!testEmail) {
      toast.error('Please enter an email address for testing');
      return;
    }
    setIsSendingTest(true);
    try {
      const res = await api.post('/admin/trigger-weekly-engagement', { testEmail });
      toast.success(res.data.message || 'Test email dispatched successfully!');
      refetchEngagement();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to send test email');
    } finally {
      setIsSendingTest(false);
    }
  };

  const handleTriggerAll = async () => {
    const eligible = engagementData?.stats?.digestSubscribers || 0;
    const ok = await confirm({
      title: 'Send Weekly Engagement Digest',
      description: `Send the weekly engagement digest now to all ${eligible} eligible subscribers via Brevo SMTP?`,
      confirmLabel: 'Send Digest Now',
      variant: 'warning',
    });
    if (!ok) {
      return;
    }
    setIsTriggering(true);
    try {
      const res = await api.post('/admin/trigger-weekly-engagement', { forceAll: true });
      notify.success(res.data.message || 'Weekly engagement digest dispatched.');
      refetchEngagement();
    } catch (err) {
      notify.fromError(err, 'Failed to trigger weekly digest.');
    } finally {
      setIsTriggering(false);
    }
  };
  
  // Debounce search value to avoid spamming the API
  const [debouncedSearch, setDebouncedSearch] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(userSearch), 300);
    return () => clearTimeout(timer);
  }, [userSearch]);

  const { data: searchResults, isLoading: searching } = useQuery(
    ['admin-users-search', debouncedSearch],
    () => api.get('/admin/users', { params: { q: debouncedSearch, limit: 10 } }).then(res => res.data),
    { enabled: recipients === 'specific' && debouncedSearch.length >= 2 }
  );

  const sendNotificationMutation = useMutation(
    (data) => api.post('/admin/notifications', data),
    {
      onSuccess: (res) => {
        toast.success(res?.data?.message || 'System notification sent successfully!');
        setTitle('');
        setContent('');
        setSpecificUsers([]);
        setUserSearch('');
        setScheduledFor('');
        queryClient.invalidateQueries(['notifications']);
      },
      onError: (error) => {
        const msg = error.response?.data?.message || 
          (error.response?.data?.errors?.length ? error.response.data.errors.map(e => e.msg).join(', ') : null) || 
          'Failed to send broadcast';
        toast.error(msg);
      }
    }
  );

  const handleSendNotification = (e) => {
    e.preventDefault();
    if (!title || !title.trim() || !content || !content.trim()) {
      toast.error('Title and content are required');
      return;
    }
    if (title.trim().length < 5) {
      toast.error('Title must be at least 5 characters');
      return;
    }
    if (content.trim().length < 10) {
      toast.error('Message body must be at least 10 characters');
      return;
    }
    if (recipients === 'specific' && specificUsers.length === 0) {
      toast.error('Please select at least one specific user');
      return;
    }
    sendNotificationMutation.mutate({ 
      title: title.trim(), 
      content: content.trim(), 
      type, 
      recipients,
      specificUsers: specificUsers.map(u => u._id),
      scheduledFor: scheduledFor ? new Date(scheduledFor).toISOString() : null,
      sendEmailBroadcast
    });
  };

  return (
    <div className="space-y-6">
      <motion.div 
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="glass-card rounded-2xl border border-white/20 dark:border-gray-700/50 p-6 relative overflow-hidden"
      >
        <div className="absolute top-0 right-0 w-64 h-64 bg-primary-500/10 rounded-full blur-3xl -translate-y-1/2 translate-x-1/3"></div>
        <div className="relative z-10">
          <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-2 flex items-center">
            <Settings className="w-6 h-6 mr-2 text-primary-500" />
            System Broadcasts
          </h3>
          <p className="text-gray-600 dark:text-gray-400 mb-8 text-sm">Send a priority notification or email broadcast to users across the platform.</p>
          
          <form onSubmit={handleSendNotification} className="space-y-6 max-w-2xl">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">Notification Type</label>
                <select
                  value={type}
                  onChange={(e) => setType(e.target.value)}
                  className="w-full px-4 py-3 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl focus:ring-2 focus:ring-primary-500 transition-all outline-none"
                >
                  <option value="announcement">Public Announcement</option>
                  <option value="maintenance">System Maintenance</option>
                  <option value="update">Feature Update</option>
                  <option value="warning">System Warning</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">Target Audience</label>
                <select
                  value={recipients}
                  onChange={(e) => setRecipients(e.target.value)}
                  className="w-full px-4 py-3 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl focus:ring-2 focus:ring-primary-500 transition-all outline-none"
                >
                  <option value="all">All Users</option>
                  <option value="alumni">Alumni Only</option>
                  <option value="students">Students Only</option>
                  <option value="specific">Specific Users</option>
                </select>
              </div>
            </div>

            {/* Specific Users Selection */}
            {recipients === 'specific' && (
              <div className="bg-white/50 dark:bg-gray-900/50 p-4 rounded-xl border border-gray-200 dark:border-gray-700">
                <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">Search Users</label>
                <div className="relative mb-4">
                  <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-500 w-4 h-4" />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Search by name or email..."
                    className="w-full pl-10 pr-4 py-2 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg focus:ring-2 focus:ring-primary-500 text-sm outline-none"
                  />
                </div>
                
                {/* Search Results */}
                {userSearch.length >= 2 && (
                  <div className="mb-4 max-h-40 overflow-y-auto space-y-1 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg p-2">
                    {searching ? (
                      <div className="text-center text-xs text-gray-500 py-2">Searching...</div>
                    ) : searchResults?.users?.length > 0 ? (
                      searchResults.users.map(u => (
                        <div key={u._id} className="flex justify-between items-center p-2 hover:bg-gray-50 dark:hover:bg-gray-700 rounded-md">
                          <span className="text-sm font-medium dark:text-gray-200">{u.name} <span className="text-xs text-gray-500">({u.email})</span></span>
                          <button
                            type="button"
                            onClick={() => {
                              if (!specificUsers.find(su => su._id === u._id)) {
                                setSpecificUsers([...specificUsers, u]);
                              }
                              setUserSearch('');
                            }}
                            className="text-primary-600 hover:text-primary-700 text-xs font-semibold px-2 py-1 bg-primary-50 dark:bg-primary-900/30 rounded"
                          >
                            Add
                          </button>
                        </div>
                      ))
                    ) : (
                      <div className="text-center text-xs text-gray-500 py-2">No users found</div>
                    )}
                  </div>
                )}

                {/* Selected Users */}
                {specificUsers.length > 0 && (
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 mb-2">Selected Users ({specificUsers.length})</label>
                    <div className="flex flex-wrap gap-2">
                      {specificUsers.map(u => (
                        <div key={u._id} className="flex items-center gap-1 bg-primary-100 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300 px-2 py-1 rounded-md text-xs font-medium">
                          {u.name}
                          <button
                            type="button"
                            onClick={() => setSpecificUsers(specificUsers.filter(su => su._id !== u._id))}
                            className="hover:text-primary-900 dark:hover:text-primary-100 ml-1"
                          >
                            ✕
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
            
            <div>
              <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">Broadcast Title</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Scheduled Maintenance Notice"
                className="w-full px-4 py-3 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl focus:ring-2 focus:ring-primary-500 transition-all outline-none"
              />
            </div>
            
            <div>
              <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">Message Body</label>
              <textarea
                value={content}
                onChange={(e) => setContent(e.target.value)}
                rows="10"
                placeholder="Type the full message here..."
                className="w-full px-4 py-3 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl focus:ring-2 focus:ring-primary-500 transition-all outline-none"
              ></textarea>
            </div>

            <div>
              <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">Schedule For (Optional)</label>
              <input
                type="datetime-local"
                value={scheduledFor}
                onChange={(e) => setScheduledFor(e.target.value)}
                className="w-full px-4 py-3 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl focus:ring-2 focus:ring-primary-500 transition-all outline-none"
              />
              <p className="text-xs text-gray-500 mt-1">Leave empty to send immediately.</p>
            </div>

            <div className="flex items-center space-x-3 bg-white/50 dark:bg-gray-800/50 p-4 rounded-xl border border-gray-200 dark:border-gray-700">
              <input
                type="checkbox"
                id="sendEmailBroadcast"
                checked={sendEmailBroadcast}
                onChange={(e) => setSendEmailBroadcast(e.target.checked)}
                className="w-4 h-4 text-primary-600 rounded border-gray-300 focus:ring-primary-500 cursor-pointer"
              />
              <label htmlFor="sendEmailBroadcast" className="text-sm font-medium text-gray-700 dark:text-gray-300 cursor-pointer select-none">
                📧 Also dispatch Email Broadcast via Brevo SMTP to all targeted user mailboxes
              </label>
            </div>
            
            <button
              type="submit"
              disabled={sendNotificationMutation.isLoading}
              className="px-6 py-3 bg-primary-600 hover:bg-primary-700 text-white font-bold rounded-xl shadow-lg shadow-primary-500/30 transition-all disabled:opacity-50 flex items-center justify-center w-full md:w-auto"
            >
              {sendNotificationMutation.isLoading ? 'Broadcasting...' : 'Send Broadcast Notification'}
            </button>
          </form>
        </div>
      </motion.div>

      {/* Weekly Engagement Digest & Brevo SMTP Automation Card */}
      <motion.div 
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="glass-card rounded-2xl border border-white/20 dark:border-gray-700/50 p-6 relative overflow-hidden"
      >
        <div className="absolute top-0 right-0 w-64 h-64 bg-indigo-500/10 rounded-full blur-3xl -translate-y-1/2 translate-x-1/3"></div>
        <div className="relative z-10 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-gray-100 dark:border-gray-800 pb-4">
            <div>
              <h3 className="text-xl font-bold text-gray-900 dark:text-white flex items-center">
                <Mail className="w-6 h-6 mr-2 text-indigo-500" />
                Weekly Engagement Digest & Brevo SMTP Keep-Alive
              </h3>
              <p className="text-gray-600 dark:text-gray-400 mt-1 text-sm">
                Automated weekly opportunity emails sent to keep users engaged and prevent Brevo SMTP key expiration.
              </p>
            </div>
            <button
              onClick={() => refetchEngagement()}
              disabled={loadingEngagement}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-lg transition-colors self-start sm:self-auto"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingEngagement ? 'animate-spin' : ''}`} />
              Refresh Stats
            </button>
          </div>

          {/* Metrics Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="bg-white/60 dark:bg-gray-900/60 p-4 rounded-xl border border-gray-200/70 dark:border-gray-700/70">
              <span className="text-xs font-semibold text-gray-500 dark:text-gray-400 block uppercase">Subscribers</span>
              <span className="text-2xl font-black text-indigo-600 dark:text-indigo-400 mt-1 block">
                {loadingEngagement ? '...' : engagementData?.stats?.digestSubscribers ?? 0}
              </span>
              <span className="text-[11px] text-gray-500 mt-0.5 block">Eligible recipients</span>
            </div>

            <div className="bg-white/60 dark:bg-gray-900/60 p-4 rounded-xl border border-amber-200/70 dark:border-amber-900/40">
              <span className="text-xs font-semibold text-amber-600 dark:text-amber-400 block uppercase">Inactive Users</span>
              <span className="text-2xl font-black text-amber-600 dark:text-amber-400 mt-1 block">
                {loadingEngagement ? '...' : engagementData?.stats?.inactiveUsers ?? 0}
              </span>
              <span className="text-[11px] text-gray-500 mt-0.5 block">Inactive for ≥ 7 days</span>
            </div>

            <div className="bg-white/60 dark:bg-gray-900/60 p-4 rounded-xl border border-emerald-200/70 dark:border-emerald-900/40">
              <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 block uppercase">Active (7d)</span>
              <span className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-1 block">
                {loadingEngagement ? '...' : Math.max(0, (engagementData?.stats?.totalUsers || 0) - (engagementData?.stats?.inactiveUsers || 0))}
              </span>
              <span className="text-[11px] text-gray-500 mt-0.5 block">Active within 7 days</span>
            </div>

            <div className="bg-white/60 dark:bg-gray-900/60 p-4 rounded-xl border border-blue-200/70 dark:border-blue-900/40">
              <span className="text-xs font-semibold text-blue-600 dark:text-blue-400 block uppercase">SMTP Status</span>
              <div className="mt-1 flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse"></span>
                <span className="text-sm font-bold text-gray-900 dark:text-white truncate">
                  {loadingEngagement ? '...' : engagementData?.stats?.emailProvider || 'Active'}
                </span>
              </div>
              <span className="text-[11px] text-gray-500 mt-0.5 block">Mondays @ 10:00 AM</span>
            </div>
          </div>

          {/* Action Row */}
          <div className="bg-gradient-to-r from-indigo-50/70 to-purple-50/70 dark:from-indigo-950/20 dark:to-purple-950/20 p-5 rounded-xl border border-indigo-100 dark:border-indigo-900/50 space-y-4">
            <h4 className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-2">
              <Zap className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              Test & Immediate Dispatch Controls
            </h4>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
              {/* Test Email */}
              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                  Send Test Preview Email To:
                </label>
                <div className="flex gap-2">
                  <input
                    type="email"
                    value={testEmail}
                    onChange={(e) => setTestEmail(e.target.value)}
                    placeholder="Enter email address..."
                    className="flex-1 px-3.5 py-2.5 text-sm bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                  <button
                    onClick={handleSendTestEmail}
                    disabled={isSendingTest}
                    className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg transition-colors disabled:opacity-50 flex items-center gap-1.5 whitespace-nowrap shadow-sm"
                  >
                    {isSendingTest ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                    Send Preview
                  </button>
                </div>
                <span className="text-[11px] text-gray-500 mt-1 block">Sends a sample of the weekly inactivity & opportunities digest.</span>
              </div>

              {/* Immediate Trigger All */}
              <div className="flex flex-col justify-end">
                <button
                  onClick={handleTriggerAll}
                  disabled={isTriggering}
                  className="w-full px-5 py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-sm font-bold rounded-lg transition-all shadow-md shadow-emerald-600/20 disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {isTriggering ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      Dispatched Digest to All Users...
                    </>
                  ) : (
                    <>
                      <Mail className="w-4 h-4" />
                      Trigger Weekly Digest to All Users Now
                    </>
                  )}
                </button>
                <span className="text-[11px] text-gray-500 mt-1 text-center block">
                  Instantly sends digest & registers fresh activity with Brevo SMTP.
                </span>
              </div>
            </div>

            {/* CLI Tip */}
            <div className="pt-2 border-t border-indigo-100/60 dark:border-indigo-900/40 text-xs text-gray-600 dark:text-gray-400 flex items-center justify-between flex-wrap gap-2">
              <span>💡 <strong>Tip for Server Sleep:</strong> If your server sleeps on free hosting, run via terminal: <code className="bg-white dark:bg-gray-900 px-1.5 py-0.5 rounded font-mono text-[11px] border border-gray-200 dark:border-gray-800">npm run send:weekly-digest</code></span>
            </div>
          </div>
        </div>
      </motion.div>
    </div>
  );
};

// User Detail Modal Component
const UserDetailModal = ({ user, onClose, onApproveUser, onSuspendUser, onUpdateRole }) => {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6">
      <motion.div 
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
        onClick={onClose}
      />
      <motion.div 
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        className="relative w-full max-w-3xl glass-card rounded-3xl overflow-hidden border border-white/20 dark:border-gray-700/50 shadow-2xl flex flex-col max-h-[90vh]"
      >
        {/* Header Background Gradient */}
        <div className="absolute top-0 left-0 right-0 h-32 bg-gradient-to-br from-primary-600 to-indigo-700 opacity-90 dark:opacity-100" />
        
        {/* Header Content */}
        <div className="relative pt-6 px-6 sm:px-8 flex justify-between items-start z-10">
          <div className="flex-1" />
          <button
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-full bg-black/20 hover:bg-black/40 text-white transition-colors backdrop-blur-md"
          >
            <XCircle className="w-5 h-5" />
          </button>
        </div>

        <div className="relative px-6 sm:px-8 pb-6 sm:pb-8 flex-1 overflow-y-auto z-10">
          {/* User Profile Header */}
          <div className="flex flex-col sm:flex-row items-center sm:items-end gap-6 -mt-10 sm:-mt-12 mb-8">
            <div className="relative">
              {user.photo && user.photo !== 'default-avatar.png' ? (
                <img src={user.photo} alt={user.name} className="w-28 h-28 sm:w-32 sm:h-32 rounded-2xl object-cover border-4 border-white dark:border-gray-800 shadow-xl" loading="lazy" />
              ) : (
                <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-2xl border-4 border-white dark:border-gray-800 shadow-xl bg-gray-100 dark:bg-gray-700 flex items-center justify-center text-gray-500">
                  <UserCheck className="w-12 h-12" />
                </div>
              )}
              {user.isSuspended && (
                <div className="absolute -bottom-2 -right-2 bg-red-500 text-white p-1.5 rounded-lg shadow-lg border-2 border-white dark:border-gray-800" title="Suspended">
                  <Ban className="w-4 h-4" />
                </div>
              )}
            </div>
            
            <div className="text-center sm:text-left flex-1">
              <h2 className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-white flex items-center justify-center sm:justify-start gap-2">
                {user.name}
                {user.isVerified && <CheckCircle className="w-6 h-6 text-blue-500" title="Verified" />}
              </h2>
              <p className="text-gray-500 dark:text-gray-400 font-medium">{user.email}</p>
              
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 mt-3">
                <span className={`px-3 py-1 text-xs font-bold rounded-lg ${
                  user.role === 'admin' ? 'bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400' :
                  user.role === 'alumni' ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400' :
                  'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400'
                }`}>
                  {user.role.toUpperCase()}
                </span>
                
                <span className="px-3 py-1 text-xs font-semibold rounded-lg bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400 flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5" /> Joined {new Date(user.createdAt).toLocaleDateString()}
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Left Column: Details */}
            <div className="lg:col-span-2 space-y-6">
              {/* Bio Section */}
              <div className="bg-white/50 dark:bg-gray-900/30 rounded-2xl p-5 border border-gray-100 dark:border-gray-700/50">
                <h4 className="text-sm font-bold text-gray-900 dark:text-white mb-3 flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-primary-500" /> About
                </h4>
                <p className="text-gray-600 dark:text-gray-300 text-sm leading-relaxed">
                  {user.bio || "No biography provided by this user."}
                </p>
                {user.location && (
                  <p className="text-gray-500 dark:text-gray-400 text-sm mt-3 flex items-center gap-2">
                    <Flag className="w-4 h-4" /> {user.location}
                  </p>
                )}
              </div>

              {/* Skills Section */}
              {user.skills && user.skills.length > 0 && (
                <div className="bg-white/50 dark:bg-gray-900/30 rounded-2xl p-5 border border-gray-100 dark:border-gray-700/50">
                  <h4 className="text-sm font-bold text-gray-900 dark:text-white mb-3 flex items-center gap-2">
                    <Star className="w-4 h-4 text-primary-500" /> Skills
                  </h4>
                  <div className="flex flex-wrap gap-2">
                    {user.skills.map((skill, idx) => (
                      <span key={idx} className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300 border border-gray-200 dark:border-gray-700">
                        {skill}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              
              {/* Role-Specific Info */}
              {user.role === 'alumni' && user.alumniInfo && (
                <div className="bg-white/50 dark:bg-gray-900/30 rounded-2xl p-5 border border-gray-100 dark:border-gray-700/50">
                  <h4 className="text-sm font-bold text-gray-900 dark:text-white mb-3 flex items-center gap-2">
                    <Briefcase className="w-4 h-4 text-primary-500" /> Alumni Information
                  </h4>
                  <div className="grid grid-cols-2 gap-4 text-sm">
                    <div>
                      <p className="text-gray-500 dark:text-gray-400 text-xs">Company</p>
                      <p className="font-semibold text-gray-900 dark:text-white">{user.alumniInfo.company || 'N/A'}</p>
                    </div>
                    <div>
                      <p className="text-gray-500 dark:text-gray-400 text-xs">Position</p>
                      <p className="font-semibold text-gray-900 dark:text-white">{user.alumniInfo.position || 'N/A'}</p>
                    </div>
                    <div>
                      <p className="text-gray-500 dark:text-gray-400 text-xs">Industry</p>
                      <p className="font-semibold text-gray-900 dark:text-white">{user.alumniInfo.industry || 'N/A'}</p>
                    </div>
                    <div>
                      <p className="text-gray-500 dark:text-gray-400 text-xs">Graduation Year</p>
                      <p className="font-semibold text-gray-900 dark:text-white">{user.alumniInfo.graduationYear || 'N/A'}</p>
                    </div>
                  </div>
                </div>
              )}
              
              {user.role === 'student' && user.studentInfo && (
                <div className="bg-white/50 dark:bg-gray-900/30 rounded-2xl p-5 border border-gray-100 dark:border-gray-700/50">
                  <h4 className="text-sm font-bold text-gray-900 dark:text-white mb-3 flex items-center gap-2">
                    <Crown className="w-4 h-4 text-primary-500" /> Student Information
                  </h4>
                  <div className="grid grid-cols-2 gap-4 text-sm">
                    <div>
                      <p className="text-gray-500 dark:text-gray-400 text-xs">University</p>
                      <p className="font-semibold text-gray-900 dark:text-white">{user.studentInfo.university || 'N/A'}</p>
                    </div>
                    <div>
                      <p className="text-gray-500 dark:text-gray-400 text-xs">Course</p>
                      <p className="font-semibold text-gray-900 dark:text-white">{user.studentInfo.course || 'N/A'}</p>
                    </div>
                    <div>
                      <p className="text-gray-500 dark:text-gray-400 text-xs">Year</p>
                      <p className="font-semibold text-gray-900 dark:text-white">{user.studentInfo.year || 'N/A'}</p>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Right Column: Actions & Stats */}
            <div className="space-y-6">
              {/* Network Stats */}
              <div className="bg-white/50 dark:bg-gray-900/30 rounded-2xl p-5 border border-gray-100 dark:border-gray-700/50 flex justify-between text-center">
                <div>
                  <p className="text-2xl font-bold text-gray-900 dark:text-white">{user.connections?.length || 0}</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400 uppercase tracking-wider font-semibold">Connections</p>
                </div>
                <div className="w-px bg-gray-200 dark:bg-gray-700" />
                <div>
                  <p className="text-2xl font-bold text-gray-900 dark:text-white">{user.followers?.length || 0}</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400 uppercase tracking-wider font-semibold">Followers</p>
                </div>
              </div>

              {/* Admin Actions */}
              <div className="bg-white/50 dark:bg-gray-900/30 rounded-2xl p-5 border border-gray-100 dark:border-gray-700/50">
                <h4 className="text-sm font-bold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
                  <Shield className="w-4 h-4 text-primary-500" /> Admin Controls
                </h4>
                
                <div className="space-y-4">
                  {/* Role Selection */}
                  <div>
                    <label className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-1.5 block uppercase tracking-wider">Change Role</label>
                    <select
                      value={user.role}
                      onChange={(e) => onUpdateRole(user._id, e.target.value)}
                      className="w-full px-4 py-2.5 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl focus:ring-2 focus:ring-primary-500 focus:border-transparent text-gray-900 dark:text-white font-medium outline-none transition-all cursor-pointer"
                    >
                      <option value="student">Student</option>
                      <option value="alumni">Alumni</option>
                      <option value="admin">Admin</option>
                    </select>
                  </div>

                  <div className="pt-2 space-y-2">
                    {/* Approve Action */}
                    {user.role === 'alumni' && !user.isApproved && (
                      <button
                        onClick={() => onApproveUser(user._id, true)}
                        className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl font-bold transition-colors shadow-lg shadow-emerald-500/30"
                      >
                        <CheckCircle className="w-4 h-4" /> Approve Alumni
                      </button>
                    )}

                    {/* Suspend Action */}
                    {!user.isSuspended ? (
                      <button
                        onClick={() => onSuspendUser(user._id, true)}
                        className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-red-50 hover:bg-red-100 text-red-600 dark:bg-red-900/20 dark:hover:bg-red-900/40 dark:text-red-400 rounded-xl font-bold transition-colors border border-red-200 dark:border-red-900/50"
                      >
                        <Ban className="w-4 h-4" /> Suspend Account
                      </button>
                    ) : (
                      <button
                        onClick={() => onSuspendUser(user._id, false)}
                        className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-gray-100 hover:bg-gray-200 text-gray-700 dark:bg-gray-800 dark:hover:bg-gray-700 dark:text-gray-300 rounded-xl font-bold transition-colors border border-gray-200 dark:border-gray-700"
                      >
                        <Unlock className="w-4 h-4" /> Lift Suspension
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </motion.div>
    </div>
  );
};


// ─── Shared status helpers ────────────────────────────────────────────────────
const FB_STATUS = {
  pending:    { label: 'Pending',   cls: 'bg-yellow-100 text-yellow-800' },
  'in-review':{ label: 'In Review', cls: 'bg-indigo-100 text-indigo-800' },
  resolved:   { label: 'Resolved',  cls: 'bg-green-100 text-green-800' },
  closed:     { label: 'Closed',    cls: 'bg-gray-100 text-gray-700' },
};

const HD_STATUS = {
  open:        { label: 'Open',        cls: 'bg-blue-100 text-blue-800' },
  'in-progress':{ label: 'In Progress', cls: 'bg-indigo-100 text-indigo-800' },
  resolved:    { label: 'Resolved',    cls: 'bg-green-100 text-green-800' },
  closed:      { label: 'Closed',      cls: 'bg-gray-100 text-gray-700' },
};

const StarRow = ({ rating }) => (
  <span className="flex">
    {[1,2,3,4,5].map(n => (
      <Star key={n} className="w-3.5 h-3.5"
            fill={n <= rating ? '#f59e0b' : 'none'}
            stroke={n <= rating ? '#f59e0b' : '#9ca3af'} strokeWidth={1.5} />
    ))}
  </span>
);

// ─── Feedback Admin Tab ───────────────────────────────────────────────────────
const FeedbackAdminTab = ({ data, loading, page, setPage, status, setStatus, refetch, queryClient }) => {
  const [expanded, setExpanded] = useState(null);
  const [replies, setReplies] = useState({});
  const [updating, setUpdating] = useState(null);

  const handleStatusChange = async (id, newStatus) => {
    setUpdating(id);
    try {
      await api.patch(`/feedback/${id}/status`, { status: newStatus });
      queryClient.invalidateQueries(['admin-feedback']);
      toast.success('Status updated');
    } catch { toast.error('Failed to update status'); }
    finally { setUpdating(null); }
  };

  const handleReply = async (id) => {
    const reply = replies[id]?.trim();
    if (!reply) return toast.error('Reply cannot be empty');
    setUpdating(id);
    try {
      await api.patch(`/feedback/${id}/status`, { adminReply: reply, status: 'resolved' });
      queryClient.invalidateQueries(['admin-feedback']);
      setReplies(r => ({ ...r, [id]: '' }));
      toast.success('Reply sent & status set to Resolved');
    } catch { toast.error('Failed to send reply'); }
    finally { setUpdating(null); }
  };

  const feedbacks = data?.feedbacks || [];
  const totalPages = data?.pages || 1;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-4 w-full">
      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 bg-white dark:bg-gray-800 rounded-xl p-4 border border-gray-200 dark:border-gray-700">
        <span className="text-sm font-medium text-gray-700 dark:text-gray-300">Filter:</span>
        {['', 'pending', 'in-review', 'resolved', 'closed'].map(s => (
          <button key={s} onClick={() => { setStatus(s); setPage(1); }}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${status === s ? 'bg-primary-600 text-white' : 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-200'}`}>
            {s === '' ? 'All' : FB_STATUS[s]?.label || s}
          </button>
        ))}
        <span className="ml-auto text-xs text-gray-500">{data?.total || 0} total</span>
      </div>

      {loading ? (
        <div className="flex justify-center py-12"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-600" /></div>
      ) : feedbacks.length === 0 ? (
        <div className="text-center py-16 text-gray-500 dark:text-gray-400">
          <MessageSquarePlus className="w-12 h-12 mx-auto mb-3 opacity-30" />
          <p className="font-medium">No feedback found</p>
        </div>
      ) : (
        <div className="space-y-3">
          {feedbacks.map(fb => (
            <div key={fb._id} className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden">
              {/* Row header */}
              <div className="flex items-start justify-between p-4 gap-4">
                <div className="flex items-start gap-3 flex-1 min-w-0">
                  {fb.user?.photo && fb.user.photo !== 'default-avatar.png'
                    ? <img loading="lazy" src={fb.user.photo} alt={fb.user.name} className="w-9 h-9 rounded-full object-cover flex-shrink-0" />
                    : <div className="w-9 h-9 rounded-full bg-gray-200 dark:bg-gray-700 flex-shrink-0 flex items-center justify-center text-sm font-bold text-gray-500">{(fb.user?.name || fb.name || '?')[0].toUpperCase()}</div>
                  }
                  <div className="min-w-0">
                    <p className="font-semibold text-gray-900 dark:text-white text-sm truncate">{fb.subject}</p>
                    <p className="text-xs text-gray-500 truncate">{fb.user?.name || 'Unknown'} · {fb.user?.email || ''}</p>
                    <div className="flex items-center gap-2 mt-1">
                      <StarRow rating={fb.rating} />
                      <span className="text-xs text-gray-500 capitalize">{fb.category}</span>
                      <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${FB_STATUS[fb.status]?.cls || 'bg-gray-100'}`}>
                        {FB_STATUS[fb.status]?.label || fb.status}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  <span className="text-xs text-gray-500">{new Date(fb.createdAt).toLocaleDateString()}</span>
                  <button onClick={() => setExpanded(e => e === fb._id ? null : fb._id)} className="text-gray-500 hover:text-gray-600 dark:hover:text-gray-200 transition-colors">
                    {expanded === fb._id ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {/* Expanded detail */}
              <AnimatePresence>
                {expanded === fb._id && (
                  <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden border-t border-gray-100 dark:border-gray-700">
                    <div className="p-4 space-y-4">
                      <p className="text-sm text-gray-700 dark:text-gray-300 leading-relaxed">{fb.message}</p>

                      {fb.adminReply && (
                        <div className="bg-green-50 dark:bg-green-900/20 rounded-lg p-3 border border-green-200 dark:border-green-800">
                          <p className="text-xs font-semibold text-green-700 dark:text-green-400 mb-1">Your previous reply:</p>
                          <p className="text-sm text-green-800 dark:text-green-300">{fb.adminReply}</p>
                        </div>
                      )}

                      {/* Status + Reply */}
                      <div className="flex flex-col sm:flex-row gap-3">
                        <select
                          value={fb.status}
                          onChange={e => handleStatusChange(fb._id, e.target.value)}
                          disabled={updating === fb._id}
                          className="text-xs border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2 bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-200"
                        >
                          {Object.entries(FB_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                        </select>
                        <div className="flex flex-1 gap-2">
                          <input
                            type="text"
                            placeholder="Type a reply to the user…"
                            value={replies[fb._id] || ''}
                            onChange={e => setReplies(r => ({ ...r, [fb._id]: e.target.value }))}
                            className="flex-1 text-sm border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2 bg-white dark:bg-gray-700 text-gray-900 dark:text-white placeholder-gray-400"
                          />
                          <button
                            onClick={() => handleReply(fb._id)}
                            disabled={updating === fb._id}
                            className="flex items-center gap-1 px-3 py-2 bg-primary-600 hover:bg-primary-700 text-white text-xs font-semibold rounded-lg transition-colors disabled:opacity-50"
                          >
                            <Send className="w-3.5 h-3.5" /> Send
                          </button>
                        </div>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          ))}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex justify-center gap-2 pt-2">
          <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1} className="px-3 py-1.5 text-sm rounded-lg border border-gray-300 dark:border-gray-600 disabled:opacity-40 hover:bg-gray-50 dark:hover:bg-gray-700">Prev</button>
          <span className="px-4 py-1.5 text-sm text-gray-600 dark:text-gray-400">Page {page}/{totalPages}</span>
          <button onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={page === totalPages} className="px-3 py-1.5 text-sm rounded-lg border border-gray-300 dark:border-gray-600 disabled:opacity-40 hover:bg-gray-50 dark:hover:bg-gray-700">Next</button>
        </div>
      )}
    </div>
  );
};

// ─── Help Desk Admin Tab ──────────────────────────────────────────────────────
const HelpDeskAdminTab = ({ data, loading, page, setPage, status, setStatus, refetch, queryClient }) => {
  const confirm = useConfirm();
  const [expanded, setExpanded] = useState(null);
  const [replies, setReplies] = useState({});
  const [updating, setUpdating] = useState(null);

  const handleStatusChange = async (id, newStatus) => {
    setUpdating(id);
    try {
      await api.patch(`/helpdesk/${id}`, { status: newStatus });
      queryClient.invalidateQueries(['admin-helpdesk']);
      toast.success('Status updated');
    } catch { toast.error('Failed to update status'); }
    finally { setUpdating(null); }
  };

  const handleReply = async (id) => {
    const reply = replies[id]?.trim();
    if (!reply) return toast.error('Reply cannot be empty');
    setUpdating(id);
    try {
      await api.patch(`/helpdesk/${id}`, { adminReply: reply, status: 'resolved' });
      queryClient.invalidateQueries(['admin-helpdesk']);
      setReplies(r => ({ ...r, [id]: '' }));
      toast.success('Reply saved & ticket resolved');
    } catch { toast.error('Failed to send reply'); }
    finally { setUpdating(null); }
  };

  const handleDelete = async (id) => {
    const ok = await confirm({
      title: 'Delete Support Ticket',
      description: 'Delete this support ticket permanently? This action cannot be undone.',
      confirmLabel: 'Delete Ticket',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await api.delete(`/helpdesk/${id}`);
      queryClient.invalidateQueries(['admin-helpdesk']);
      notify.success('Ticket deleted.');
    } catch (err) {
      notify.fromError(err, 'Failed to delete ticket.');
    }
  };

  const tickets = data?.data?.tickets || [];
  const totalPages = data?.data?.pages || 1;

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 bg-white dark:bg-gray-800 rounded-xl p-4 border border-gray-200 dark:border-gray-700">
        <span className="text-sm font-medium text-gray-700 dark:text-gray-300">Filter:</span>
        {['', 'open', 'in-progress', 'resolved', 'closed'].map(s => (
          <button key={s} onClick={() => { setStatus(s); setPage(1); }}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${status === s ? 'bg-primary-600 text-white' : 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-200'}`}>
            {s === '' ? 'All' : HD_STATUS[s]?.label || s}
          </button>
        ))}
        <span className="ml-auto text-xs text-gray-500">{data?.data?.total || 0} total</span>
      </div>

      {loading ? (
        <div className="flex justify-center py-12"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-600" /></div>
      ) : tickets.length === 0 ? (
        <div className="text-center py-16 text-gray-500 dark:text-gray-400">
          <LifeBuoy className="w-12 h-12 mx-auto mb-3 opacity-30" />
          <p className="font-medium">No tickets found</p>
        </div>
      ) : (
        <div className="space-y-3">
          {tickets.map(t => (
            <div key={t._id} className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden">
              <div className="flex items-start justify-between p-4 gap-4">
                <div className="flex items-start gap-3 flex-1 min-w-0">
                  <div className="w-9 h-9 rounded-full bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center flex-shrink-0 text-sm font-bold text-blue-700 dark:text-blue-400">
                    {(t.name || '?')[0].toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <p className="font-semibold text-gray-900 dark:text-white text-sm truncate">{t.subject}</p>
                    <p className="text-xs text-gray-500 truncate">{t.name} · {t.email}</p>
                    <div className="flex items-center gap-2 mt-1">
                      <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${HD_STATUS[t.status]?.cls || 'bg-gray-100'}`}>
                        {HD_STATUS[t.status]?.label || t.status}
                      </span>
                      {t.user && <span className="text-xs text-gray-500">Registered user</span>}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  <span className="text-xs text-gray-500">{new Date(t.createdAt).toLocaleDateString()}</span>
                  <button onClick={() => handleDelete(t._id)} className="text-red-400 hover:text-red-600 transition-colors">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                  <button onClick={() => setExpanded(e => e === t._id ? null : t._id)} className="text-gray-500 hover:text-gray-600 dark:hover:text-gray-200 transition-colors">
                    {expanded === t._id ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <AnimatePresence>
                {expanded === t._id && (
                  <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden border-t border-gray-100 dark:border-gray-700">
                    <div className="p-4 space-y-4">
                      <p className="text-sm text-gray-700 dark:text-gray-300 leading-relaxed whitespace-pre-line">{t.message}</p>

                      {t.adminReply && (
                        <div className="bg-green-50 dark:bg-green-900/20 rounded-lg p-3 border border-green-200 dark:border-green-800">
                          <p className="text-xs font-semibold text-green-700 dark:text-green-400 mb-1">Your previous reply:</p>
                          <p className="text-sm text-green-800 dark:text-green-300">{t.adminReply}</p>
                        </div>
                      )}

                      <div className="flex flex-col sm:flex-row gap-3">
                        <select
                          value={t.status}
                          onChange={e => handleStatusChange(t._id, e.target.value)}
                          disabled={updating === t._id}
                          className="text-xs border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2 bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-200"
                        >
                          {Object.entries(HD_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                        </select>
                        <div className="flex flex-1 gap-2">
                          <input
                            type="text"
                            placeholder="Type a reply / internal note…"
                            value={replies[t._id] || ''}
                            onChange={e => setReplies(r => ({ ...r, [t._id]: e.target.value }))}
                            className="flex-1 text-sm border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2 bg-white dark:bg-gray-700 text-gray-900 dark:text-white placeholder-gray-400"
                          />
                          <button
                            onClick={() => handleReply(t._id)}
                            disabled={updating === t._id}
                            className="flex items-center gap-1 px-3 py-2 bg-primary-600 hover:bg-primary-700 text-white text-xs font-semibold rounded-lg transition-colors disabled:opacity-50"
                          >
                            <Send className="w-3.5 h-3.5" /> Send
                          </button>
                        </div>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          ))}
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex justify-center gap-2 pt-2">
          <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1} className="px-3 py-1.5 text-sm rounded-lg border border-gray-300 dark:border-gray-600 disabled:opacity-40 hover:bg-gray-50 dark:hover:bg-gray-700">Prev</button>
          <span className="px-4 py-1.5 text-sm text-gray-600 dark:text-gray-400">Page {page}/{totalPages}</span>
          <button onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={page === totalPages} className="px-3 py-1.5 text-sm rounded-lg border border-gray-300 dark:border-gray-600 disabled:opacity-40 hover:bg-gray-50 dark:hover:bg-gray-700">Next</button>
        </div>
      )}
    </div>
  );
};

export default Admin;

