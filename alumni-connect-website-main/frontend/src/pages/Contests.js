import React, { useState, useMemo } from 'react';
import { useQuery, useQueryClient } from 'react-query';
import { Search, ChevronDown, ChevronLeft, ChevronRight, ExternalLink, MapPin, Plus, X } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { api } from '../utils/api';
import { getSafeExternalUrl } from '../utils/safeUrl';
import notify from '../utils/notify';
import PlatformIcon from '../components/PlatformIcon';
import { useAuth } from '../contexts/AuthContext';
import { FormError } from '../components/ui/FormField';

const getPlatformColor = (platform) => {
  const p = platform?.toLowerCase() || '';
  if (p.includes('leetcode')) return '#FFA116';
  if (p.includes('codeforces')) return '#1f8bcb';
  if (p.includes('codechef')) return '#5D4037';
  if (p.includes('hackerrank')) return '#2EC866';
  if (p.includes('gfg') || p.includes('geeks')) return '#2F8D46';
  if (p.includes('atcoder')) return '#222222';
  return '#6366f1'; // primary
};

const Contests = () => {
  const { isAdmin } = useAuth();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [platformFilter, setPlatformFilter] = useState('All');
  const [showPlatformDropdown, setShowPlatformDropdown] = useState(false);
  const [currentDate, setCurrentDate] = useState(new Date());
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [createError, setCreateError] = useState('');
  const [newContest, setNewContest] = useState({
    title: '',
    description: '',
    contestType: 'competitive',
    startDate: '',
    endDate: '',
    duration: 90,
    problemTitle: '',
    problemDescription: '',
    sampleInput: '1 2',
    sampleOutput: '3',
  });

  const handleCreateContest = async (e) => {
    e.preventDefault();
    if (isCreating) return;
    setCreateError('');

    if (newContest.title.trim().length < 5) {
      setCreateError('Contest title must be at least 5 characters.');
      return;
    }
    if (newContest.description.trim().length < 20) {
      setCreateError('Contest description must be at least 20 characters.');
      return;
    }
    if (!newContest.startDate || !newContest.endDate) {
      setCreateError('Please select both start and end date/time.');
      return;
    }
    const start = new Date(newContest.startDate);
    const end = new Date(newContest.endDate);
    if (start <= new Date()) {
      setCreateError('Start date must be in the future.');
      return;
    }
    if (end <= start) {
      setCreateError('End date must be after start date.');
      return;
    }
    if (newContest.problemTitle.trim().length < 3 || newContest.problemDescription.trim().length < 10) {
      setCreateError('Starter problem title (3+ chars) and statement (10+ chars) are required.');
      return;
    }

    try {
      setIsCreating(true);
      await api.post('/contests', {
        title: newContest.title.trim(),
        description: newContest.description.trim(),
        contestType: newContest.contestType,
        startDate: start.toISOString(),
        endDate: end.toISOString(),
        duration: Math.min(1440, Math.max(30, Number(newContest.duration) || 90)),
        isRegistrationRequired: true,
        isPublic: true,
        allowPractice: false,
        showLeaderboard: true,
        problems: [
          {
            title: newContest.problemTitle.trim(),
            description: newContest.problemDescription.trim(),
            difficulty: 'medium',
            points: 100,
            timeLimit: 2,
            memoryLimit: 256,
            sampleInput: newContest.sampleInput.trim() || '1',
            sampleOutput: newContest.sampleOutput.trim() || '1',
            testCases: [
              {
                input: newContest.sampleInput.trim() || '1',
                output: newContest.sampleOutput.trim() || '1',
                isHidden: false,
              },
            ],
          },
        ],
      });
      notify.success('Contest created successfully.');
      setShowCreateModal(false);
      setNewContest({
        title: '',
        description: '',
        contestType: 'competitive',
        startDate: '',
        endDate: '',
        duration: 90,
        problemTitle: '',
        problemDescription: '',
        sampleInput: '1 2',
        sampleOutput: '3',
      });
      queryClient.invalidateQueries(['contests']);
    } catch (error) {
      notify.fromError(error, 'Failed to create contest.');
    } finally {
      setIsCreating(false);
    }
  };

  const platformsList = ['All', 'LeetCode', 'Codeforces', 'CodeChef', 'GeeksForGeeks', 'HackerRank', 'AtCoder'];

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

  const allContests = useMemo(() => {
    const local = contestsData?.contests || [];
    const external = externalContests || [];
    let combined = [...local, ...external].map(c => ({
      ...c,
      start: new Date(c.startDate),
      end: new Date(c.endDate)
    }));

    // Generate some mock contests for the demo if there are none
    if (combined.length === 0 && !localLoading && !externalLoading) {
      const today = new Date();
      const mockPlatforms = ['LeetCode', 'Codeforces', 'CodeChef', 'GeeksForGeeks', 'AtCoder'];
      for (let i = 0; i < 15; i++) {
        const date = new Date(today);
        date.setDate(date.getDate() + Math.floor(Math.random() * 30));
        const plat = mockPlatforms[Math.floor(Math.random() * mockPlatforms.length)];
        combined.push({
          _id: `mock-${i}`,
          title: `${plat} Weekly Contest ${Math.floor(Math.random() * 100) + 200}`,
          platform: plat,
          isExternal: true,
          externalLink: '#',
          start: date,
          end: new Date(date.getTime() + 2 * 60 * 60 * 1000)
        });
      }
    }

    if (search) {
      combined = combined.filter(c => c.title.toLowerCase().includes(search.toLowerCase()) || c.platform?.toLowerCase().includes(search.toLowerCase()));
    }

    if (platformFilter !== 'All') {
      combined = combined.filter(c => c.platform?.toLowerCase().includes(platformFilter.toLowerCase()) || (platformFilter === 'GeeksForGeeks' && c.platform?.toLowerCase().includes('gfg')));
    }

    return combined.sort((a, b) => a.start - b.start);
  }, [contestsData, externalContests, search, platformFilter, localLoading, externalLoading]);

  // Group upcoming contests by date (for the left panel)
  const upcomingContestsGrouped = useMemo(() => {
    const grouped = {};
    const now = new Date();
    // Only show future contests in upcoming panel
    const upcoming = allContests.filter(c => c.end > now);
    upcoming.forEach(c => {
      const dateStr = c.start.toLocaleDateString('en-US', { month: 'numeric', day: 'numeric', year: 'numeric' });
      if (!grouped[dateStr]) grouped[dateStr] = [];
      grouped[dateStr].push(c);
    });
    return grouped;
  }, [allContests]);

  // Calendar logic
  const daysInMonth = new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 0).getDate();
  const firstDayOfMonth = new Date(currentDate.getFullYear(), currentDate.getMonth(), 1).getDay();
  const prevMonthDays = new Date(currentDate.getFullYear(), currentDate.getMonth(), 0).getDate();

  const calendarDays = useMemo(() => {
    const days = [];
    // Previous month padding
    for (let i = firstDayOfMonth - 1; i >= 0; i--) {
      days.push({ day: prevMonthDays - i, isCurrentMonth: false, date: new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, prevMonthDays - i) });
    }
    // Current month days
    for (let i = 1; i <= daysInMonth; i++) {
      days.push({ day: i, isCurrentMonth: true, date: new Date(currentDate.getFullYear(), currentDate.getMonth(), i) });
    }
    // Next month padding (to fill 42 cells = 6 weeks)
    const remainingCells = 42 - days.length;
    for (let i = 1; i <= remainingCells; i++) {
      days.push({ day: i, isCurrentMonth: false, date: new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, i) });
    }
    return days;
  }, [currentDate, daysInMonth, firstDayOfMonth, prevMonthDays]);

  const prevMonth = () => setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1));
  const nextMonth = () => setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1));

  const formatTime = (date) => {
    return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
  };

  const getGoogleCalendarUrl = (c) => {
    const text = encodeURIComponent(c.title);
    const location = encodeURIComponent(c.platform || 'Virtual');
    const start = c.start.toISOString().replace(/-|:|\.\d\d\d/g, '');
    const end = c.end.toISOString().replace(/-|:|\.\d\d\d/g, '');
    return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${text}&dates=${start}/${end}&location=${location}`;
  };

  return (
    <div className="h-[calc(100vh-100px)] flex flex-col text-gray-900 dark:text-slate-200 px-4 sm:px-6 lg:px-8 py-4 font-sans overflow-hidden">
      <div className="max-w-7xl mx-auto w-full h-full flex flex-col space-y-6 px-4 sm:px-6 lg:px-8">
        
        {/* Top Header Controls */}
        <div className="flex flex-col sm:flex-row items-center gap-4 shrink-0">
          <div className="relative w-full sm:flex-1">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-600 dark:text-slate-400" />
            <input 
              type="text" 
              aria-label="Search Contests"
              placeholder="Search Contests" 
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="w-full bg-white/80 dark:bg-slate-900/70 backdrop-blur-md text-gray-900 dark:text-slate-200 rounded-xl pl-12 pr-4 py-3 outline-none focus:ring-2 focus:ring-indigo-500 transition-shadow placeholder-slate-500 border border-gray-200 dark:border-slate-700/60 shadow-inner"
            />
          </div>
          <div className="relative w-full sm:w-72">
            <button
              type="button"
              aria-expanded={showPlatformDropdown}
              aria-label="Filter contests by platform"
              onClick={() => setShowPlatformDropdown(!showPlatformDropdown)}
              className="w-full bg-white/80 dark:bg-slate-900/70 backdrop-blur-md border border-gray-200 dark:border-slate-700/60 text-gray-800 dark:text-slate-300 rounded-xl px-4 py-3 flex items-center justify-between cursor-pointer hover:bg-gray-100/80 dark:hover:bg-slate-800/80 transition-colors shadow-inner"
            >
              <span>{platformFilter === 'All' ? 'All Platforms Selected' : platformFilter}</span>
              <ChevronDown className={`w-5 h-5 text-gray-500 dark:text-slate-400 transition-transform ${showPlatformDropdown ? 'rotate-180' : ''}`} />
            </button>
            
            <AnimatePresence>
              {showPlatformDropdown && (
                <motion.div 
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  className="absolute top-full left-0 w-full mt-2 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl shadow-2xl overflow-hidden z-50"
                >
                  {platformsList.map(plat => (
                    <button
                      type="button"
                      key={plat}
                      onClick={() => { setPlatformFilter(plat); setShowPlatformDropdown(false); }}
                      className="w-full text-left px-4 py-2.5 text-sm text-gray-800 dark:text-slate-300 hover:bg-indigo-600 hover:text-white cursor-pointer transition-colors"
                    >
                      {plat}
                    </button>
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          {isAdmin() && (
            <button
              type="button"
              onClick={() => {
                setCreateError('');
                setShowCreateModal(true);
              }}
              className="w-full sm:w-auto inline-flex items-center justify-center px-6 py-3 bg-indigo-600 text-white rounded-xl hover:bg-indigo-700 transition-colors shadow-lg font-semibold shrink-0"
            >
              <Plus className="w-5 h-5 mr-2" />
              Create
            </button>
          )}
        </div>

        {/* Main Grid */}
        <div className="flex flex-col xl:flex-row gap-8 flex-1 min-h-0">
          
          {/* Left Panel: Upcoming */}
          <div className="w-full xl:w-[350px] shrink-0 flex flex-col h-full">
            <div className="shrink-0 mb-4">
              <h1 className="text-2xl font-black text-gray-900 dark:text-white drop-shadow-md">Upcoming Contests</h1>
              <p className="text-gray-600 dark:text-slate-400 text-sm">Don't miss scheduled events</p>
            </div>
            
            <div className="space-y-6 overflow-y-auto pr-2 custom-scrollbar flex-1 min-h-0">
              {Object.keys(upcomingContestsGrouped).length > 0 ? (
                Object.entries(upcomingContestsGrouped).map(([dateStr, contests]) => (
                  <div key={dateStr}>
                    <h3 className="text-gray-600 dark:text-slate-400 text-xs font-bold mb-3 tracking-wider">{dateStr}</h3>
                    <div className="space-y-3">
                      {contests.map(c => (
                        <div key={c._id} className="bg-white/80 dark:bg-slate-800/60 backdrop-blur-sm border border-gray-200 dark:border-slate-700/60 rounded-xl p-4 hover:bg-gray-50 dark:hover:bg-slate-800 transition-colors shadow-sm group">
                          <div className="flex items-center gap-2 mb-2">
                            <div className="w-2 h-2 rounded-full shadow-sm" style={{ background: getPlatformColor(c.platform) }} />
                            <span className="text-gray-600 dark:text-slate-400 text-xs font-medium">
                              {dateStr} {formatTime(c.start)} - {formatTime(c.end)}
                            </span>
                          </div>
                          <div className="flex items-center gap-3 mb-4">
                            <PlatformIcon platform={c.platform} className="w-5 h-5 shrink-0" />
                            <h4 className="font-semibold text-gray-900 dark:text-slate-200 leading-tight group-hover:text-indigo-600 dark:group-hover:text-white transition-colors">{c.title}</h4>
                          </div>
                          <div className="flex items-center justify-between pt-3 border-t border-gray-200 dark:border-slate-700/50">
                            <a href={getGoogleCalendarUrl(c)} target="_blank" rel="noopener noreferrer" className="flex items-center text-gray-600 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 text-xs font-semibold transition-colors">
                              <MapPin className="w-3.5 h-3.5 mr-1.5" />
                              Add to Calendar
                            </a>
                            {getSafeExternalUrl(c.externalLink) && (
                              <a href={getSafeExternalUrl(c.externalLink)} target="_blank" rel="noopener noreferrer" aria-label={`Open ${c.title}`} className="text-gray-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors">
                                <ExternalLink className="w-4 h-4" />
                              </a>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              ) : (
                <div className="text-gray-500 dark:text-slate-400 text-center py-10 bg-gray-50/60 dark:bg-slate-800/30 rounded-xl border border-gray-200 dark:border-slate-700/50 border-dashed">No upcoming contests found.</div>
              )}
            </div>
          </div>

          {/* Right Panel: Calendar Grid */}
          <div className="flex-1 bg-white/70 dark:bg-slate-900/60 backdrop-blur-xl border border-gray-200 dark:border-slate-700/60 rounded-[2rem] p-6 flex flex-col h-full shadow-xl relative overflow-hidden">
            <div className="absolute top-0 right-0 w-64 h-64 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />
            <div className="flex items-center justify-between mb-6 relative z-10 shrink-0">
              <h2 className="text-2xl font-black text-gray-900 dark:text-white">
                {currentDate.toLocaleString('default', { month: 'long' })} {currentDate.getFullYear()}
              </h2>
              <div className="flex gap-2">
                <button type="button" aria-label="Previous month" onClick={prevMonth} className="p-2 bg-white dark:bg-slate-800 hover:bg-gray-100 dark:hover:bg-slate-700 rounded-xl border border-gray-200 dark:border-slate-700 transition-colors">
                  <ChevronLeft className="w-5 h-5 text-gray-800 dark:text-slate-300" />
                </button>
                <button type="button" aria-label="Next month" onClick={nextMonth} className="p-2 bg-white dark:bg-slate-800 hover:bg-gray-100 dark:hover:bg-slate-700 rounded-xl border border-gray-200 dark:border-slate-700 transition-colors">
                  <ChevronRight className="w-5 h-5 text-gray-800 dark:text-slate-300" />
                </button>
              </div>
            </div>

            {/* Calendar Header */}
            <div className="grid grid-cols-7 mb-2 shrink-0 relative z-10">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => (
                <div key={day} className="text-center text-sm font-bold text-gray-500 dark:text-slate-400 pb-2">
                  {day}
                </div>
              ))}
            </div>

            {/* Calendar Body */}
            <div className="grid grid-cols-7 flex-1 border-t border-l border-gray-200 dark:border-slate-700/60 overflow-hidden rounded-xl bg-white/70 dark:bg-slate-900/60 relative z-10">
              {calendarDays.map((cell, idx) => {
                const cellDateStr = cell.date.toLocaleDateString('en-US');
                const dayContests = allContests.filter(c => c.start.toLocaleDateString('en-US') === cellDateStr);
                
                return (
                  <div key={idx} className={`min-h-[80px] border-r border-b border-gray-200 dark:border-slate-700/50 p-1.5 sm:p-2 flex flex-col ${!cell.isCurrentMonth ? 'bg-gray-100/60 dark:bg-slate-900/40' : 'bg-transparent hover:bg-gray-50 dark:hover:bg-slate-800/40'} transition-colors`}>
                    <div className={`text-xs font-bold mb-1 sm:mb-2 text-right ${!cell.isCurrentMonth ? 'text-gray-400 dark:text-slate-600' : 'text-gray-700 dark:text-slate-300'}`}>
                      {cell.day}
                    </div>
                    <div className="space-y-1.5 overflow-y-auto flex-1 custom-scrollbar min-h-0 pr-1">
                      {dayContests.slice(0, 4).map(c => (
                        <a
                          key={c._id}
                          href={getSafeExternalUrl(c.externalLink) || '#'}
                          target={getSafeExternalUrl(c.externalLink) ? '_blank' : '_self'}
                          rel="noopener noreferrer"
                          className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-white dark:bg-slate-800/90 hover:bg-gray-100 dark:hover:bg-slate-700 border border-gray-200 dark:border-slate-700/60 shadow-sm transition-colors"
                        >
                          <PlatformIcon platform={c.platform} className="w-3 h-3 shrink-0" />
                          <span className="text-[10px] text-gray-800 dark:text-slate-300 truncate font-semibold">{c.title}</span>
                        </a>
                      ))}
                      {dayContests.length > 4 && (
                        <div className="text-[10px] text-gray-500 dark:text-slate-400 font-bold px-2 py-0.5">
                          +{dayContests.length - 4} more
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

        </div>
      </div>

      {/* Create Contest Modal */}
      {showCreateModal && (
        <div role="dialog" aria-modal="true" aria-labelledby="create-contest-title" className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-6 py-4 border-b border-gray-200 dark:border-slate-800 flex items-center justify-between">
              <h3 id="create-contest-title" className="text-lg font-bold text-gray-900 dark:text-white">Create Contest</h3>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setShowCreateModal(false)}
                className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateContest} className="p-6 space-y-4 overflow-y-auto">
              <div>
                <label htmlFor="contest-title" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Title *</label>
                <input
                  id="contest-title"
                  type="text"
                  required
                  value={newContest.title}
                  onChange={(e) => setNewContest((p) => ({ ...p, title: e.target.value }))}
                  placeholder="Weekly Coding Challenge"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800 text-gray-900 dark:text-white text-sm"
                />
              </div>
              <div>
                <label htmlFor="contest-desc" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Description *</label>
                <textarea
                  id="contest-desc"
                  rows="2"
                  required
                  value={newContest.description}
                  onChange={(e) => setNewContest((p) => ({ ...p, description: e.target.value }))}
                  placeholder="Describe contest rules, format, and goals (min 20 characters)..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800 text-gray-900 dark:text-white text-sm resize-none"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="contest-start" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Start Date & Time *</label>
                  <input
                    id="contest-start"
                    type="datetime-local"
                    required
                    value={newContest.startDate}
                    onChange={(e) => setNewContest((p) => ({ ...p, startDate: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800 text-gray-900 dark:text-white text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="contest-end" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">End Date & Time *</label>
                  <input
                    id="contest-end"
                    type="datetime-local"
                    required
                    value={newContest.endDate}
                    onChange={(e) => setNewContest((p) => ({ ...p, endDate: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800 text-gray-900 dark:text-white text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="contest-type" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Format</label>
                  <select
                    id="contest-type"
                    value={newContest.contestType}
                    onChange={(e) => setNewContest((p) => ({ ...p, contestType: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800 text-gray-900 dark:text-white text-sm"
                  >
                    <option value="competitive">Competitive</option>
                    <option value="practice">Practice</option>
                    <option value="hackathon">Hackathon</option>
                    <option value="workshop">Workshop</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="contest-duration" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Duration (mins)</label>
                  <input
                    id="contest-duration"
                    type="number"
                    min="30"
                    max="1440"
                    value={newContest.duration}
                    onChange={(e) => setNewContest((p) => ({ ...p, duration: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800 text-gray-900 dark:text-white text-sm"
                  />
                </div>
              </div>
              <div className="pt-2 border-t border-gray-200 dark:border-slate-800 space-y-3">
                <p className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400">Starter Problem</p>
                <input
                  type="text"
                  required
                  aria-label="Starter problem title"
                  placeholder="Problem title (min 3 characters)"
                  value={newContest.problemTitle}
                  onChange={(e) => setNewContest((p) => ({ ...p, problemTitle: e.target.value }))}
                  className="w-full px-3.5 py-2 rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800 text-gray-900 dark:text-white text-sm"
                />
                <textarea
                  rows="2"
                  required
                  aria-label="Starter problem statement"
                  placeholder="Problem statement (min 10 characters)..."
                  value={newContest.problemDescription}
                  onChange={(e) => setNewContest((p) => ({ ...p, problemDescription: e.target.value }))}
                  className="w-full px-3.5 py-2 rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800 text-gray-900 dark:text-white text-sm resize-none"
                />
              </div>
              <FormError error={createError} />
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  disabled={isCreating}
                  className="px-4 py-2 rounded-xl border border-gray-200 dark:border-slate-700 text-gray-700 dark:text-gray-300 text-sm font-medium hover:bg-gray-50 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isCreating}
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold disabled:opacity-60"
                >
                  {isCreating ? 'Creating...' : 'Create Contest'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      
      <style>{`
        .custom-scrollbar::-webkit-scrollbar {
          width: 4px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: transparent;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: rgba(148, 163, 184, 0.2);
          border-radius: 10px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover {
          background: rgba(148, 163, 184, 0.4);
        }
      `}</style>
    </div>
  );
};

export default Contests;
