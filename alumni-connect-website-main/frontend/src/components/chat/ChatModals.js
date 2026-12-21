import React, { useState } from 'react';
import { useQuery } from 'react-query';
import {
  X, Users, UserPlus, Shield, ShieldCheck, Link2, Copy, Trash2,
  Phone, Video, PhoneIncoming, PhoneMissed, PhoneOutgoing, Clock,
  CheckCheck, Star, Forward, MapPin, Contact, Image as ImageIcon, FileText, Lock
} from 'lucide-react';
import toast from 'react-hot-toast';
import { api } from '../../utils/api';
import { useSocket } from '../../contexts/SocketContext';
import { resolvePresenceInfo, getPresenceMeta } from '../../utils/presence';
import UserAvatar from '../UserAvatar';
import { getSafeExternalUrl } from '../../utils/safeUrl';

export const GroupAdminDrawerModal = ({
  isOpen,
  onClose,
  group,
  currentUser,
  onGroupUpdated,
  onStartGroupCall
}) => {
  const { onlineUsersMap, getUserPresence } = useSocket();
  const [tab, setTab] = useState('members'); // members | settings | media
  const [addEmails, setAddEmails] = useState('');
  const [editName, setEditName] = useState(group?.name || '');
  const [editDesc, setEditDesc] = useState(group?.description || '');
  const [announcementMode, setAnnouncementMode] = useState(Boolean(group?.announcementMode));

  const { data: mediaData, isLoading: loadingMedia } = useQuery(
    ['group-media', group?._id],
    () => api.get(`/messages/group/${group._id}/media`).then(r => r.data),
    { enabled: isOpen && tab === 'media' && Boolean(group?._id) }
  );

  if (!isOpen || !group) return null;

  const myId = String(currentUser?._id || currentUser?.id || '');
  const primaryAdminId = String(group.admin?._id || group.admin || '');
  const coAdminIds = new Set((group.admins || []).map(a => String(a._id || a)));
  const amIAdmin = myId === primaryAdminId || coAdminIds.has(myId);

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    try {
      const res = await api.put(`/messages/group/${group._id}`, {
        name: editName.trim(),
        description: editDesc,
        announcementMode
      });
      if (res.data?.group) onGroupUpdated(res.data.group);
      toast.success('Group settings updated');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update group settings');
    }
  };

  const handleToggleInvite = async (revoke = false) => {
    try {
      const res = await api.post(`/messages/group/${group._id}/invite`, { revoke });
      if (res.data?.group) onGroupUpdated(res.data.group);
      toast.success(revoke ? 'Invite link revoked' : 'New invite link generated');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update invite link');
    }
  };

  const handlePromoteDemote = async (memberId, promote) => {
    try {
      const res = promote
        ? await api.post(`/messages/group/${group._id}/admins`, { userId: memberId })
        : await api.delete(`/messages/group/${group._id}/admins/${memberId}`);
      if (res.data?.group) onGroupUpdated(res.data.group);
      toast.success(promote ? 'Promoted to Group Admin' : 'Demoted from Admin');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Action failed');
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-white dark:bg-gray-800 rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-gray-200 dark:border-gray-700 max-h-[88vh] flex flex-col">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
              <Users className="w-5 h-5 text-primary-500" />
              {group.name}
            </h3>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {group.members?.length || 0} participants {group.announcementMode ? '· Announcement Mode' : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Group SFU Quick Launch */}
        <div className="grid grid-cols-2 gap-2 mb-4">
          <button
            type="button"
            onClick={() => onStartGroupCall?.(group._id, 'audio', group.name)}
            className="py-2 px-3 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-emerald-500/20"
          >
            <Phone className="w-3.5 h-3.5" /> Group Voice Call (SFU)
          </button>
          <button
            type="button"
            onClick={() => onStartGroupCall?.(group._id, 'video', group.name)}
            className="py-2 px-3 rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20 text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-indigo-500/20"
          >
            <Video className="w-3.5 h-3.5" /> Group Video Call (SFU)
          </button>
        </div>

        {/* Sub-tabs */}
        <div className="flex border-b border-gray-200 dark:border-gray-700 mb-4 gap-2">
          {[
            { id: 'members', label: 'Members' },
            { id: 'settings', label: 'Settings & Invite' },
            { id: 'media', label: 'Media & Docs' }
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3 py-2 text-xs font-semibold border-b-2 transition-colors ${
                tab === t.id
                  ? 'border-primary-600 text-primary-600 dark:text-primary-400'
                  : 'border-transparent text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'members' && (
          <div className="flex-1 overflow-y-auto space-y-3 pr-1">
            {amIAdmin && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const emails = addEmails.split(',').map(s => s.trim()).filter(Boolean);
                  if (!emails.length) return;
                  api.post(`/messages/group/${group._id}/participants`, { emails })
                    .then((res) => {
                      if (res.data?.group) onGroupUpdated(res.data.group);
                      setAddEmails('');
                      toast.success('Participant(s) added to group');
                    })
                    .catch((err) => toast.error(err.response?.data?.message || 'Failed to add participant'));
                }}
                className="pb-3 border-b border-gray-200 dark:border-gray-700"
              >
                <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                  Add Participants (Admin)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={addEmails}
                    onChange={(e) => setAddEmails(e.target.value)}
                    placeholder="user1@college.edu, user2@..."
                    className="flex-1 px-3 py-2 text-sm rounded-xl border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-white"
                  />
                  <button
                    type="submit"
                    className="px-3.5 py-2 bg-primary-600 hover:bg-primary-700 text-white rounded-xl text-xs font-semibold flex items-center gap-1"
                  >
                    <UserPlus className="w-4 h-4" /> Add
                  </button>
                </div>
              </form>
            )}

            {(group.members || []).map((member) => {
              const memberId = String(member._id || member);
              const isCreator = memberId === primaryAdminId;
              const isCoAdmin = coAdminIds.has(memberId);
              const isMemberAdmin = isCreator || isCoAdmin;
              const memberPresence = getPresenceMeta(resolvePresenceInfo(member, { getUserPresence, onlineUsersMap }));

              return (
                <div key={memberId} className="flex items-center justify-between p-2.5 rounded-xl bg-gray-50 dark:bg-gray-900/60 border border-gray-100 dark:border-gray-700 gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="relative flex-shrink-0">
                      <UserAvatar src={member.photo} name={member.name || 'Member'} className="w-9 h-9 flex-shrink-0" />
                      {memberPresence.isOnline && (
                        <span
                          className={`absolute bottom-0 right-0 w-2.5 h-2.5 ${memberPresence.dotClass} border-2 border-white dark:border-gray-900 rounded-full`}
                          title={memberPresence.label}
                        />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-gray-900 dark:text-white truncate">
                        {member.name || member.email || 'Member'}
                      </p>
                      <p className={`text-[11px] font-medium ${memberPresence.textClass}`}>
                        {memberPresence.label}
                      </p>
                      <p className="text-xs text-gray-500 dark:text-gray-400 truncate capitalize">
                        {member.role || 'member'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    {isMemberAdmin && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                        <Shield className="w-3 h-3" /> {isCreator ? 'Owner' : 'Admin'}
                      </span>
                    )}
                    {amIAdmin && !isCreator && (
                      <>
                        <button
                          type="button"
                          onClick={() => handlePromoteDemote(memberId, !isCoAdmin)}
                          className="px-2 py-1 text-[11px] font-semibold rounded-lg bg-indigo-50 dark:bg-indigo-900/20 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100"
                          title={isCoAdmin ? 'Demote Admin' : 'Make Admin'}
                        >
                          {isCoAdmin ? 'Demote' : 'Make Admin'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            api.delete(`/messages/group/${group._id}/participants/${memberId}`)
                              .then((res) => {
                                if (res.data?.group) onGroupUpdated(res.data.group);
                                toast.success('Participant removed');
                              })
                              .catch((err) => toast.error(err.response?.data?.message || 'Failed to remove participant'));
                          }}
                          className="px-2 py-1 text-[11px] font-semibold rounded-lg bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 hover:bg-red-100"
                        >
                          Remove
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {tab === 'settings' && (
          <div className="flex-1 overflow-y-auto space-y-4 pr-1">
            {amIAdmin ? (
              <form onSubmit={handleSaveSettings} className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">Group Name</label>
                  <input
                    type="text"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-xl border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">Description</label>
                  <textarea
                    rows={2}
                    value={editDesc}
                    onChange={(e) => setEditDesc(e.target.value)}
                    placeholder="Group purpose & rules..."
                    className="w-full px-3 py-2 text-sm rounded-xl border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-white"
                  />
                </div>
                <label className="flex items-center justify-between p-3 rounded-xl bg-gray-50 dark:bg-gray-900/60 border border-gray-200 dark:border-gray-700 cursor-pointer">
                  <div>
                    <p className="text-xs font-bold text-gray-900 dark:text-white flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 text-amber-500" /> Announcement Mode
                    </p>
                    <p className="text-[11px] text-gray-500 dark:text-gray-400">Only group admins can send messages</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={announcementMode}
                    onChange={(e) => setAnnouncementMode(e.target.checked)}
                    className="w-4 h-4 rounded text-primary-600"
                  />
                </label>
                <button
                  type="submit"
                  className="w-full py-2 bg-primary-600 hover:bg-primary-700 text-white rounded-xl text-xs font-semibold"
                >
                  Save Group Settings
                </button>
              </form>
            ) : (
              <div className="p-3 rounded-xl bg-gray-50 dark:bg-gray-900/60 text-xs text-gray-600 dark:text-gray-300">
                {group.description || 'No description provided.'}
              </div>
            )}

            <div className="pt-3 border-t border-gray-200 dark:border-gray-700 space-y-2">
              <p className="text-xs font-bold text-gray-800 dark:text-gray-200 flex items-center gap-1.5">
                <Link2 className="w-4 h-4 text-primary-500" /> Group Invite Code
              </p>
              {group.inviteCode ? (
                <div className="flex items-center gap-2">
                  <code className="flex-1 px-3 py-2 rounded-xl bg-gray-100 dark:bg-gray-900 text-xs font-mono text-gray-800 dark:text-gray-200 truncate">
                    {group.inviteCode}
                  </code>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(group.inviteCode);
                      toast.success('Invite code copied');
                    }}
                    className="p-2 rounded-xl bg-primary-50 dark:bg-primary-900/20 text-primary-600"
                    title="Copy invite code"
                  >
                    <Copy className="w-4 h-4" />
                  </button>
                  {amIAdmin && (
                    <button
                      type="button"
                      onClick={() => handleToggleInvite(true)}
                      className="p-2 rounded-xl bg-red-50 dark:bg-red-900/20 text-red-600"
                      title="Revoke invite code"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ) : (
                <p className="text-xs text-gray-500 italic">No active invite code.</p>
              )}
              {amIAdmin && (
                <button
                  type="button"
                  onClick={() => handleToggleInvite(false)}
                  className="text-xs font-semibold text-primary-600 dark:text-primary-400 hover:underline"
                >
                  {group.inviteCode ? 'Reset / Generate New Invite Code' : 'Generate Invite Code'}
                </button>
              )}
            </div>
          </div>
        )}

        {tab === 'media' && (
          <div className="flex-1 overflow-y-auto pr-1">
            {loadingMedia ? (
              <p className="text-xs text-gray-500 text-center py-6">Loading group media...</p>
            ) : !mediaData?.items?.length ? (
              <p className="text-xs text-gray-500 text-center py-8 italic">No media or documents shared in this group yet.</p>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                {mediaData.items.map((item) => {
                  const att = item.attachments?.[0];
                  const safeUrl = getSafeExternalUrl(att?.fileUrl);
                  return (
                    <div key={item._id} className="p-2.5 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-xs">
                      {att?.fileType === 'image' && safeUrl ? (
                        <a href={safeUrl} target="_blank" rel="noopener noreferrer">
                          <img src={safeUrl} alt={att.fileName} className="w-full h-24 object-cover rounded-lg mb-1.5" loading="lazy" />
                        </a>
                      ) : (
                        <div className="h-12 flex items-center justify-center bg-gray-100 dark:bg-gray-800 rounded-lg mb-1.5 text-primary-500">
                          {att?.fileType === 'image' ? <ImageIcon className="w-5 h-5" /> : <FileText className="w-5 h-5" />}
                        </div>
                      )}
                      {safeUrl ? (
                        <a href={safeUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-primary-600 dark:text-primary-400 hover:underline block truncate">
                          {att?.fileName || item.content}
                        </a>
                      ) : (
                        <p className="truncate text-gray-700 dark:text-gray-300">{att?.fileName || item.content}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export const ForwardMessageModal = ({ isOpen, onClose, message, chats, currentUser, onForwarded }) => {
  const [selectedTargets, setSelectedTargets] = useState([]);
  const [submitting, setSubmitting] = useState(false);

  if (!isOpen || !message) return null;

  const toggleTarget = (id) => {
    setSelectedTargets(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  };

  const handleForward = async () => {
    if (!selectedTargets.length) return;
    setSubmitting(true);
    try {
      await api.post(`/messages/${message._id}/forward`, { receivers: selectedTargets });
      toast.success(`Forwarded to ${selectedTargets.length} chat(s)`);
      setSelectedTargets([]);
      onForwarded?.();
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Forward failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-white dark:bg-gray-800 rounded-2xl max-w-md w-full p-5 shadow-2xl border border-gray-200 dark:border-gray-700 max-h-[80vh] flex flex-col">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-base font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <Forward className="w-4 h-4 text-primary-500" /> Forward Message
          </h3>
          <button type="button" onClick={onClose} className="p-1 text-gray-400 hover:text-gray-700"><X className="w-5 h-5" /></button>
        </div>
        <div className="flex-1 overflow-y-auto space-y-2 mb-4">
          {(chats || []).map((chat) => {
            const other = chat.participants?.find(p => String(p._id || p.id) !== String(currentUser?._id || currentUser?.id));
            const targetId = chat.isGroup ? chat._id : String(other?._id || other?.id || '');
            if (!targetId) return null;
            const checked = selectedTargets.includes(targetId);
            return (
              <label key={chat._id} className="flex items-center justify-between p-2.5 rounded-xl bg-gray-50 dark:bg-gray-900 cursor-pointer border border-gray-100 dark:border-gray-700">
                <span className="text-sm font-medium text-gray-800 dark:text-gray-200 truncate">
                  {chat.isGroup ? `# ${chat.group?.name}` : other?.name}
                </span>
                <input type="checkbox" checked={checked} onChange={() => toggleTarget(targetId)} className="w-4 h-4 text-primary-600 rounded" />
              </label>
            );
          })}
        </div>
        <button
          type="button"
          disabled={!selectedTargets.length || submitting}
          onClick={handleForward}
          className="w-full py-2.5 bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white rounded-xl text-sm font-semibold"
        >
          {submitting ? 'Forwarding...' : `Forward (${selectedTargets.length})`}
        </button>
      </div>
    </div>
  );
};

export const MessageInfoModal = ({ isOpen, onClose, messageId }) => {
  const { data, isLoading } = useQuery(
    ['message-info', messageId],
    () => api.get(`/messages/${messageId}/info`).then(r => r.data),
    { enabled: isOpen && Boolean(messageId) }
  );

  if (!isOpen || !messageId) return null;

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-white dark:bg-gray-800 rounded-2xl max-w-md w-full p-5 shadow-2xl border border-gray-200 dark:border-gray-700 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <CheckCheck className="w-4 h-4 text-blue-500" /> Message Info
          </h3>
          <button type="button" onClick={onClose} className="p-1 text-gray-400 hover:text-gray-700"><X className="w-5 h-5" /></button>
        </div>
        {isLoading ? (
          <p className="text-xs text-gray-500 py-4 text-center">Loading delivery receipts...</p>
        ) : (
          <div className="space-y-3 text-xs">
            <div className="p-3 rounded-xl bg-gray-50 dark:bg-gray-900 flex justify-between">
              <span className="text-gray-500">Status</span>
              <span className="font-bold uppercase text-primary-600">{data?.status}</span>
            </div>
            <div>
              <p className="font-semibold text-gray-700 dark:text-gray-300 mb-1.5">Read By ({data?.readBy?.length || 0})</p>
              {data?.readBy?.length ? data.readBy.map((r, i) => (
                <div key={i} className="flex justify-between py-1 border-b border-gray-100 dark:border-gray-800">
                  <span className="text-gray-800 dark:text-gray-200">{r.user?.name || 'Member'}</span>
                  <span className="text-gray-400">{new Date(r.readAt).toLocaleString()}</span>
                </div>
              )) : <p className="text-gray-400 italic">Not read yet</p>}
            </div>
            <div>
              <p className="font-semibold text-gray-700 dark:text-gray-300 mb-1.5">Delivered To ({data?.deliveredTo?.length || 0})</p>
              {data?.deliveredTo?.length ? data.deliveredTo.map((d, i) => (
                <div key={i} className="flex justify-between py-1 border-b border-gray-100 dark:border-gray-800">
                  <span className="text-gray-800 dark:text-gray-200">{d.user?.name || 'Member'}</span>
                  <span className="text-gray-400">{new Date(d.deliveredAt).toLocaleString()}</span>
                </div>
              )) : <p className="text-gray-400 italic">Pending recipient socket delivery</p>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export const CallHistoryModal = ({ isOpen, onClose, currentUser, onStartCall }) => {
  const { data, isLoading } = useQuery(
    ['calls-history'],
    () => api.get('/calls/history').then(r => r.data),
    { enabled: isOpen }
  );

  if (!isOpen) return null;
  const myId = String(currentUser?._id || currentUser?.id || '');

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-white dark:bg-gray-800 rounded-2xl max-w-md w-full p-5 shadow-2xl border border-gray-200 dark:border-gray-700 max-h-[82vh] flex flex-col">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <Clock className="w-4 h-4 text-primary-500" /> Call History
          </h3>
          <button type="button" onClick={onClose} className="p-1 text-gray-400 hover:text-gray-700"><X className="w-5 h-5" /></button>
        </div>
        <div className="flex-1 overflow-y-auto space-y-2.5">
          {isLoading ? (
            <p className="text-xs text-gray-500 text-center py-6">Loading calls...</p>
          ) : !data?.calls?.length ? (
            <p className="text-xs text-gray-500 text-center py-8 italic">No calls recorded yet.</p>
          ) : data.calls.map((c) => {
            const isCaller = String(c.caller?._id || c.caller) === myId;
            const peer = isCaller ? c.callee : c.caller;
            const isMissed = c.status === 'missed' || c.status === 'rejected';
            return (
              <div key={c._id} className="flex items-center justify-between p-2.5 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-100 dark:border-gray-700">
                <div className="flex items-center gap-2.5 min-w-0">
                  <UserAvatar src={peer?.photo} name={peer?.name || c.groupId?.name || 'Call'} className="w-9 h-9" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-gray-900 dark:text-white truncate">
                      {c.groupId ? `# ${c.groupId.name}` : (peer?.name || 'Member')}
                    </p>
                    <p className={`text-[11px] flex items-center gap-1 ${isMissed ? 'text-rose-500 font-semibold' : 'text-gray-500'}`}>
                      {isMissed ? <PhoneMissed className="w-3 h-3" /> : isCaller ? <PhoneOutgoing className="w-3 h-3 text-emerald-500" /> : <PhoneIncoming className="w-3 h-3 text-blue-500" />}
                      <span className="capitalize">{c.status}</span>
                      {c.durationSeconds > 0 ? ` · ${Math.floor(c.durationSeconds / 60)}m ${c.durationSeconds % 60}s` : ''}
                    </p>
                  </div>
                </div>
                {peer?._id && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => { onClose(); onStartCall?.(peer._id, false, peer.name); }}
                      className="p-2 rounded-lg text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-900/20"
                      title="Voice Call"
                    >
                      <Phone className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => { onClose(); onStartCall?.(peer._id, true, peer.name); }}
                      className="p-2 rounded-lg text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/20"
                      title="Video Call"
                    >
                      <Video className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export const StarredMessagesModal = ({ isOpen, onClose }) => {
  const { data, isLoading } = useQuery(
    ['starred-messages'],
    () => api.get('/messages/starred').then(r => r.data),
    { enabled: isOpen }
  );

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-white dark:bg-gray-800 rounded-2xl max-w-md w-full p-5 shadow-2xl border border-gray-200 dark:border-gray-700 max-h-[82vh] flex flex-col">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <Star className="w-4 h-4 text-amber-500" /> Starred Messages
          </h3>
          <button type="button" onClick={onClose} className="p-1 text-gray-400 hover:text-gray-700"><X className="w-5 h-5" /></button>
        </div>
        <div className="flex-1 overflow-y-auto space-y-2.5">
          {isLoading ? (
            <p className="text-xs text-gray-500 text-center py-6">Loading starred messages...</p>
          ) : !data?.messages?.length ? (
            <p className="text-xs text-gray-500 text-center py-8 italic">No starred messages yet.</p>
          ) : data.messages.map((m) => (
            <div key={m._id} className="p-3 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-100 dark:border-gray-700">
              <div className="flex justify-between text-[11px] text-gray-500 mb-1">
                <span className="font-semibold text-primary-600">{m.sender?.name || 'User'}</span>
                <span>{new Date(m.createdAt).toLocaleString()}</span>
              </div>
              <p className="text-sm text-gray-800 dark:text-gray-200 break-words">{m.content}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
