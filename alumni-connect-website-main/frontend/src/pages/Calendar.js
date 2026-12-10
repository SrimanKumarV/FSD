import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { useQuery } from 'react-query';
import { api } from '../utils/api';
import { 
  useGoogleCalendarStatus, 
  useGoogleCalendarEvents, 
  useGoogleCalendarSync, 
  useCreateGoogleCalendarEvent, 
  useDeleteGoogleCalendarEvent,
  useExportAlumnexEvent
} from '../hooks/useGoogleCalendar';
import { useSocket } from '../contexts/SocketContext';
import CalendarHeader from '../components/calendar/CalendarHeader';
import CalendarToolbar from '../components/calendar/CalendarToolbar';
import CalendarView from '../components/calendar/CalendarView';
import CalendarConnectCard from '../components/calendar/CalendarConnectCard';
import CalendarEventModal from '../components/calendar/CalendarEventModal';
import CreateCalendarEventModal from '../components/calendar/CreateCalendarEventModal';
import CalendarSettings from '../components/calendar/CalendarSettings';
import UpcomingEvents from '../components/calendar/UpcomingEvents';
import EventsHubSection from '../components/calendar/EventsHubSection';
import toast from 'react-hot-toast';
import { addMonths, subMonths, addWeeks, subWeeks, addDays, subDays } from 'date-fns';
import { AlertCircle, Calendar as CalendarIcon, ExternalLink, RefreshCw } from 'lucide-react';

const Calendar = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { socket } = useSocket();
  const [oauthNotice, setOauthNotice] = useState(null);

  // URL query param notifications
  useEffect(() => {
    if (searchParams.get('connected') === 'true') {
      toast.success('Google Calendar connected successfully!', { icon: '📅' });
      searchParams.delete('connected');
      setSearchParams(searchParams, { replace: true });
    }
    const err = searchParams.get('error');
    const category = searchParams.get('category') || searchParams.get('error_category');
    const statusParam = searchParams.get('status');
    if (err || statusParam) {
      if (category === 'user_action' || category === 'user_denied' || statusParam?.includes('cancelled')) {
        toast("No problem — your Google Calendar wasn't connected. You can connect it anytime from Settings.", { icon: 'ℹ️' });
      } else if (category === 'authorization' || statusParam?.includes('reauth')) {
        toast.error('Your Google Calendar connection needs to be renewed. Reconnect to continue syncing.');
      } else {
        toast('Calendar connection is temporarily unavailable. We\'ll try again automatically.', { icon: 'ℹ️' });
      }
      searchParams.delete('error');
      searchParams.delete('error_category');
      searchParams.delete('category');
      searchParams.delete('status');
      searchParams.delete('ref');
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  // View state: 'month' | 'week' | 'day' | 'agenda'
  const isMobileInitial = typeof window !== 'undefined' && window.innerWidth < 768;
  const [view, setView] = useState(isMobileInitial ? 'agenda' : 'month');
  const [currentDate, setCurrentDate] = useState(new Date());

  // Filter & Search state
  const [search, setSearch] = useState('');
  const [activeFilter, setActiveFilter] = useState('all');

  // Modals state
  const [selectedEvent, setSelectedEvent] = useState(null);
  const [isDetailsModalOpen, setIsDetailsModalOpen] = useState(false);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  // Queries & Mutations
  const { data: statusData, isLoading: loadingStatus, refetch: refetchStatus } = useGoogleCalendarStatus();
  const { data: rawEvents = [], isLoading: loadingEvents, refetch: refetchEvents } = useGoogleCalendarEvents();
  const { data: alumnexEventsResp } = useQuery(
    ['events'],
    () => api.get('/events', { params: { limit: 100 } }),
    { keepPreviousData: true }
  );
  const syncMutation = useGoogleCalendarSync();
  const createEventMutation = useCreateGoogleCalendarEvent();
  const deleteEventMutation = useDeleteGoogleCalendarEvent();
  const exportAlumnexEventMutation = useExportAlumnexEvent();

  const isConnected = Boolean(statusData?.connected);
  const isReauthRequired = statusData?.status === 'reauthorization_required';

  // Listen for realtime Socket.IO calendar updates
  useEffect(() => {
    if (socket) {
      const handleSync = () => {
        refetchEvents();
        refetchStatus();
      };
      socket.on('calendar:sync_completed', handleSync);
      return () => {
        socket.off('calendar:sync_completed', handleSync);
      };
    }
  }, [socket, refetchEvents, refetchStatus]);

  // Date navigation handlers
  const handlePrevious = () => {
    if (view === 'month') setCurrentDate(prev => subMonths(prev, 1));
    else if (view === 'week') setCurrentDate(prev => subWeeks(prev, 1));
    else setCurrentDate(prev => subDays(prev, 1));
  };

  const handleNext = () => {
    if (view === 'month') setCurrentDate(prev => addMonths(prev, 1));
    else if (view === 'week') setCurrentDate(prev => addWeeks(prev, 1));
    else setCurrentDate(prev => addDays(prev, 1));
  };

  const handleToday = () => {
    setCurrentDate(new Date());
  };

  const handleSelectDay = (day) => {
    setCurrentDate(day);
    if (window.innerWidth < 768) {
      setView('agenda');
    }
  };

  const handleSelectEvent = (event) => {
    setSelectedEvent(event);
    setIsDetailsModalOpen(true);
  };

  const handleCreateEventSubmit = async (eventData) => {
    await createEventMutation.mutateAsync(eventData);
    setIsCreateModalOpen(false);
  };

  const handleDeleteEvent = async (eventId) => {
    if (window.confirm('Are you sure you want to delete this event?')) {
      await deleteEventMutation.mutateAsync(eventId);
      setIsDetailsModalOpen(false);
    }
  };

  // Merge synced Google Calendar events with local Alumnex community events, then filter and deduplicate
  const filteredEvents = useMemo(() => {
    const seenEventKeys = new Set();
    const syncedAlumnexIds = new Set(
      rawEvents
        .map((evt) => evt.alumnexEventId?._id || evt.alumnexEventId)
        .filter(Boolean)
        .map(String)
    );

    const localAlumnexNormalized = (alumnexEventsResp?.data?.events || [])
      .filter((e) => !syncedAlumnexIds.has(String(e._id)))
      .map((e) => ({
        _id: `alumnex_${e._id}`,
        originalEventId: e._id,
        summary: e.title,
        description: e.description,
        location: e.location,
        start: e.startDate,
        end: e.endDate || e.startDate,
        eventType: 'alumnex_event',
        source: 'alumnex',
        isAlumnexOnly: true
      }));

    return [...rawEvents, ...localAlumnexNormalized].filter(evt => {
      // 1. Source / Type filter
      if (activeFilter === 'google' && evt.source !== 'google' && evt.eventType !== 'google') return false;
      if (activeFilter === 'alumnex_event' && evt.eventType !== 'alumnex_event') return false;
      if (activeFilter === 'mentorship' && evt.eventType !== 'mentorship') return false;
      if (activeFilter === 'career' && evt.eventType !== 'career') return false;

      // 2. Search filter
      if (search.trim()) {
        const query = search.toLowerCase();
        const titleMatch = evt.summary?.toLowerCase().includes(query);
        const descMatch = evt.description?.toLowerCase().includes(query);
        const locMatch = evt.location?.toLowerCase().includes(query);
        if (!titleMatch && !descMatch && !locMatch) return false;
      }

      // 3. Deduplicate identical events occurring on the same date (e.g. from multiple holiday subscriptions)
      const startDateStr = evt.start ? new Date(evt.start).toISOString().split('T')[0] : '';
      const dedupeKey = `${(evt.summary || '').trim().toLowerCase()}_${startDateStr}`;
      if (seenEventKeys.has(dedupeKey)) {
        return false;
      }
      seenEventKeys.add(dedupeKey);

      return true;
    });
  }, [rawEvents, alumnexEventsResp, activeFilter, search]);

  return (
    <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      {/* Page Title Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-gray-900 dark:text-white tracking-tight flex items-center gap-2.5">
            <CalendarIcon className="w-7 h-7 text-primary-600 dark:text-primary-400" />
            <span>Events</span>
          </h1>
          <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400 mt-1">
            Manage your schedule, Google Calendar sync, community events, and coding contests in one place.
          </p>
        </div>
        <a
          href="#events-hub-section"
          className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-xs font-bold transition-colors self-start sm:self-auto"
        >
          <CalendarIcon className="w-4 h-4" />
          <span>Browse Events & Contests</span>
        </a>
      </div>
      {/* 0. OAuth Status / Restriction Notice Banner */}
      {oauthNotice && (
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          className="p-4 sm:p-5 rounded-2xl bg-amber-500/10 border border-amber-500/30 backdrop-blur-md flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-xl bg-amber-500/20 text-amber-500 flex-shrink-0 mt-0.5">
              <AlertCircle className="w-5 h-5" />
            </div>
            <div>
              <h4 className="font-bold text-sm text-gray-900 dark:text-white">
                {oauthNotice.title}
              </h4>
              <p className="text-xs text-gray-600 dark:text-gray-300 mt-1 leading-relaxed max-w-2xl">
                {oauthNotice.message}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-shrink-0">
            {oauthNotice.actionUrl && (
              <a
                href={oauthNotice.actionUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold shadow-md shadow-amber-500/20 transition-all active:scale-95"
              >
                <span>{oauthNotice.actionText || 'Open Console'}</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
            <button
              type="button"
              onClick={() => setOauthNotice(null)}
              className="px-3 py-2 text-xs font-semibold text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
            >
              Dismiss
            </button>
          </div>
        </motion.div>
      )}

      {/* 1. Connection / Reauthorization Banner */}
      {(!isConnected || isReauthRequired) && (
        <CalendarConnectCard
          isReauth={isReauthRequired}
          onConnectSuccess={() => {
            refetchStatus();
            refetchEvents();
          }}
        />
      )}

      {/* 1b. Temporary Sync Status Notice (Non-intrusive, reassuring, user-safe) */}
      {isConnected && (statusData?.status === 'error' || statusData?.lastError) && (
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          className="p-4 sm:p-5 rounded-2xl bg-amber-500/10 border border-amber-500/20 backdrop-blur-md flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-xl bg-amber-500/20 text-amber-500 flex-shrink-0 mt-0.5">
              <AlertCircle className="w-5 h-5" />
            </div>
            <div>
              <h4 className="font-bold text-sm text-gray-900 dark:text-white">
                Calendar sync is temporarily delayed
              </h4>
              <p className="text-xs text-gray-600 dark:text-gray-300 mt-0.5 leading-relaxed max-w-2xl">
                Your existing calendar data is safe. We'll keep trying automatically, or you can update manually.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-shrink-0">
            <button
              type="button"
              onClick={() => syncMutation.mutate()}
              disabled={syncMutation.isLoading}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl text-xs font-bold text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 shadow-sm transition-all disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncMutation.isLoading ? 'animate-spin text-primary-500' : ''}`} />
              <span>{syncMutation.isLoading ? 'Updating...' : 'Try Again'}</span>
            </button>
          </div>
        </motion.div>
      )}

      {/* 2. Calendar Header */}
      <CalendarHeader
        currentDate={currentDate}
        view={view}
        onViewChange={setView}
        onPrevious={handlePrevious}
        onNext={handleNext}
        onToday={handleToday}
        onCreateEvent={() => setIsCreateModalOpen(true)}
        onOpenSettings={() => setIsSettingsOpen(true)}
        onSync={() => syncMutation.mutate()}
        isSyncing={syncMutation.isLoading}
        isConnected={isConnected}
        status={statusData?.status}
      />

      {/* 3. Toolbar & Filters */}
      <CalendarToolbar
        search={search}
        onSearchChange={setSearch}
        activeFilter={activeFilter}
        onFilterChange={setActiveFilter}
        eventCount={filteredEvents.length}
      />

      {/* 4. Main Calendar Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 items-start">
        {/* Calendar Core View (Takes 3 columns on desktop, full width on mobile) */}
        <div className="lg:col-span-3 min-w-0 w-full">
          <CalendarView
            view={view}
            currentDate={currentDate}
            events={filteredEvents}
            onSelectEvent={handleSelectEvent}
            onSelectDay={handleSelectDay}
          />
        </div>

        {/* Sidebar: Upcoming Schedule & Schedule Info */}
        <div className="lg:col-span-1 space-y-5 w-full">
          <UpcomingEvents
            events={filteredEvents}
            onSelectEvent={handleSelectEvent}
            maxItems={6}
          />
        </div>
      </div>

      {/* 5. Integrated Events & Coding Contests Section */}
      <EventsHubSection isCalendarConnected={isConnected} />

      {/* 6. Modals */}
      <CalendarEventModal
        event={selectedEvent}
        isOpen={isDetailsModalOpen}
        onClose={() => setIsDetailsModalOpen(false)}
        onDelete={handleDeleteEvent}
        isDeleting={deleteEventMutation.isLoading}
        onExportAlumnex={(eventId) => exportAlumnexEventMutation.mutate({ eventId })}
        isExporting={exportAlumnexEventMutation.isLoading}
        isCalendarConnected={isConnected}
      />

      <CreateCalendarEventModal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        onSubmit={handleCreateEventSubmit}
        isSubmitting={createEventMutation.isLoading}
        defaultDate={currentDate}
      />

      <CalendarSettings
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        status={statusData}
      />
    </div>
  );
};

export default Calendar;
