import React, { useState, useMemo } from 'react';
import {
  ExternalLink,
  Calendar as CalendarIcon,
  MapPin,
  Plus,
  X,
  Trash2,
  CheckCircle2,
  User as UserIcon,
  Clock,
  Code2
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { api } from '../../utils/api';
import { getSafeExternalUrl } from '../../utils/safeUrl';
import PlatformIcon from '../PlatformIcon';
import { useAuth } from '../../contexts/AuthContext';
import { useConfirm } from '../../contexts/ConfirmContext';
import { useExportAlumnexEvent } from '../../hooks/useGoogleCalendar';
import notify from '../../utils/notify';

const getPlatformColor = (platform) => {
  const p = platform?.toLowerCase() || '';
  if (p.includes('leetcode')) return '#FFA116';
  if (p.includes('codeforces')) return '#1f8bcb';
  if (p.includes('codechef')) return '#5D4037';
  if (p.includes('hackerrank')) return '#2EC866';
  if (p.includes('gfg') || p.includes('geeks')) return '#2F8D46';
  if (p.includes('atcoder')) return '#222222';
  return '#6366f1';
};

const getGoogleCalendarUrl = (event) => {
  const text = encodeURIComponent(event.title || event.summary || '');
  const details = encodeURIComponent(event.description || '');
  const location = encodeURIComponent(event.location || event.platform || 'Online');
  const formatGoogleDate = (dateObj) => new Date(dateObj).toISOString().replace(/-|:|\.\d\d\d/g, '');
  const startDate = formatGoogleDate(event.start);
  const endDate = event.end ? formatGoogleDate(event.end) : startDate;
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${text}&dates=${startDate}/${endDate}&details=${details}&location=${location}`;
};

const formatTime = (d) => new Date(d).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });

export const CodingContestsPanel = ({ contests = [], search = '', isLoading = false }) => {
  const [platformFilter, setPlatformFilter] = useState('All');
  const platforms = ['All', 'LeetCode', 'Codeforces', 'CodeChef', 'GeeksForGeeks', 'HackerRank'];

  const filteredContests = useMemo(() => {
    const now = new Date();
    return contests
      .filter((c) => new Date(c.end || c.start) >= now)
      .filter((c) => {
        if (platformFilter !== 'All') {
          const p = (c.platform || '').toLowerCase();
          if (platformFilter === 'GeeksForGeeks') {
            if (!p.includes('geeks') && !p.includes('gfg')) return false;
          } else if (!p.includes(platformFilter.toLowerCase())) {
            return false;
          }
        }
        if (search.trim()) {
          const q = search.toLowerCase();
          return (
            c.summary?.toLowerCase().includes(q) ||
            c.platform?.toLowerCase().includes(q) ||
            c.description?.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => new Date(a.start) - new Date(b.start));
  }, [contests, platformFilter, search]);

  return (
    <div className="w-full min-h-[380px] lg:min-h-0 lg:h-full flex flex-col rounded-2xl border border-gray-200/80 dark:border-gray-800 bg-white dark:bg-gray-900 shadow-sm overflow-hidden">
      {/* Header + Platform Filter Pills */}
      <div className="p-4 border-b border-gray-100 dark:border-gray-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0 bg-gray-50/50 dark:bg-gray-800/30">
        <div className="flex items-center gap-2">
          <div className="p-2 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400">
            <Code2 className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm sm:text-base font-bold text-gray-900 dark:text-white">
              Coding & Contests
            </h2>
            <p className="text-[11px] text-gray-500 dark:text-gray-400">
              Live programming contests synced into your virtual calendar
            </p>
          </div>
        </div>

        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200/80 dark:border-amber-800/70 text-xs font-bold text-amber-700 dark:text-amber-300 tabular-nums self-start sm:self-auto">
          {filteredContests.length} upcoming
        </span>
      </div>

      {/* Platform Filter Strip */}
      <div className="px-4 py-2.5 border-b border-gray-100 dark:border-gray-800 flex items-center gap-1.5 overflow-x-auto scrollbar-none shrink-0">
        {platforms.map((plat) => {
          const isActive = platformFilter === plat;
          return (
            <button
              key={plat}
              type="button"
              onClick={() => setPlatformFilter(plat)}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-semibold whitespace-nowrap transition-all ${
                isActive
                  ? 'bg-amber-500 text-white shadow-xs'
                  : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-200/70 dark:hover:bg-gray-700'
              }`}
            >
              {plat !== 'All' && <PlatformIcon platform={plat} className="w-3.5 h-3.5" />}
              <span>{plat}</span>
            </button>
          );
        })}
      </div>

      {/* Scrollable Contests Cards */}
      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-4">
        {isLoading && filteredContests.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-32 rounded-2xl bg-gray-100 dark:bg-gray-800/50 animate-pulse" />
            ))}
          </div>
        ) : filteredContests.length === 0 ? (
          <div className="py-12 text-center">
            <Code2 className="w-8 h-8 text-gray-400 mx-auto mb-2 opacity-60" />
            <p className="text-sm font-semibold text-gray-700 dark:text-gray-200">No upcoming coding contests found</p>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
              Try selecting another platform or clearing your search query.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredContests.map((c, idx) => {
              const dateStr = new Date(c.start).toLocaleDateString('en-US', {
                month: 'short',
                day: 'numeric',
                year: 'numeric'
              });
              return (
                <div
                  key={c._id || `${c.platform}_${c.summary}_${idx}`}
                  className="flex flex-col justify-between bg-gray-50/70 dark:bg-gray-800/40 border border-gray-200/80 dark:border-gray-700/60 rounded-2xl p-4 hover:border-amber-300 dark:hover:border-amber-700/70 transition-all shadow-xs"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                          style={{ background: getPlatformColor(c.platform) }}
                        />
                        <span className="text-xs font-medium text-gray-500 dark:text-gray-400 truncate flex items-center gap-1">
                          <Clock className="w-3 h-3 flex-shrink-0" />
                          {dateStr} • {formatTime(c.start)} – {formatTime(c.end)}
                        </span>
                      </div>
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 shrink-0">
                        {c.platform || 'Contest'}
                      </span>
                    </div>

                    <div className="flex items-start gap-2.5 mb-3">
                      <div className="p-2 rounded-xl bg-white dark:bg-gray-800 border border-gray-200/70 dark:border-gray-700 flex-shrink-0">
                        <PlatformIcon platform={c.platform} className="w-4 h-4" />
                      </div>
                      <h4 className="font-bold text-sm text-gray-900 dark:text-white leading-snug line-clamp-2">
                        {c.summary}
                      </h4>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-gray-200/70 dark:border-gray-700/60">
                    <button
                      type="button"
                      onClick={() => {
                        const safeCalUrl = getSafeExternalUrl(getGoogleCalendarUrl(c));
                        if (safeCalUrl) window.open(safeCalUrl, '_blank', 'noopener,noreferrer');
                      }}
                      className="inline-flex items-center text-xs font-semibold text-amber-700 dark:text-amber-400 hover:text-amber-800 dark:hover:text-amber-300 transition-colors"
                    >
                      <CalendarIcon className="w-3.5 h-3.5 mr-1.5" />
                      <span>Add to Calendar</span>
                    </button>

                    {getSafeExternalUrl(c.externalLink) && (
                      <a
                        href={getSafeExternalUrl(c.externalLink)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-semibold text-gray-600 dark:text-gray-300 hover:text-primary-600 dark:hover:text-primary-400 transition-colors"
                      >
                        <span>Open</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export const CommunityEventsPanel = ({
  events = [],
  search = '',
  isCalendarConnected = false,
  onOpenCreateModal,
  onRefreshEvents
}) => {
  const { user } = useAuth();
  const confirm = useConfirm();
  const exportAlumnexEventMutation = useExportAlumnexEvent();
  const [busyEventId, setBusyEventId] = useState(null);
  const currentUserId = user?._id || user?.id;

  const filteredEvents = useMemo(() => {
    const now = new Date();
    return events
      .filter((e) => new Date(e.endDate || e.startDate) >= now)
      .filter((e) => {
        if (!search.trim()) return true;
        const q = search.toLowerCase();
        return (
          e.title?.toLowerCase().includes(q) ||
          e.description?.toLowerCase().includes(q) ||
          e.location?.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => new Date(a.startDate) - new Date(b.startDate));
  }, [events, search]);

  const handleRegisterToggle = async (eventItem) => {
    if (!eventItem?._id) return;
    const isRegistered = Boolean(
      eventItem.registrations?.some((r) => String(r.user?._id || r.user) === String(currentUserId))
    );
    setBusyEventId(eventItem._id);
    try {
      if (isRegistered) {
        await api.delete(`/events/${eventItem._id}/register`);
        notify.info('Event registration cancelled.');
      } else {
        await api.post(`/events/${eventItem._id}/register`);
        notify.success('Registered for event.');
      }
      if (onRefreshEvents) await onRefreshEvents();
    } catch (error) {
      notify.fromError(error, 'Failed to update registration.');
    } finally {
      setBusyEventId(null);
    }
  };

  const handleDeleteEvent = async (eventId) => {
    const ok = await confirm({
      title: 'Delete Community Event',
      description: 'Are you sure you want to delete this community event? This action cannot be undone.',
      confirmLabel: 'Delete Event',
      variant: 'danger',
    });
    if (!ok) return;
    setBusyEventId(eventId);
    try {
      await api.delete(`/events/${eventId}`);
      notify.success('Event deleted successfully.');
      if (onRefreshEvents) await onRefreshEvents();
    } catch (error) {
      notify.fromError(error, 'Failed to delete event.');
    } finally {
      setBusyEventId(null);
    }
  };

  return (
    <div className="w-full min-h-[380px] lg:min-h-0 lg:h-full flex flex-col rounded-2xl border border-gray-200/80 dark:border-gray-800 bg-white dark:bg-gray-900 shadow-sm overflow-hidden">
      <div className="p-4 border-b border-gray-100 dark:border-gray-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0 bg-gray-50/50 dark:bg-gray-800/30">
        <div className="flex items-center gap-2">
          <div className="p-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400">
            <CalendarIcon className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm sm:text-base font-bold text-gray-900 dark:text-white">
              Community Events
            </h2>
            <p className="text-[11px] text-gray-500 dark:text-gray-400">
              Alumni webinars, workshops, meetups & RSVP management
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="inline-flex items-center px-3 py-1 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200/80 dark:border-indigo-800/70 text-xs font-bold text-indigo-700 dark:text-indigo-300 tabular-nums">
            {filteredEvents.length} upcoming
          </span>
          {(user?.role === 'admin' || user?.role === 'alumni') && onOpenCreateModal && (
            <button
              type="button"
              onClick={onOpenCreateModal}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-xs transition-all"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Event</span>
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-4">
        {filteredEvents.length === 0 ? (
          <div className="py-12 text-center">
            <CalendarIcon className="w-8 h-8 text-gray-400 mx-auto mb-2 opacity-60" />
            <p className="text-sm font-semibold text-gray-700 dark:text-gray-200">No upcoming community events</p>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
              Community events posted by alumni and admins will appear here.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredEvents.map((e) => {
              const organizerId = e.organizer?._id || e.organizer;
              const isOwner = Boolean(currentUserId && organizerId && String(organizerId) === String(currentUserId));
              const isRegistered = Boolean(
                e.registrations?.some((r) => String(r.user?._id || r.user) === String(currentUserId))
              );
              const dateStr = new Date(e.startDate).toLocaleDateString('en-US', {
                month: 'short',
                day: 'numeric',
                year: 'numeric'
              });

              return (
                <div
                  key={e._id}
                  className="flex flex-col justify-between bg-gray-50/70 dark:bg-gray-800/40 border border-gray-200/80 dark:border-gray-700/60 rounded-2xl p-4 hover:border-indigo-300 dark:hover:border-indigo-700/70 transition-all shadow-xs"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="text-xs font-medium text-gray-500 dark:text-gray-400 flex items-center gap-1">
                        <Clock className="w-3 h-3 text-indigo-500" />
                        {dateStr} • {formatTime(e.startDate)} – {formatTime(e.endDate || e.startDate)}
                      </span>
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 capitalize">
                        {e.eventType?.replace('_', ' ') || 'Event'}
                      </span>
                    </div>

                    <h4 className="font-bold text-sm text-gray-900 dark:text-white leading-snug mb-1">
                      {e.title}
                    </h4>

                    {e.organizer?.name && (
                      <p className="text-[11px] text-gray-500 dark:text-gray-400 mb-2 flex items-center gap-1">
                        <UserIcon className="w-3 h-3" />
                        <span>Hosted by {e.organizer.name}</span>
                      </p>
                    )}

                    {e.description && (
                      <p className="text-xs text-gray-600 dark:text-gray-300 line-clamp-2 mb-2.5 leading-relaxed">
                        {e.description}
                      </p>
                    )}

                    {e.location && (
                      <p className="text-xs text-gray-500 dark:text-gray-400 flex items-center gap-1 mb-3 truncate">
                        <MapPin className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                        <span className="truncate">
                          {e.location}
                          {e.isVirtual ? ' (Virtual)' : ''}
                        </span>
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-gray-200/70 dark:border-gray-700/60 flex-wrap">
                    <button
                      type="button"
                      onClick={() => {
                        if (isCalendarConnected) {
                          exportAlumnexEventMutation.mutate({ eventId: e._id });
                        } else {
                          window.open(getGoogleCalendarUrl({ ...e, start: e.startDate, end: e.endDate || e.startDate }), '_blank', 'noreferrer');
                        }
                      }}
                      disabled={exportAlumnexEventMutation.isLoading}
                      className="inline-flex items-center text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors disabled:opacity-50"
                    >
                      <CalendarIcon className="w-3.5 h-3.5 mr-1.5" />
                      <span>{isCalendarConnected ? 'Add to Google Calendar' : 'Add to Calendar'}</span>
                    </button>

                    <div className="flex items-center gap-2">
                      {e.isRegistrationRequired !== false && (
                        <button
                          type="button"
                          onClick={() => handleRegisterToggle(e)}
                          disabled={busyEventId === e._id}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors disabled:opacity-50 ${
                            isRegistered
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                              : 'bg-indigo-600 text-white hover:bg-indigo-700'
                          }`}
                        >
                          {isRegistered && <CheckCircle2 className="w-3 h-3" />}
                          <span>{isRegistered ? 'Registered' : 'RSVP'}</span>
                        </button>
                      )}

                      {isOwner && (
                        <button
                          type="button"
                          onClick={() => handleDeleteEvent(e._id)}
                          disabled={busyEventId === e._id}
                          aria-label={`Delete event ${e.title}`}
                          className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors disabled:opacity-50"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export const CreateCommunityEventModal = ({ isOpen, onClose, onCreated }) => {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formData, setFormData] = useState({
    title: '',
    description: '',
    startDate: '',
    endDate: '',
    location: '',
    eventType: 'webinar',
    category: 'technology',
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    isVirtual: false,
    isRegistrationRequired: true,
    isFree: true
  });

  if (!isOpen) return null;

  const handleCreateEvent = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (formData.startDate && formData.endDate && new Date(formData.endDate) <= new Date(formData.startDate)) {
      notify.warning('Event end time must be after start time.');
      return;
    }
    setIsSubmitting(true);
    try {
      await api.post('/events', formData);
      notify.success('Event created successfully.');
      setFormData({
        title: '',
        description: '',
        startDate: '',
        endDate: '',
        location: '',
        eventType: 'webinar',
        category: 'technology',
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
        isVirtual: false,
        isRegistrationRequired: true,
        isFree: true
      });
      if (onCreated) await onCreated();
      onClose();
    } catch (error) {
      const firstErr = error.response?.data?.errors?.[0]?.msg;
      if (firstErr) {
        notify.error(firstErr);
      } else {
        notify.fromError(error, 'Failed to create event.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm overflow-y-auto">
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.95 }}
          className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-gray-200 dark:border-gray-800 overflow-hidden my-8"
        >
          <div className="p-6 border-b border-gray-100 dark:border-gray-800 flex items-center justify-between">
            <h2 className="text-xl font-bold text-gray-900 dark:text-white">Create Community Event</h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="p-2 rounded-full hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
            >
              <X className="w-5 h-5 text-gray-500" />
            </button>
          </div>
          <form onSubmit={handleCreateEvent} className="p-6 space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Event Title</label>
              <input
                type="text"
                required
                minLength={5}
                maxLength={100}
                value={formData.title}
                onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                className="w-full px-4 py-2 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none dark:text-white"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Description</label>
              <textarea
                required
                minLength={20}
                maxLength={2000}
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                className="w-full px-4 py-2 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none dark:text-white resize-none"
                rows="3"
              />
              <div className="text-right text-xs text-gray-500 dark:text-gray-400 mt-1">
                {formData.description.length} / 2000
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Start Date</label>
                <input
                  type="datetime-local"
                  required
                  value={formData.startDate}
                  onChange={(e) => setFormData({ ...formData, startDate: e.target.value })}
                  className="w-full px-4 py-2 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none dark:text-white [color-scheme:light] dark:[color-scheme:dark]"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">End Date</label>
                <input
                  type="datetime-local"
                  required
                  value={formData.endDate}
                  onChange={(e) => setFormData({ ...formData, endDate: e.target.value })}
                  className="w-full px-4 py-2 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none dark:text-white [color-scheme:light] dark:[color-scheme:dark]"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Location / Platform</label>
                <input
                  type="text"
                  required
                  value={formData.location}
                  onChange={(e) => setFormData({ ...formData, location: e.target.value })}
                  className="w-full px-4 py-2 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none dark:text-white"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Event Type</label>
                <select
                  value={formData.eventType}
                  onChange={(e) => setFormData({ ...formData, eventType: e.target.value })}
                  className="w-full px-4 py-2 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none dark:text-white"
                >
                  <option value="webinar">Webinar</option>
                  <option value="workshop">Workshop</option>
                  <option value="conference">Conference</option>
                  <option value="meetup">Meetup</option>
                  <option value="hackathon">Hackathon</option>
                  <option value="career_fair">Career Fair</option>
                  <option value="other">Other</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-4 pt-2">
              <label className="flex items-center space-x-2 text-sm font-medium text-gray-700 dark:text-gray-300">
                <input
                  type="checkbox"
                  checked={formData.isVirtual}
                  onChange={(e) => setFormData({ ...formData, isVirtual: e.target.checked })}
                  className="rounded text-indigo-600 focus:ring-indigo-500"
                />
                <span>Is Virtual?</span>
              </label>
              <label className="flex items-center space-x-2 text-sm font-medium text-gray-700 dark:text-gray-300">
                <input
                  type="checkbox"
                  checked={formData.isRegistrationRequired}
                  onChange={(e) => setFormData({ ...formData, isRegistrationRequired: e.target.checked })}
                  className="rounded text-indigo-600 focus:ring-indigo-500"
                />
                <span>Requires Reg?</span>
              </label>
              <label className="flex items-center space-x-2 text-sm font-medium text-gray-700 dark:text-gray-300">
                <input
                  type="checkbox"
                  checked={formData.isFree}
                  onChange={(e) => setFormData({ ...formData, isFree: e.target.checked })}
                  className="rounded text-indigo-600 focus:ring-indigo-500"
                />
                <span>Is Free?</span>
              </label>
            </div>
            <div className="pt-4 flex gap-3">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 py-2.5 px-4 text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-800 rounded-xl hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="flex-1 py-2.5 px-4 text-white bg-indigo-600 rounded-xl hover:bg-indigo-700 transition-colors font-semibold disabled:opacity-50"
              >
                {isSubmitting ? 'Creating...' : 'Create Event'}
              </button>
            </div>
          </form>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};

export default CodingContestsPanel;
