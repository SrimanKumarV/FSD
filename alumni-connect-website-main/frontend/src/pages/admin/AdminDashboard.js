import React from 'react';
import { useQuery, useMutation, useQueryClient } from 'react-query';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { useAuth } from '../../contexts/AuthContext';
import api from '../../utils/api';

const AdminDashboard = () => {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const { data: dashboardData, isLoading: loadingStats } = useQuery(
    ['admin-dashboard-overview'],
    () => api.get('/admin/dashboard').then(res => res.data),
    { enabled: user?.role === 'admin' }
  );

  const { data: pendingUsersData, isLoading: loadingPending } = useQuery(
    ['admin-pending-alumni'],
    () => api.get('/admin/users', { params: { role: 'alumni', status: 'pending', limit: 'all' } }).then(res => res.data),
    { enabled: user?.role === 'admin' }
  );

  const approveMutation = useMutation(
    ({ userId, isApproved }) => api.put(`/admin/users/${userId}/approval`, { isApproved }),
    {
      onSuccess: () => {
        toast.success('Alumni status updated');
        queryClient.invalidateQueries(['admin-pending-alumni']);
        queryClient.invalidateQueries(['admin-dashboard-overview']);
        queryClient.invalidateQueries(['admin-users']);
      },
      onError: (err) => toast.error(err.response?.data?.message || 'Action failed')
    }
  );

  if (user?.role !== 'admin') {
    return <div className="p-8 text-center">Access Denied</div>;
  }

  const stats = dashboardData?.stats || {};
  const pendingUsers = pendingUsersData?.users || [];

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 dark:text-white">Admin Hub</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            Live platform overview and pending alumni verification queue
          </p>
        </div>
        <Link
          to="/admin"
          className="inline-flex items-center justify-center px-4 py-2.5 bg-primary-600 hover:bg-primary-700 text-white text-sm font-semibold rounded-xl transition-colors"
        >
          Open Full Admin Portal &amp; Fleet Monitor →
        </Link>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="glass-card p-6 rounded-2xl border border-gray-200/70 dark:border-gray-700/70">
          <h3 className="text-gray-500 dark:text-gray-400 font-medium text-sm">Pending Alumni Verifications</h3>
          <p className="text-4xl font-bold text-gray-900 dark:text-white mt-2">
            {loadingStats ? '—' : stats.pendingApprovals ?? pendingUsers.length}
          </p>
        </div>
        <div className="glass-card p-6 rounded-2xl border border-gray-200/70 dark:border-gray-700/70">
          <h3 className="text-gray-500 dark:text-gray-400 font-medium text-sm">Total Registered Users</h3>
          <p className="text-4xl font-bold text-gray-900 dark:text-white mt-2">
            {loadingStats ? '—' : stats.totalUsers ?? 0}
          </p>
        </div>
        <div className="glass-card p-6 rounded-2xl border border-gray-200/70 dark:border-gray-700/70">
          <h3 className="text-gray-500 dark:text-gray-400 font-medium text-sm">Active Jobs &amp; Contests</h3>
          <p className="text-4xl font-bold text-gray-900 dark:text-white mt-2">
            {loadingStats ? '—' : (stats.activeJobs ?? 0) + (stats.activeContests ?? 0)}
          </p>
        </div>
      </div>

      <div className="glass-card rounded-2xl border border-gray-200/70 dark:border-gray-700/70 overflow-hidden">
        <div className="p-6 border-b border-gray-200/60 dark:border-gray-700/60 flex items-center justify-between">
          <h2 className="text-xl font-bold text-gray-900 dark:text-white">Pending Alumni Verification Queue</h2>
          <span className="text-xs font-semibold text-gray-500 dark:text-gray-400">{pendingUsers.length} pending</span>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
            <thead className="bg-gray-50 dark:bg-gray-800/60">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Name</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Company</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Status</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
              {loadingPending ? (
                <tr>
                  <td colSpan="4" className="px-6 py-8 text-center text-sm text-gray-500">Loading queue...</td>
                </tr>
              ) : pendingUsers.length === 0 ? (
                <tr>
                  <td colSpan="4" className="px-6 py-8 text-center text-sm text-gray-500">All alumni accounts have been reviewed.</td>
                </tr>
              ) : pendingUsers.map((alum) => (
                <tr key={alum._id}>
                  <td className="px-6 py-4 whitespace-nowrap font-medium text-gray-900 dark:text-white">
                    <div>{alum.name}</div>
                    <div className="text-xs text-gray-500">{alum.email}</div>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-gray-500 dark:text-gray-300">
                    {alum.alumniInfo?.company || alum.college || '—'}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap">
                    <span className="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-yellow-100 text-yellow-800">
                      Pending Approval
                    </span>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm font-medium">
                    <button
                      onClick={() => approveMutation.mutate({ userId: alum._id, isApproved: true })}
                      disabled={approveMutation.isLoading}
                      className="text-green-600 hover:text-green-900 dark:hover:text-green-400 mr-4"
                    >
                      Approve
                    </button>
                    <button
                      onClick={() => approveMutation.mutate({ userId: alum._id, isApproved: false })}
                      disabled={approveMutation.isLoading}
                      className="text-red-600 hover:text-red-900 dark:hover:text-red-400"
                    >
                      Reject
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default AdminDashboard;
