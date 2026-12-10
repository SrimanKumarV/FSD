import React from 'react';
import { useQuery, useMutation, useQueryClient } from 'react-query';
import { Ban, ShieldOff, UserCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import { api } from '../../utils/api';
import UserAvatar from '../UserAvatar';

const BlockedUsersCard = () => {
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery(
    ['blocked-users'],
    () => api.get('/users/blocked').then((res) => res.data?.blockedUsers || [])
  );

  const unblockMutation = useMutation(
    (userId) => api.post(`/users/${userId}/unblock`),
    {
      onSuccess: () => {
        toast.success('User unblocked');
        queryClient.invalidateQueries(['blocked-users']);
        queryClient.invalidateQueries(['network-users']);
        queryClient.invalidateQueries(['user-connections']);
        queryClient.invalidateQueries(['user-chats']);
      },
      onError: (err) => {
        toast.error(err.response?.data?.message || 'Failed to unblock user');
      },
    }
  );

  const blockedUsers = data || [];

  return (
    <div className="pt-6 border-t border-gray-200/50 dark:border-gray-700/50">
      <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4 flex items-center">
        <Ban className="w-5 h-5 mr-2 text-red-500" />
        Blocked Accounts ({blockedUsers.length})
      </h3>
      <div className="p-4 sm:p-5 bg-gray-50 dark:bg-gray-800/50 rounded-2xl border border-gray-200/60 dark:border-gray-700/60 shadow-sm">
        <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
          Blocked users cannot view your profile, see your posts, follow you, or send you messages and calls.
        </p>

        {isLoading ? (
          <div className="py-6 text-center text-sm text-gray-500">Loading blocked accounts...</div>
        ) : blockedUsers.length === 0 ? (
          <div className="py-6 text-center text-sm text-gray-500 dark:text-gray-400 flex flex-col items-center gap-2">
            <UserCheck className="w-7 h-7 text-gray-400" />
            <span>You haven&apos;t blocked anyone.</span>
          </div>
        ) : (
          <div className="space-y-3">
            {blockedUsers.map((blocked) => (
              <div
                key={blocked._id}
                className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white dark:bg-gray-900/70 border border-gray-200/70 dark:border-gray-700/70"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <UserAvatar src={blocked.photo} name={blocked.name} className="w-10 h-10 flex-shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-gray-900 dark:text-white truncate">{blocked.name}</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 capitalize truncate">
                      {blocked.role}
                      {blocked.college ? ` • ${blocked.college}` : ''}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => unblockMutation.mutate(blocked._id)}
                  disabled={unblockMutation.isLoading}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-gray-100 hover:bg-primary-600 hover:text-white dark:bg-gray-800 dark:hover:bg-primary-600 text-gray-700 dark:text-gray-200 text-xs font-semibold transition-colors flex-shrink-0 disabled:opacity-50"
                >
                  <ShieldOff className="w-3.5 h-3.5" />
                  Unblock
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default BlockedUsersCard;
