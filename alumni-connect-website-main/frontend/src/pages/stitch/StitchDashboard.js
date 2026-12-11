import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { api } from '../../utils/api';

// Activity Intelligence Components
import ActivityMomentumBanner from '../../components/activity/ActivityMomentumBanner';
import DashboardTodayGoals from '../../components/activity/DashboardTodayGoals';
import DashboardStreaks from '../../components/activity/DashboardStreaks';
import DashboardWeeklyActivity from '../../components/activity/DashboardWeeklyActivity';
import DashboardMomentumInsight from '../../components/activity/DashboardMomentumInsight';

const iconMap = {
  Users: '👥',
  Briefcase: '💼',
  Calendar: '📅',
  MessageSquare: '💬',
  Info: 'ℹ️'
};

const StatCard = ({ label, value, icon, color }) => (
  <div className="glass-card rounded-2xl p-5 flex items-center gap-4 hover:scale-[1.02] transition-transform cursor-pointer border border-white/5 shadow-lg">
    <div className={`w-12 h-12 rounded-xl flex items-center justify-center text-xl flex-shrink-0 ${color}`}>
      {icon}
    </div>
    <div>
      <p className="text-3xl font-bold text-white">{value ?? '—'}</p>
      <p className="text-sm mt-0.5" style={{ color: 'rgba(241,245,249,0.60)' }}>{label}</p>
    </div>
  </div>
);

const StitchDashboard = () => {
  const { user } = useAuth();
  const [dashboardData, setDashboardData] = useState({
    stats: [],
    recentActivities: [],
    upcomingEvents: [],
    activity: null
  });
  const [loading, setLoading] = useState(true);

  const fetchDashboardData = useCallback(async () => {
    try {
      const r = await api.get('/users/dashboard');
      setDashboardData(r.data);
    } catch (e) {
      console.error('Error fetching stitch dashboard:', e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDashboardData();
  }, [fetchDashboardData]);

  const { stats, recentActivities, upcomingEvents, activity } = dashboardData;

  const quickActions = [
    { name: 'Find Mentor', icon: '🎓', href: '/mentorship', desc: 'Connect with alumni', gradient: 'from-blue-600 to-violet-600' },
    { name: 'Browse Jobs', icon: '💼', href: '/jobs', desc: 'Explore opportunities', gradient: 'from-emerald-500 to-teal-600' },
    { name: 'Join Event', icon: '📅', href: '/events', desc: 'Workshops & seminars', gradient: 'from-orange-500 to-rose-500' },
    { name: 'Forum', icon: '💬', href: '/forum', desc: 'Start a discussion', gradient: 'from-violet-600 to-purple-700' },
  ];

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="w-12 h-12 rounded-full border-2 border-transparent border-t-blue-500 border-r-violet-500 animate-spin" />
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 md:px-8 py-8 space-y-8">
      {/* 1. Hero greeting (Existing) */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl md:text-4xl font-bold text-white">
            Welcome back, <span style={{ background: 'linear-gradient(135deg,#60a5fa,#a78bfa)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>{user?.name?.split(' ')[0] || 'there'}</span> 👋
          </h1>
          <p className="mt-1 text-base" style={{ color: 'rgba(241,245,249,0.60)' }}>
            Here's what's happening in your alumni network and personal momentum today.
          </p>
        </div>
        <div className="flex items-center gap-3 pr-14 sm:pr-16">
          <div className="glass-card rounded-full px-4 py-2.5 flex items-center gap-2 border border-white/10">
            <span className="material-symbols-outlined text-sm" style={{ color: 'rgba(241,245,249,0.45)' }}>search</span>
            <input className="bg-transparent border-none outline-none text-sm w-40 text-white placeholder:text-slate-500" placeholder="Search network..." />
          </div>
        </div>
      </div>

      {/* 2. Stats grid (Existing) */}
      {stats && stats.length > 0 && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {stats.map((stat, i) => (
            <StatCard
              key={stat.name || stat.label || i}
              label={stat.label || stat.name}
              value={stat.value}
              icon={stat.icon || iconMap[stat.iconName] || '📊'}
              color={['bg-blue-500/20 text-blue-400','bg-violet-500/20 text-violet-400','bg-emerald-500/20 text-emerald-400','bg-rose-500/20 text-rose-400'][i % 4]}
            />
          ))}
        </div>
      )}

      {/* 3. Streak At Risk or Momentum Insight (Conditional) */}
      <DashboardMomentumInsight activity={activity} />

      {/* 4. PRIMARY SECTION: MY MOMENTUM (Activity Intelligence) */}
      <ActivityMomentumBanner activity={activity} userName={user?.name} />

      {/* 5. Row 1: Recent Activity (Existing) + Today's Goals (Activity Intelligence) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Recent Activity */}
        <div className="glass-card rounded-2xl p-6 border border-white/5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-5">
              <h2 className="font-semibold text-white">Recent Activity</h2>
              <span className="text-xs px-2 py-1 rounded-full" style={{ background:'rgba(59,130,246,0.15)', color:'#60a5fa' }}>Live</span>
            </div>
            <div className="space-y-4">
              {recentActivities && recentActivities.length > 0 ? recentActivities.slice(0, 5).map((act, i) => (
                <div key={act.id || i} className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-full flex items-center justify-center text-sm flex-shrink-0 mt-0.5" style={{ background:'rgba(255,255,255,0.08)' }}>
                    {iconMap[act.iconName] || act.icon || '📌'}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-white truncate">{act.title || act.description}</p>
                    <p className="text-xs mt-0.5" style={{ color:'rgba(241,245,249,0.45)' }}>{act.time || act.date}</p>
                  </div>
                  {act.status && (
                    <span className="text-xs px-2 py-0.5 rounded-full flex-shrink-0" style={{ background:'rgba(52,211,153,0.15)', color:'#34d399' }}>
                      {act.status}
                    </span>
                  )}
                </div>
              )) : (
                <p className="text-sm text-center py-8" style={{ color:'rgba(241,245,249,0.40)' }}>No recent activity yet.</p>
              )}
            </div>
          </div>
          <div className="pt-4 mt-2 border-t border-white/5">
            <Link to="/notifications" className="block text-center text-xs font-semibold text-blue-400 hover:text-blue-300">
              View all notifications →
            </Link>
          </div>
        </div>

        {/* Today's Goals */}
        <DashboardTodayGoals 
          activity={activity} 
          onGoalCompleted={() => fetchDashboardData()} 
        />
      </div>

      {/* 6. Row 2: Activity This Week + Upcoming Events (< 7 days, scrollable) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <DashboardWeeklyActivity activity={activity} />
        <div className="glass-card rounded-2xl p-6 border border-white/5 flex flex-col">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="font-semibold text-white">Upcoming Events</h2>
              <p className="text-[11px] text-slate-400">Within the next 7 days</p>
            </div>
            <Link to="/events" className="text-xs text-blue-400 hover:underline">View all →</Link>
          </div>
          <div className="grid grid-cols-1 gap-3 max-h-72 overflow-y-auto pr-1 custom-scrollbar">
            {(() => {
              const now = Date.now();
              const oneWeekMs = 7 * 24 * 60 * 60 * 1000;
              const weekList = (upcomingEvents || []).filter((evt) => {
                const raw = evt.startDate || evt.date;
                if (!raw) return true;
                const ts = new Date(raw).getTime();
                return Number.isNaN(ts) || (ts >= now && ts < now + oneWeekMs);
              });
              return weekList.length > 0 ? weekList.map((evt, i) => {
                const evtDate = new Date(evt.startDate || evt.date);
                return (
                  <Link key={evt.id || i} to="/events" className="flex items-center gap-4 p-3 rounded-xl hover:bg-white/5 transition-colors border border-white/5 hover:no-underline">
                    <div className="w-12 h-12 rounded-xl flex flex-col items-center justify-center text-center flex-shrink-0" style={{ background:'linear-gradient(135deg,rgba(37,99,235,0.25),rgba(124,58,237,0.25))' }}>
                      <span className="text-xs font-bold text-blue-400 uppercase leading-none">
                        {Number.isNaN(evtDate.getTime()) ? 'SOON' : evtDate.toLocaleString('en', { month: 'short' })}
                      </span>
                      <span className="text-lg font-bold text-white leading-none mt-0.5">
                        {Number.isNaN(evtDate.getTime()) ? '•' : evtDate.getDate()}
                      </span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-white truncate">{evt.title}</p>
                      <p className="text-xs mt-0.5 truncate" style={{ color:'rgba(241,245,249,0.50)' }}>{evt.host || evt.location || evt.platform || 'Online'}</p>
                    </div>
                  </Link>
                );
              }) : (
                <p className="text-sm text-center py-8" style={{ color:'rgba(241,245,249,0.40)' }}>No upcoming events in the next 7 days.</p>
              );
            })()}
          </div>
        </div>
      </div>

      {/* 7. Your Streaks */}
      <DashboardStreaks activity={activity} />

      {/* 8. Quick Actions (Existing) */}
      <div>
        <h2 className="text-lg font-semibold text-white mb-4">Quick Actions</h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {quickActions.map((action) => (
            <Link
              key={action.name}
              to={action.href}
              className="glass-card rounded-2xl p-5 flex flex-col gap-3 group hover:no-underline border border-white/5"
            >
              <div className={`w-10 h-10 rounded-xl bg-gradient-to-br ${action.gradient} flex items-center justify-center text-lg shadow-lg group-hover:scale-110 transition-transform`}>
                {action.icon}
              </div>
              <div>
                <p className="font-semibold text-white text-sm">{action.name}</p>
                <p className="text-xs mt-0.5" style={{ color: 'rgba(241,245,249,0.55)' }}>{action.desc}</p>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
};

export default StitchDashboard;
