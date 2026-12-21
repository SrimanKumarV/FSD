/**
 * Shared helpers for normalizing user IDs and rendering consistent presence states
 * (Online -> green, Away -> amber, In a call -> indigo, Offline -> last seen).
 */

export function normalizePresenceId(entity) {
  if (!entity) return '';
  if (typeof entity === 'object') {
    return String(entity._id || entity.id || entity.userId || '').trim();
  }
  return String(entity).trim();
}

export function formatLastSeen(lastSeen) {
  if (!lastSeen) return 'Offline';
  const date = new Date(lastSeen);
  if (Number.isNaN(date.getTime())) return 'Offline';

  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'Last seen just now';
  if (diffMin < 60) return `Last seen ${diffMin}m ago`;

  const sameDay = date.toDateString() === new Date().toDateString();
  if (sameDay) {
    return `Last seen ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  }
  return `Last seen ${date.toLocaleDateString([], { month: 'short', day: 'numeric' })}`;
}

export function resolvePresenceInfo(target, { getUserPresence, onlineUsersMap } = {}) {
  const uid = normalizePresenceId(target);
  if (typeof getUserPresence === 'function') {
    return getUserPresence(uid, typeof target === 'object' ? target : null);
  }
  const hasMapEntry = Boolean(uid && onlineUsersMap?.has?.(uid));
  const fallbackOnline = typeof target === 'object' && Boolean(target?.isOnline);
  const status = (hasMapEntry || fallbackOnline) ? 'online' : 'offline';
  return {
    userId: uid,
    status,
    isOnline: status !== 'offline',
    lastSeen: typeof target === 'object' ? (target?.lastSeen || target?.lastActive || null) : null,
  };
}

export function getPresenceMeta(presence) {
  const status = presence?.status || (presence?.isOnline ? 'online' : 'offline');
  switch (status) {
    case 'in_call':
      return {
        status: 'in_call',
        isOnline: true,
        dotClass: 'bg-indigo-500 animate-pulse',
        textClass: 'text-indigo-500 dark:text-indigo-400',
        pillClass: 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/20',
        label: 'In a call',
      };
    case 'away':
      return {
        status: 'away',
        isOnline: true,
        dotClass: 'bg-amber-500',
        textClass: 'text-amber-600 dark:text-amber-400',
        pillClass: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20',
        label: 'Away',
      };
    case 'online':
      return {
        status: 'online',
        isOnline: true,
        dotClass: 'bg-emerald-500',
        textClass: 'text-emerald-600 dark:text-emerald-400',
        pillClass: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20',
        label: 'Active now',
      };
    default:
      return {
        status: 'offline',
        isOnline: false,
        dotClass: 'bg-gray-400',
        textClass: 'text-gray-500 dark:text-gray-400',
        pillClass: 'bg-slate-100 dark:bg-white/5 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-white/10',
        label: formatLastSeen(presence?.lastSeen),
      };
  }
}
