import React, { useState, useMemo } from 'react';
import { useQuery, useQueryClient } from 'react-query';
import {
  Search,
  ChevronDown,
  ExternalLink,
  Calendar as CalendarIcon,
  MapPin,
  Plus,
  X,
  Trash2,
  CheckCircle2,
  User as UserIcon,
  Clock
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { api } from '../../utils/api';
import PlatformIcon from '../PlatformIcon';
import { useAuth } from '../../contexts/AuthContext';
import { useExportAlumnexEvent } from '../../hooks/useGoogleCalendar';
import toast from 'react-hot-toast';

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
  const text = encodeURIComponent(event.title || '');
  const details = encodeURIComponent(event.description || '');
  const location = encodeURIComponent(event.location || event.platform || 'Online');
  const formatGoogleDate = (dateObj) => dateObj.toISOString().replace(/-|:|\.\d\d\d/g, '');
  const startDate = formatGoogleDate(event.start);
  const endDate = event.end ? formatGoogleDate(event.end) : startDate;
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${text}&dates=${startDate}/${endDate}&details=${details}&location=${location}`;
};

const EventsHubSection = ({ isCalendarConnected = false }) => {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const exportAlumnexEventMutation = useExportAlumnexEvent();

  const [search, setSearch] = useState('');
  const [platformFilter, setPlatformFilter] = useState('All');
  const [showPlatformDropdown, setShowPlatformDropdown] = useState(false);

  // Create Alumnex Event modal state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [busyEventId, setBusyEventId] = useState(null);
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

  const platformsList = ['All', 'Events', 'LeetCode', 'Codeforces', 'CodeChef', 'GeeksForGeeks', 'HackerRank'];

  // Fetch local events
  const { data: eventsData, isLoading: eventsLoading, refetch: refetchEvents } = useQuery(
    ['events'],
    () => api.get('/events', { params: { limit: 100 } }),
    { keepPreviousData: true }
  );

  // Fetch local contests
  const { data: contestsData, isLoading: localLoading } = useQuery(
    ['contests'],
    () => api.get('/contests', { params: { limit: 100 } }),
    { keepPreviousData: true }
  );

  // Fetch external contests
  const { data: externalContests, isLoading: externalLoading } = useQuery(
    ['external-contests'],
    async () => {
      try {
        const response = await api.get('/contests/external');
        return response.contests || response.data?.contests || [];
      } catch (err) {
        return [];
      }
    },
    { refetchOnWindowFocus: false }
  );

  const allItems = useMemo(() => {
    const evts = (eventsData?.data?.events || []).map((e) => ({
      ...e,
      isEvent: true,
      platform: 'Event',
      start: new Date(e.startDate),
      end: new Date(e.endDate || e.startDate)
    }));

    const locContests = (contestsData?.data?.contests || []).map((c) => ({
      ...c,
      isEvent: false,
      start: new Date(c.startDate),
      end: new Date(c.endDate || c.startDate)
    }));

    const extContests = (externalContests || []).map((c) => ({
      ...c,
      isEvent: false,
      start: new Date(c.startDate),
      end: new Date(c.endDate || c.startDate)
    }));

    let combined = [...evts, ...locContests, ...extContests];

    if (search.trim()) {
      const q = search.toLowerCase();
      combined = combined.filter(
        (c) =>
          c.title?.toLowerCase().includes(q) ||
          c.platform?.toLowerCase().includes(q) ||
          c.location?.toLowerCase().includes(q) ||
          c.description?.toLowerCase().includes(q)
      );
    }

    if (platformFilter !== 'All') {
      if (platformFilter === 'Events') {
        combined = combined.filter((c) => c.isEvent);
      } else {
        combined = combined.filter(
          (c) =>
            c.platform?.toLowerCase().includes(platformFilter.toLowerCase()) ||
            (platformFilter === 'GeeksForGeeks' && c.platform?.toLowerCase().includes('gfg'))
        );
      }
    }

    return combined.sort((a, b) => a.start - b.start);
  }, [eventsData, contestsData, externalContests, search, platformFilter]);

  const upcomingItemsGrouped = useMemo(() => {
    const grouped = {};
    const now = new Date();
    const upcoming = allItems.filter((c) => c.end > now);
    upcoming.forEach((c) => {
      const dateStr = c.start.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric'
      });
      if (!grouped[dateStr]) grouped[dateStr] = [];
      grouped[dateStr].push(c);
    });
    return grouped;
  }, [allItems]);

  const formatTime = (d) => d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });

  const currentUserId = user?._id || user?.id;

  const handleCreateEvent = async (e) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      await api.post('/events', formData);
      toast.success('Event created successfully!');
      setShowCreateModal(false);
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
      await refetchEvents();
      queryClient.invalidateQueries(['googleCalendarEvents']);
    } catch (error) {
      const firstErr = error.response?.data?.errors?.[0]?.msg;
      toast.error(firstErr || error.response?.data?.message || 'Failed to create event');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRegisterToggle = async (eventItem) => {
    if (!eventItem?._id) return;
    const isRegistered = Boolean(
      eventItem.registrations?.some((r) => String(r.user?._id || r.user) === String(currentUserId))
    );
    setBusyEventId(eventItem._id);
    try {
      if (isRegistered) {
        await api.delete(`/events/${eventItem._id}/register`);
        toast.success('Registration cancelled');
      } else {
        await api.post(`/events/${eventItem._id}/register`);
        toast.success('Registered for event!');
      }
      await refetchEvents();
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to update registration');
    } finally {
      setBusyEventId(null);
    }
  };

  const handleDeleteEvent = async (eventId) => {
    if (!window.confirm('Are you sure you want to delete this community event?')) return;
    setBusyEventId(eventId);
    try {
      await api.delete(`/events/${eventId}`);
      toast.success('Event deleted successfully');
      await refetchEvents();
      queryClient.invalidateQueries(['googleCalendarEvents']);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to delete event');
    } finally {
      setBusyEventId(null);
    }
  };

  const isLoadingSection = eventsLoading || localLoading || externalLoading;
  const upcomingCount = Object.values(upcomingItemsGrouped).reduce((sum, list) => sum + list.length, 0);

  return (
    <section
      id="events-hub-section"
      aria-labelledby="events-hub-heading"
      className="w-full rounded-3xl border border-gray-200/80 dark:border-gray-800 bg-white/90 dark:bg-gray-900/80 backdrop-blur-xl shadow-sm p-5 sm:p-6 space-y-6"
    >
      {/* Section Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-gray-200/70 dark:border-gray-800">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 id="events-hub-heading" className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white tracking-tight">
              Events & Coding Contests
            </h2>
            <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
              {upcomingCount} upcoming
            </span>
          </div>
          <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400 mt-1">
            Discover alumni community events, coding contests, RSVP, and export to Google Calendar.
          </p>
        </div>

        {(user?.role === 'admin' || user?.role === 'alumni') && (
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs sm:text-sm font-bold shadow-md shadow-indigo-500/20 transition-all active:scale-95 shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Create Community Event</span>
          </button>
        )}
      </div>

      {/* Search & Platform Filter Controls */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            type="text"
            placeholder="Search Events & Contests..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-9 py-2.5 bg-gray-50 dark:bg-gray-800/80 border border-gray-200 dark:border-gray-700/80 rounded-xl text-sm text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 shadow-sm"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear events search"
              className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="relative w-full sm:w-64">
          <button
            type="button"
            onClick={() => setShowPlatformDropdown((prev) => !prev)}
            className="w-full bg-gray-50 dark:bg-gray-800/80 border border-gray-200 dark:border-gray-700/80 text-gray-700 dark:text-gray-200 rounded-xl px-4 py-2.5 text-sm font-medium flex items-center justify-between hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors shadow-sm"
          >
            <span>{platformFilter === 'All' ? 'All Events & Platforms' : platformFilter}</span>
            <ChevronDown className={`w-4 h-4 text-gray-400 transition-transform ${showPlatformDropdown ? 'rotate-180' : ''}`} />
          </button>

          <AnimatePresence>
            {showPlatformDropdown && (
              <motion.div
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                className="absolute top-full left-0 w-full mt-2 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl shadow-xl overflow-hidden z-30"
              >
                {platformsList.map((plat) => (
                  <button
                    key={plat}
                    type="button"
                    onClick={() => {
                      setPlatformFilter(plat);
                      setShowPlatformDropdown(false);
                    }}
                    className={`w-full text-left px-4 py-2.5 text-sm transition-colors ${
                      platformFilter === plat
                        ? 'bg-indigo-50 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 font-semibold'
                        : 'text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700/60'
                    }`}
                  >
                    {plat}
                  </button>
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Upcoming Events & Contests Grouped List */}
      {isLoadingSection && upcomingCount === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-44 rounded-2xl bg-gray-100 dark:bg-gray-800/50 animate-pulse border border-gray-200/70 dark:border-gray-800" />
          ))}
        </div>
      ) : Object.keys(upcomingItemsGrouped).length > 0 ? (
        <div className="space-y-6">
          {Object.entries(upcomingItemsGrouped).map(([dateStr, items]) => (
            <div key={dateStr} className="space-y-3">
              <div className="flex items-center gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                  {dateStr}
                </h3>
                <div className="h-px flex-1 bg-gray-200/70 dark:bg-gray-800" />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {items.map((c, idx) => {
                  const organizerId = c.organizer?._id || c.organizer;
                  const isOwner = Boolean(c.isEvent && currentUserId && organizerId && String(organizerId) === String(currentUserId));
                  const isRegistered = Boolean(
                    c.isEvent && c.registrations?.some((r) => String(r.user?._id || r.user) === String(currentUserId))
                  );
                  const eventLink = c.externalLink || c.meetingLink;

                  return (
                    <div
                      key={c._id || `${c.platform}_${c.title}_${idx}`}
                      className="flex flex-col justify-between bg-gray-50/70 dark:bg-gray-800/40 border border-gray-200/80 dark:border-gray-700/60 rounded-2xl p-4 hover:border-indigo-300 dark:hover:border-indigo-700/70 transition-all shadow-xs"
                    >
                      <div>
                        {/* Meta top bar */}
                        <div className="flex items-center justify-between gap-2 mb-2.5">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                              style={{ background: getPlatformColor(c.platform) }}
                            />
                            <span className="text-xs font-medium text-gray-500 dark:text-gray-400 truncate flex items-center gap-1">
                              <Clock className="w-3 h-3 flex-shrink-0" />
                              {formatTime(c.start)} – {formatTime(c.end)}
                            </span>
                          </div>
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 capitalize flex-shrink-0">
                            {c.isEvent ? (c.eventType?.replace('_', ' ') || 'Event') : (c.platform || 'Contest')}
                          </span>
                        </div>

                        {/* Title */}
                        <div className="flex items-start gap-2.5 mb-2">
                          {c.isEvent ? (
                            <div className="p-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex-shrink-0">
                              <CalendarIcon className="w-4 h-4" />
                            </div>
                          ) : (
                            <div className="p-2 rounded-xl bg-white dark:bg-gray-800 border border-gray-200/70 dark:border-gray-700 flex-shrink-0">
                              <PlatformIcon platform={c.platform} className="w-4 h-4" />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <h4 className="font-bold text-sm text-gray-900 dark:text-white leading-snug line-clamp-2">
                              {c.title}
                            </h4>
                            {c.isEvent && c.organizer?.name && (
                              <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5 flex items-center gap-1 truncate">
                                <UserIcon className="w-3 h-3 flex-shrink-0" />
                                <span>Hosted by {c.organizer.name}</span>
                              </p>
                            )}
                          </div>
                        </div>

                        {c.isEvent && c.description && (
                          <p className="text-xs text-gray-600 dark:text-gray-300 line-clamp-2 mb-2.5 leading-relaxed">
                            {c.description}
                          </p>
                        )}

                        {c.location && (
                          <p className="text-xs text-gray-500 dark:text-gray-400 flex items-center gap-1 mb-3 truncate">
                            <MapPin className="w-3.5 h-3.5 flex-shrink-0 text-indigo-500" />
                            <span className="truncate">
                              {c.location}
                              {c.isVirtual ? ' (Virtual)' : ''}
                            </span>
                          </p>
                        )}
                      </div>

                      {/* Footer Actions */}
                      <div className="flex items-center justify-between gap-2 pt-3 border-t border-gray-200/70 dark:border-gray-700/60 flex-wrap">
                        <button
                          type="button"
                          onClick={() => {
                            if (c.isEvent && c._id && isCalendarConnected) {
                              exportAlumnexEventMutation.mutate({ eventId: c._id });
                            } else {
                              window.open(getGoogleCalendarUrl(c), '_blank', 'noreferrer');
                            }
                          }}
                          disabled={exportAlumnexEventMutation.isLoading}
                          className="inline-flex items-center text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors disabled:opacity-50"
                        >
                          <CalendarIcon className="w-3.5 h-3.5 mr-1.5" />
                          <span>{c.isEvent && isCalendarConnected ? 'Add to Google Calendar' : 'Add to Calendar'}</span>
                        </button>

                        <div className="flex items-center gap-2">
                          {c.isEvent && c._id && c.isRegistrationRequired !== false && (
                            <button
                              type="button"
                              onClick={() => handleRegisterToggle(c)}
                              disabled={busyEventId === c._id}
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
                              onClick={() => handleDeleteEvent(c._id)}
                              disabled={busyEventId === c._id}
                              aria-label={`Delete event ${c.title}`}
                              title="Delete Event"
                              className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors disabled:opacity-50"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}

                          {eventLink && (
                            <a
                              href={eventLink}
                              target="_blank"
                              rel="noreferrer"
                              aria-label={`Open external link for ${c.title}`}
                              className="p-1.5 rounded-lg text-gray-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
                            >
                              <ExternalLink className="w-4 h-4" />
                            </a>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="text-center py-10 px-4 bg-gray-50/70 dark:bg-gray-800/30 rounded-2xl border border-dashed border-gray-200 dark:border-gray-700">
          <CalendarIcon className="w-8 h-8 text-gray-400 mx-auto mb-2 opacity-60" />
          <p className="text-sm font-semibold text-gray-700 dark:text-gray-200">No upcoming events or contests found</p>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
            Try clearing your filters or create a new community event.
          </p>
        </div>
      )}

      {/* Create Community Event Modal */}
      <AnimatePresence>
        {showCreateModal && (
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
                  onClick={() => setShowCreateModal(false)}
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
                    onClick={() => setShowCreateModal(false)}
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
        )}
      </AnimatePresence>
    </section>
  );
};

export default EventsHubSection;
