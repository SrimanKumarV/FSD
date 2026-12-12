import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from 'react-query';
import { motion } from 'framer-motion';
import { api } from '../utils/api';
import { getSafeExternalUrl } from '../utils/safeUrl';
import { useAuth } from '../contexts/AuthContext';
import { useConfirm } from '../contexts/ConfirmContext';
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
import {
  CodingContestsPanel,
  CommunityEventsPanel,
  CreateCommunityEventModal
} from '../components/calendar/EventsHubSection';
import toast from 'react-hot-toast';
import { addMonths, subMonths, addWeeks, subWeeks, addDays, subDays } from 'date-fns';
import { AlertCircle, ExternalLink, RefreshCw } from 'lucide-react';
import { getCachedSnapshot, getCachedSnapshotEntry, setCachedSnapshot } from '../utils/eventsCache';

const Calendar = () => {
  const { user } = useAuth();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const { socket } = useSocket();
  const [oauthNotice, setOauthNotice] = useState(null);
  const currentUserId = user?._id || user?.id || 'current';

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
        toast("Calendar connection is temporarily unavailable. We'll try again automatically.", { icon: 'ℹ️' });
      }
      searchParams.delete('error');
      searchParams.delete('error_category');
      searchParams.delete('category');
      searchParams.delete('status');
      searchParams.delete('ref');
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  // View / active section state: 'month' | 'week' | 'day' | 'agenda' | 'contests' | 'community'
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
  const [isCommunityCreateModalOpen, setIsCommunityCreateModalOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  // Google Calendar Queries & Mutations (backed by local cache + fast SWR revalidation)
  const { data: statusData, refetch: refetchStatus } = useGoogleCalendarStatus(currentUserId);
  const { data: rawEvents = [], refetch: refetchEvents } = useGoogleCalendarEvents({}, currentUserId);
  const syncMutation = useGoogleCalendarSync();
  const createEventMutation = useCreateGoogleCalendarEvent();
  const deleteEventMutation = useDeleteGoogleCalendarEvent();
  const exportAlumnexEventMutation = useExportAlumnexEvent();

  // Alumnex Community Events & Coding Contests queries with persistent cache fallback
  const { data: alumnexEventsResp, refetch: refetchAlumnexEvents } = useQuery(
    ['events'],
    async () => {
      const response = await api.get('/events', { params: { limit: 100 } });
      const eventsList = response?.data?.events || response?.events || [];
      if (Array.isArray(eventsList)) {
        setCachedSnapshot('alumnex_events', eventsList);
      }
      return response;
    },
    {
      initialData: () => {
        const entry = getCachedSnapshotEntry('alumnex_events');
        return entry?.data ? { data: { events: entry.data } } : undefined;
      },
      initialDataUpdatedAt: () => getCachedSnapshotEntry('alumnex_events')?.updatedAt,
      staleTime: 30 * 1000,
      refetchOnMount: 'always',
      keepPreviousData: true
    }
  );

  const { data: localContestsResp, isLoading: contestsLoading } = useQuery(
    ['contests'],
    async () => {
      const response = await api.get('/contests', { params: { limit: 100 } });
      const contestsList = response?.data?.contests || response?.contests || [];
      if (Array.isArray(contestsList)) {
        setCachedSnapshot('local_contests', contestsList);
      }
      return response;
    },
    {
      initialData: () => {
        const entry = getCachedSnapshotEntry('local_contests');
        return entry?.data ? { data: { contests: entry.data } } : undefined;
      },
      initialDataUpdatedAt: () => getCachedSnapshotEntry('local_contests')?.updatedAt,
      staleTime: 60 * 1000,
      refetchOnMount: 'always',
      keepPreviousData: true
    }
  );

  const { data: externalContests = [], isLoading: externalLoading } = useQuery(
    ['external-contests'],
    async () => {
      const cachedFallback = getCachedSnapshot('external_contests');
      try {
        const response = await api.get('/contests/external');
        const list = response.contests || response.data?.contests || [];
        if (Array.isArray(list) && list.length > 0) {
          setCachedSnapshot('external_contests', list);
          return list;
        }
        return Array.isArray(cachedFallback) ? cachedFallback : [];
      } catch (err) {
        return Array.isArray(cachedFallback) ? cachedFallback : [];
      }
    },
    {
      initialData: () => getCachedSnapshotEntry('external_contests')?.data,
      initialDataUpdatedAt: () => getCachedSnapshotEntry('external_contests')?.updatedAt,
      placeholderData: () => getCachedSnapshotEntry('external_contests')?.data,
      staleTime: 60 * 1000,
      refetchOnMount: 'always',
      refetchOnWindowFocus: false
    }
  );

  const isConnected = Boolean(statusData?.connected);
  const isReauthRequired = statusData?.status === 'reauthorization_required';
  const canCreateCommunityEvent = user?.role === 'admin' || user?.role === 'alumni';

  // Listen for realtime Socket.IO calendar and community events updates
  useEffect(() => {
    if (socket) {
      const handleSync = () => {
        refetchEvents();
        refetchStatus();
      };
      const handleEventsUpdated = () => {
        refetchAlumnexEvents();
        queryClient.invalidateQueries(['events']);
      };
      socket.on('calendar:sync_completed', handleSync);
      socket.on('events:updated', handleEventsUpdated);
      return () => {
        socket.off('calendar:sync_completed', handleSync);
        socket.off('events:updated', handleEventsUpdated);
      };
    }
  }, [socket, refetchEvents, refetchStatus, refetchAlumnexEvents, queryClient]);

  // Date navigation handlers
  const handlePrevious = () => {
    if (view === 'month') setCurrentDate((prev) => subMonths(prev, 1));
    else if (view === 'week') setCurrentDate((prev) => subWeeks(prev, 1));
    else setCurrentDate((prev) => subDays(prev, 1));
  };

  const handleNext = () => {
    if (view === 'month') setCurrentDate((prev) => addMonths(prev, 1));
    else if (view === 'week') setCurrentDate((prev) => addWeeks(prev, 1));
    else setCurrentDate((prev) => addDays(prev, 1));
  };

  const handleToday = () => {
    setCurrentDate(new Date());
  };

  const handleSelectDay = (day, forceDayView = false) => {
    setCurrentDate(day);
    if (forceDayView) {
      setView('day');
    } else if (window.innerWidth < 768) {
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
    const ok = await confirm({
      title: 'Delete Calendar Event',
      description: 'Are you sure you want to delete this event from your synced calendar?',
      confirmLabel: 'Delete Event',
      variant: 'danger',
    });
    if (ok) {
      await deleteEventMutation.mutateAsync(eventId);
      setIsDetailsModalOpen(false);
    }
  };

  const alumnexEvents = useMemo(
    () => alumnexEventsResp?.data?.events || [],
    [alumnexEventsResp]
  );

  // Normalize local & external coding contests for both the virtual calendar and Coding & Contests section
  const allContests = useMemo(() => {
    const loc = (localContestsResp?.data?.contests || []).map((c, idx) => ({
      _id: c._id || `local_contest_${idx}`,
      summary: c.title,
      description: c.description || `${c.platform || 'Coding'} Contest`,
      platform: c.platform || 'Contest',
      location: c.platform || 'Online',
      start: c.startDate,
      end: c.endDate || c.startDate,
      externalLink: c.externalLink,
      eventType: 'contest',
      source: 'contest',
      isContest: true
    }));

    const ext = (externalContests || []).map((c, idx) => ({
      _id: c._id || `ext_contest_${c.platform || 'code'}_${idx}`,
      summary: c.title,
      description: c.description || `${c.platform || 'Coding'} Contest`,
      platform: c.platform || 'Contest',
      location: c.platform || 'Online',
      start: c.startDate,
      end: c.endDate || c.startDate,
      externalLink: c.externalLink,
      eventType: 'contest',
      source: 'contest',
      isContest: true
    }));

    return [...loc, ...ext].filter((c) => Boolean(c.start));
  }, [localContestsResp, externalContests]);

  // Base merged schedule (search-filtered & deduplicated, independent of toolbar type pill)
  const searchFilteredMergedEvents = useMemo(() => {
    const seenEventKeys = new Set();
    const syncedAlumnexIds = new Set(
      rawEvents
        .map((evt) => evt.alumnexEventId?._id || evt.alumnexEventId)
        .filter(Boolean)
        .map(String)
    );

    const localAlumnexNormalized = alumnexEvents
      .filter((e) => !syncedAlumnexIds.has(String(e._id)))
      .map((e) => ({
        _id: `alumnex_${e._id}`,
        originalEventId: e._id,
        summary: e.title,
        description: e.description,
        location: e.location,
        start: e.startDate,
        end: e.endDate || e.startDate,
        externalLink: e.meetingLink,
        eventType: 'alumnex_event',
        source: 'alumnex',
        isAlumnexOnly: true
      }));

    return [...rawEvents, ...localAlumnexNormalized, ...allContests].filter((evt) => {
      if (!evt.start) return false;

      if (search.trim()) {
        const query = search.toLowerCase();
        const titleMatch = evt.summary?.toLowerCase().includes(query);
        const descMatch = evt.description?.toLowerCase().includes(query);
        const locMatch = evt.location?.toLowerCase().includes(query);
        const platMatch = evt.platform?.toLowerCase().includes(query);
        if (!titleMatch && !descMatch && !locMatch && !platMatch) return false;
      }

      let startDateStr = '';
      try {
        startDateStr = new Date(evt.start).toISOString().split('T')[0];
      } catch {
        return false;
      }
      const dedupeKey = `${(evt.summary || '').trim().toLowerCase()}_${startDateStr}_${evt.platform || evt.eventType || ''}`;
      if (seenEventKeys.has(dedupeKey)) {
        return false;
      }
      seenEventKeys.add(dedupeKey);

      return true;
    });
  }, [rawEvents, alumnexEvents, allContests, search]);

  // Apply CalendarToolbar source filter ONLY for the calendar view so Upcoming Schedule tabs never go blank
  const filteredEvents = useMemo(() => {
    return searchFilteredMergedEvents.filter((evt) => {
      if (activeFilter === 'google' && evt.source !== 'google' && evt.eventType !== 'google') return false;
      if (activeFilter === 'alumnex_event' && evt.eventType !== 'alumnex_event') return false;
      if (activeFilter === 'mentorship' && evt.eventType !== 'mentorship') return false;
      if (activeFilter === 'career' && evt.eventType !== 'career') return false;
      if (activeFilter === 'contest' && evt.eventType !== 'contest' && !evt.isContest) return false;
      return true;
    });
  }, [searchFilteredMergedEvents, activeFilter]);

  return (
    <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2 space-y-3 lg:h-[calc(100dvh-3.5rem)] lg:flex lg:flex-col lg:overflow-hidden">
      {/* 0. OAuth Status / Restriction Notice Banner */}
      {oauthNotice && (
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 backdrop-blur-md flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0"
        >
          <div className="flex items-start gap-2.5">
            <div className="p-1.5 rounded-xl bg-amber-500/20 text-amber-500 flex-shrink-0">
              <AlertCircle className="w-4 h-4" />
            </div>
            <div>
              <h4 className="font-bold text-xs sm:text-sm text-gray-900 dark:text-white">
                {oauthNotice.title}
              </h4>
              <p className="text-xs text-gray-600 dark:text-gray-300 mt-0.5 leading-relaxed max-w-2xl">
                {oauthNotice.message}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-shrink-0">
            {getSafeExternalUrl(oauthNotice.actionUrl) && (
              <a
                href={getSafeExternalUrl(oauthNotice.actionUrl)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold shadow-sm transition-all"
              >
                <span>{oauthNotice.actionText || 'Open Console'}</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
            <button
              type="button"
              onClick={() => setOauthNotice(null)}
              className="px-2.5 py-1.5 text-xs font-semibold text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
            >
              Dismiss
            </button>
          </div>
        </motion.div>
      )}

      {/* 1. Compact Google Calendar Connection / Reauthorization Banner */}
      {(!isConnected || isReauthRequired) && (
        <div className="shrink-0">
          <CalendarConnectCard
            compact={true}
            isReauth={isReauthRequired}
            onConnectSuccess={() => {
              refetchStatus();
              refetchEvents();
            }}
          />
        </div>
      )}

      {/* 1b. Temporary Sync Status Notice */}
      {isConnected && (statusData?.status === 'error' || statusData?.lastError) && (
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          className="px-4 py-2.5 rounded-2xl bg-amber-500/10 border border-amber-500/20 backdrop-blur-md flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0"
        >
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 rounded-xl bg-amber-500/20 text-amber-500 flex-shrink-0">
              <AlertCircle className="w-4 h-4" />
            </div>
            <p className="text-xs text-gray-700 dark:text-gray-200">
              <span className="font-bold">Calendar sync is temporarily delayed.</span> Your existing calendar data is safe.
            </p>
          </div>

          <button
            type="button"
            onClick={() => syncMutation.mutate()}
            disabled={syncMutation.isLoading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl text-xs font-bold text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 shadow-xs transition-all disabled:opacity-50 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncMutation.isLoading ? 'animate-spin text-primary-500' : ''}`} />
            <span>{syncMutation.isLoading ? 'Updating...' : 'Try Again'}</span>
          </button>
        </motion.div>
      )}

      {/* 2. Events Header & Section Switcher (Month | Week | Day | Agenda | Coding & Contests | Community) */}
      <div className="shrink-0">
        <CalendarHeader
          currentDate={currentDate}
          view={view}
          onViewChange={setView}
          onPrevious={handlePrevious}
          onNext={handleNext}
          onToday={handleToday}
          onCreateEvent={() => setIsCreateModalOpen(true)}
          onCreateCommunityEvent={() => setIsCommunityCreateModalOpen(true)}
          canCreateCommunityEvent={canCreateCommunityEvent}
          onOpenSettings={() => setIsSettingsOpen(true)}
          onSync={() => syncMutation.mutate()}
          isSyncing={syncMutation.isLoading}
          isConnected={isConnected}
          status={statusData?.status}
        />
      </div>

      {/* 3. Compact Toolbar & Filters */}
      <div className="shrink-0">
        <CalendarToolbar
          search={search}
          onSearchChange={setSearch}
          activeFilter={activeFilter}
          onFilterChange={setActiveFilter}
          eventCount={filteredEvents.length}
        />
      </div>

      {/* 4. Main Toggleable Workspace + Upcoming Schedule Sidebar (No Outer Page Scroll on Desktop) */}
      <div className="grid grid-cols-1 lg:grid-cols-4 lg:grid-rows-[minmax(0,1fr)] gap-4 lg:flex-1 lg:min-h-0">
        {/* Left/Center Main Section (3 columns) */}
        <div className="lg:col-span-3 min-w-0 w-full min-h-[380px] lg:min-h-0 lg:h-full flex flex-col">
          {view === 'contests' ? (
            <CodingContestsPanel
              contests={allContests}
              search={search}
              isLoading={contestsLoading || externalLoading}
            />
          ) : view === 'community' ? (
            <CommunityEventsPanel
              events={alumnexEvents}
              search={search}
              isCalendarConnected={isConnected}
              onOpenCreateModal={() => setIsCommunityCreateModalOpen(true)}
              onRefreshEvents={async () => {
                await refetchAlumnexEvents();
                queryClient.invalidateQueries(['googleCalendarEvents']);
              }}
            />
          ) : (
            <CalendarView
              view={view}
              currentDate={currentDate}
              events={filteredEvents}
              onSelectEvent={handleSelectEvent}
              onSelectDay={handleSelectDay}
            />
          )}
        </div>

        {/* Right Sidebar: Upcoming Schedule with All/Events/Coding & Contests Toggles & Count UI */}
        <div className="lg:col-span-1 w-full min-h-[340px] lg:min-h-0 lg:h-full">
          <UpcomingEvents
            events={searchFilteredMergedEvents}
            onSelectEvent={handleSelectEvent}
            maxItems={30}
          />
        </div>
      </div>

      {/* 5. Modals */}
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

      <CreateCommunityEventModal
        isOpen={isCommunityCreateModalOpen}
        onClose={() => setIsCommunityCreateModalOpen(false)}
        onCreated={async () => {
          await refetchAlumnexEvents();
          queryClient.invalidateQueries(['googleCalendarEvents']);
        }}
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
