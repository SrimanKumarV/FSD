import React, { useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  LifeBuoy, Search, ChevronDown, ChevronUp,
  BookOpen, Users, Briefcase, Calendar, MessageSquare,
  Code, Activity, Shield, Zap, Mail, ExternalLink,
  KanbanSquare, KeyRound, Video, Sparkles
} from 'lucide-react';

// ── Data ──────────────────────────────────────────────────────────────────────
const GUIDES = [
  { icon: KeyRound,     color: '#10b981', label: 'Two-Factor Sign-In (2FA)', desc: 'Use an authenticator app for extra account protection, save backup codes, and manage trusted devices.' },
  { icon: KanbanSquare, color: '#3b82f6', label: 'Project Collaboration', desc: 'Organize team work with task boards, sprints, timelines, releases, saved filters, GitHub links & reports.' },
  { icon: Video,        color: '#8b5cf6', label: 'Voice, Video & Group Calls', desc: 'Clear 1-on-1 voice/video calls and multi-person group calls with automatic reconnect support.' },
  { icon: Sparkles,     color: '#ec4899', label: 'AI Resume Review', desc: 'Get an 18-point resume review with personalized suggestions to strengthen your applications.' },
  { icon: Users,        color: '#6366f1', label: 'Network & Follow',   desc: 'How to follow alumni, accept requests, and build your network.' },
  { icon: Activity,     color: '#06b6d4', label: 'DevPulse Setup',     desc: 'Link GitHub, LeetCode, HackerRank and GFG to track your score.' },
  { icon: Briefcase,    color: '#f59e0b', label: 'Applying to Jobs',   desc: 'Browse job listings and send applications to alumni postings.' },
  { icon: Users,        color: '#8b5cf6', label: 'Mentorship',         desc: 'Request a mentor, accept sessions, and track your progress.' },
  { icon: Calendar,     color: '#10b981', label: 'Events',             desc: 'Register for events, get reminders, and explore archives.' },
  { icon: MessageSquare,color: '#ec4899', label: 'Forum & Posts',      desc: 'Create posts, reply to threads, and earn reputation.' },
  { icon: Code,         color: '#f97316', label: 'Contests',           desc: 'Join contests, submit entries, and view leaderboards.' },
  { icon: Zap,          color: '#f59e0b', label: 'Activity Hub & Streaks', desc: 'Daily habit goals, automated platform verification, streak protection & consistency analytics.' },
  { icon: Shield,       color: '#64748b', label: 'Privacy & Safety',   desc: 'Control your profile visibility, active sessions, and report concerns.' },
];

const FAQ_ITEMS = [
  {
    category: 'Security & Two-Factor (2FA)',
    items: [
      {
        q: 'How do I turn on Two-Factor Authentication (2FA)?',
        a: 'Go to Settings → Security → Two-Factor Authentication and scan the QR code with any authenticator app (such as Google Authenticator, Microsoft Authenticator, Authy, or 1Password). Enter the 6-digit code shown in your app to turn on 2FA.'
      },
      {
        q: 'What are backup recovery codes and where should I store them?',
        a: 'When you turn on 2FA, Alumnex gives you one-time backup recovery codes. Save them in a safe place or password manager—each code lets you sign in once if you lose access to your phone or authenticator app.'
      },
      {
        q: 'How do Trusted Devices work with 2FA?',
        a: 'During sign-in you can mark your current browser or device as trusted so you are not asked for a 6-digit code every time. You can view and remove any trusted device anytime under Settings → Security.'
      },
      {
        q: 'What if I lose both my authenticator app and my backup codes?',
        a: 'Click the recovery link on the 2FA verification screen to request email-verified account recovery. For your protection, recovery links expire automatically.'
      },
      {
        q: 'Can I sign out of other active sessions or devices?',
        a: 'Yes. Go to Settings → Security → Active Sessions to review signed-in devices and sign out of any session immediately.'
      }
    ]
  },
  {
    category: 'Project Collaboration',
    items: [
      {
        q: 'What project tools and views are included in Project Collaboration?',
        a: 'You can start with Scrum, Kanban, Bug Tracking, Software, or General Project templates. Every project includes Overview, Task Board, Backlog, Timeline, Issues, Active Sprints & History, Releases, Reports, Calendar, Components, Project Notes, GitHub Repositories, Saved Filters, Dashboards, and Project Settings (Team Roles, Custom Workflows & Automation).'
      },
      {
        q: 'How do I edit an active or upcoming sprint?',
        a: 'Open Active Sprints in your project and click Edit on any active or planned sprint to update its name, goal, start date, or end date. Completed sprints are kept as read-only history unless reopened.'
      },
      {
        q: 'What happens if I mark a completed sprint as incomplete?',
        a: 'From Sprint History, Project Administrators and Managers can click Mark as Incomplete and choose Planned or Active. Keeping the restore option checked moves both completed and unfinished tasks back into the sprint and updates story points automatically.'
      },
      {
        q: 'How do I search and save custom task filters?',
        a: 'Open Filters in your project sidebar to filter by project, status, priority, task type, or assignee, or switch to advanced search for custom conditions. You can save, star, and share filters with your team.'
      },
      {
        q: 'How do I connect a GitHub repository to my project?',
        a: 'Open GitHub in your project sidebar, click Connect GitHub to sign in securely, and choose the repositories you want to link. Private repositories are never imported unless you explicitly pick them. Once connected, commits, issues, pull requests, and releases stay updated automatically.'
      },
      {
        q: 'Who can manage sprints, workflows, releases, and automation rules?',
        a: 'Each project member has a role (Administrator, Manager, Developer, Contributor, or Viewer). Only Project Administrators and Managers can change team roles, sprints, workflows, releases, and automation rules.'
      }
    ]
  },
  {
    category: 'Activity Hub',
    items: [
      {
        q: 'What is the Activity Hub and how does automated tracking work?',
        a: 'The Activity Hub is Alumnex\'s automated momentum tracker. When you connect platforms like GitHub, LeetCode, and Codeforces, Alumnex periodically scans your public developer activity and automatically verifies your daily goals without manual check-ins.'
      },
      {
        q: 'How are streaks calculated and what is Streak Protection?',
        a: 'Your overall streak increases by 1 day when you complete at least one verified activity or goal during your local day. Streak Protection gives you real-time visibility into whether your momentum is secured or at risk, sending gentle evening alerts if your streak is about to break.'
      },
      {
        q: 'What is the Consistency Index (Score)?',
        a: 'Your Consistency Index (0–100) measures long-term dedication across 7-day to 1-year windows. It factors active days (50%), daily goal execution percentage (30%), and sustained streak length (20%).'
      },
      {
        q: 'Can I set custom reminder times and quiet hours?',
        a: 'Yes. In Activity Hub → Settings, you can configure your exact local reminder time, choose specific active weekdays (starting on Sunday), and define Quiet Hours to silence all notifications during your rest hours.'
      },
      {
        q: 'Can I log goals manually if I don\'t use developer platforms?',
        a: 'Yes. Every goal supports manual completion. You can create custom goals for studying, projects, or interview prep and mark them complete with one tap from Today\'s Action Plan.'
      }
    ]
  },
  {
    category: 'Account',
    items: [
      {
        q: 'How do I verify my email?',
        a: 'After registering, you\'ll receive a verification email. Click the link inside to activate your account. If you didn\'t receive it, check your spam folder or use the "Resend" option on the login page.'
      },
      {
        q: 'How do I change my password?',
        a: 'Go to Settings → Security. Enter your current password, then your new password twice to confirm. Changes take effect immediately.'
      },
      {
        q: 'Can I delete my account?',
        a: 'Yes. Go to Settings → Danger Zone → Delete Account. You\'ll receive an OTP on your email to confirm. This action is permanent and cannot be undone.'
      },
    ]
  },
  {
    category: 'DevPulse',
    items: [
      {
        q: 'How is the Alumnex Score calculated?',
        a: 'GitHub: 1pt/repo + 2pts/follower. LeetCode: Easy=2pts, Medium=5pts, Hard=10pts. HackerRank: 10pts/badge. GFG: coding score ÷ 10. The total is capped at 1000.'
      },
      {
        q: 'My HackerRank / GFG stats are showing "—". Why?',
        a: 'Stats are cached for 2 hours. If you just linked your account, wait a moment and refresh. If the problem persists, ensure your profile is public on those platforms.'
      },
      {
        q: 'How do I verify my profiles?',
        a: 'Go to Settings → DevPulse Integrations → Generate Code. Paste that code in your public bio on the platform (e.g. GitHub bio, LeetCode "About Me"), then click Verify.'
      },
    ]
  },
  {
    category: 'Network',
    items: [
      {
        q: 'How do I follow someone?',
        a: 'Go to the Network page, search for a user, and click Follow. They\'ll receive a follow request notification and must accept before you can see their content.'
      },
      {
        q: 'Can I see who views my profile?',
        a: 'Currently this feature is not available, but it\'s on our roadmap. Stay tuned for updates!'
      },
    ]
  },
  {
    category: 'Chat & Calls',
    items: [
      {
        q: 'Why is my video call connecting but has no audio?',
        a: 'Make sure your browser has permission to access your microphone. In Chrome, click the camera icon in the address bar and allow microphone access, then retry the call.'
      },
      {
        q: 'Who can I message?',
        a: 'You can start a chat with any verified user. Go to Chat → New Conversation and search by name or email.'
      },
      {
        q: 'How do 1-on-1 and group video calls work?',
        a: 'Alumnex supports both 1-on-1 voice/video calls and multi-person group calls directly inside Chat. If your network briefly drops, calls attempt to reconnect automatically.'
      },
    ]
  },
  {
    category: 'AI & Mobile App',
    items: [
      {
        q: 'How does the AI Resume Review work?',
        a: 'Upload your resume in Resume Analyzer to receive an 18-point quality check with personalized tips and section-by-section improvement suggestions.'
      },
      {
        q: 'Is there an Android app with push notifications?',
        a: 'Yes. The Alumnex Connect Android app supports instant push notifications for messages, calls, and reminders, plus seamless sign-in.'
      },
    ]
  },
];

// ── Sub-components ────────────────────────────────────────────────────────────
const GuideCard = ({ icon: Icon, color, label, desc }) => (
  <motion.div
    whileHover={{ y: -3 }}
    className="p-5 rounded-2xl border border-gray-200 dark:border-slate-700/50 bg-white dark:bg-slate-900 hover:border-gray-300 dark:hover:border-slate-600 transition-colors cursor-default"
  >
    <div className="w-10 h-10 rounded-xl flex items-center justify-center mb-3" style={{ background: `${color}20` }}>
      <Icon className="w-5 h-5" style={{ color }} />
    </div>
    <p className="text-sm font-semibold text-gray-900 dark:text-white mb-1">{label}</p>
    <p className="text-xs text-gray-500 dark:text-slate-500 leading-relaxed">{desc}</p>
  </motion.div>
);

const FaqItem = ({ q, a }) => {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-b border-gray-200 dark:border-slate-700/50 last:border-0">
      <button
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-start justify-between py-4 text-left hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors gap-4"
      >
        <span className={`text-sm font-medium transition-colors ${open ? 'text-indigo-600 dark:text-indigo-400' : 'text-gray-900 dark:text-white'}`}>{q}</span>
        {open ? <ChevronUp className="w-4 h-4 text-gray-500 dark:text-slate-500 flex-shrink-0 mt-0.5" />
               : <ChevronDown className="w-4 h-4 text-gray-500 dark:text-slate-500 flex-shrink-0 mt-0.5" />}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            <p className="text-sm text-gray-600 dark:text-slate-400 leading-relaxed pb-4">{a}</p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

// ── Main Component ────────────────────────────────────────────────────────────
const HelpCentrePage = () => {
  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState('All');

  const categories = useMemo(() => ['All', ...FAQ_ITEMS.map(f => f.category)], []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return FAQ_ITEMS.map(section => ({
      ...section,
      items: section.items.filter(
        item =>
          (activeCategory === 'All' || activeCategory === section.category) &&
          (!q || item.q.toLowerCase().includes(q) || item.a.toLowerCase().includes(q))
      )
    })).filter(s => s.items.length > 0);
  }, [search, activeCategory]);

  return (
    <div className="max-w-4xl mx-auto space-y-8 pb-10 px-4 sm:px-6 lg:px-8">

      {/* Hero */}
        <motion.div
          initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}
          className="rounded-3xl p-10 relative overflow-hidden text-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 shadow-xl"
        >
        <div className="absolute inset-0 pointer-events-none">
          <div className="absolute top-0 left-1/2 -translate-x-1/2 w-96 h-40 bg-indigo-600/15 rounded-full blur-3xl" />
        </div>
        <div className="relative z-10">
          <div className="w-16 h-16 rounded-2xl bg-indigo-500/20 border border-indigo-500/30 flex items-center justify-center mx-auto mb-5">
            <LifeBuoy className="w-8 h-8 text-indigo-400" />
          </div>
            <h1 className="text-3xl font-black text-slate-900 dark:text-white mb-3">Help Centre</h1>
            <p className="text-slate-600 dark:text-indigo-100 leading-relaxed mb-7 max-w-lg mx-auto">
              Search our knowledge base, browse guides, or reach out to our support team.
            </p>
            {/* Search */}
            <div className="relative max-w-xl mx-auto">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400 dark:text-indigo-200 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search questions, topics, features."
                className="w-full pl-12 pr-4 py-3.5 rounded-2xl bg-slate-100 dark:bg-white/10 border border-slate-200 dark:border-white/20 text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-indigo-200 focus:outline-none focus:border-indigo-500 focus:bg-white dark:focus:border-white dark:focus:bg-white/20 transition-colors text-sm backdrop-blur-md"
              />
          </div>
        </div>
      </motion.div>

      {/* Quick Guides */}
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-indigo-600 dark:text-indigo-400" /> Quick Guides
          </h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {GUIDES.map(g => <GuideCard key={g.label} {...g} />)}
        </div>
      </motion.div>

      {/* FAQs */}
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 }}>
        <h2 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2 mb-4">
          <Zap className="w-5 h-5 text-cyan-600 dark:text-cyan-400" /> Frequently Asked Questions
        </h2>

        {/* Category filter pills */}
        <div className="flex flex-wrap gap-2 mb-5">
          {categories.map(cat => (
            <button
              key={cat}
              onClick={() => setActiveCategory(cat)}
              className={`px-4 py-1.5 rounded-full text-xs font-semibold border transition-all ${
                activeCategory === cat
                  ? 'bg-indigo-50 dark:bg-indigo-500/20 border-indigo-200 dark:border-indigo-500 text-indigo-700 dark:text-indigo-300'
                  : 'border-gray-200 dark:border-slate-700/50 text-gray-600 dark:text-slate-500 hover:border-gray-300 dark:hover:border-slate-600 hover:text-gray-900 dark:hover:text-slate-300'
              }`}
            >{cat}</button>
          ))}
        </div>

        {filtered.length === 0 ? (
          <div className="text-center py-12 text-gray-500 dark:text-slate-500">
            <Search className="w-10 h-10 mx-auto mb-3 text-gray-500 dark:text-slate-700" />
            <p className="font-medium">No results for "{search}"</p>
            <p className="text-sm mt-1">Try a different keyword or browse categories above.</p>
          </div>
        ) : (
          <div className="space-y-4">
            {filtered.map(section => (
              <div key={section.category} className="rounded-2xl border border-gray-200 dark:border-slate-700/50 bg-white dark:bg-slate-900 px-5 shadow-sm">
                <p className="text-xs font-bold text-gray-500 dark:text-slate-500 uppercase tracking-widest pt-4 pb-2">{section.category}</p>
                {section.items.map(item => <FaqItem key={item.q} {...item} />)}
              </div>
            ))}
          </div>
        )}
      </motion.div>

      {/* Still need help */}
      <motion.div
        initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }}
        className="rounded-3xl p-8 border border-gray-200 dark:border-slate-700/50 bg-white dark:bg-slate-900 shadow-sm flex flex-col sm:flex-row items-center justify-between gap-6"
      >
        <div>
          <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-1">Still need help?</h3>
          <p className="text-sm text-gray-500 dark:text-slate-400">Can't find what you're looking for? Submit feedback or send us an email.</p>
        </div>
        <div className="flex flex-col sm:flex-row gap-3 flex-shrink-0">
          <Link
            to="/feedback"
            className="flex items-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold rounded-xl transition-colors whitespace-nowrap shadow-sm"
          >
            <MessageSquare className="w-4 h-4" /> Submit Feedback
          </Link>
          <a
            href="mailto:support@alumnex.com"
            className="flex items-center gap-2 px-5 py-2.5 border border-gray-200 dark:border-slate-700 hover:border-gray-300 dark:hover:border-slate-600 text-gray-700 dark:text-slate-300 hover:text-gray-900 dark:hover:text-white text-sm font-semibold rounded-xl transition-colors whitespace-nowrap"
          >
            <Mail className="w-4 h-4" /> Email Us
            <ExternalLink className="w-3 h-3 text-gray-500 dark:text-slate-500" />
          </a>
        </div>
      </motion.div>

    </div>
  );
};

export default HelpCentrePage;
