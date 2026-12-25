import React from 'react';
import {
  Bell,
  Briefcase,
  Calendar,
  Flame,
  Megaphone,
  MessageSquare,
  PhoneMissed,
  ShieldAlert,
  UserCheck,
  Users,
  ArrowRight
} from 'lucide-react';
import SafeMessageRenderer from '../ui/SafeMessageRenderer';
import { toPlainTextPreview } from '../../utils/messageFormatting';

/**
 * Classifies a notification into its intended visual category, icon, badge styling,
 * metadata hints, and default call-to-action label.
 */
export function getNotificationPresentation(notification = {}) {
  const type = String(notification.type || '').toLowerCase();
  const title = String(notification.title || '').toLowerCase();
  const category = String(notification.metadata?.category || '').toLowerCase();
  const related = notification.relatedData || {};
  const data = related.data || {};

  // Call notifications (often stored as system-announcement with callId in relatedData)
  if (
    type.startsWith('call') ||
    Boolean(related.callId || data.callId) ||
    /missed (video|voice) call/.test(title)
  ) {
    return {
      kind: 'call',
      label: 'Call',
      Icon: PhoneMissed,
      iconBg: 'bg-rose-500/15 text-rose-600 dark:text-rose-400',
      badgeClass: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/20',
      actionLabel: 'Open Chat',
      defaultRoute: '/chat'
    };
  }

  // Security & MFA notifications
  if (
    type.includes('security') ||
    type.includes('mfa') ||
    type.includes('password') ||
    type.includes('trusted-device') ||
    category === 'securityalerts'
  ) {
    return {
      kind: 'security',
      label: 'Security',
      Icon: ShieldAlert,
      iconBg: 'bg-red-500/15 text-red-600 dark:text-red-400',
      badgeClass: 'bg-red-500/10 text-red-700 dark:text-red-300 border-red-500/20',
      actionLabel: 'Review Security',
      defaultRoute: '/settings?tab=security'
    };
  }

  // Mentorship notifications
  if (type.includes('mentorship') || Boolean(related.mentorshipId)) {
    return {
      kind: 'mentorship',
      label: 'Mentorship',
      Icon: UserCheck,
      iconBg: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
      badgeClass: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20',
      actionLabel: type.includes('request') ? 'Review Request' : 'View Mentorship',
      defaultRoute: '/mentorship'
    };
  }

  // Job & referral notifications
  if (
    type.includes('job') ||
    type.includes('referral') ||
    type.includes('career') ||
    Boolean(related.jobId) ||
    category === 'jobalerts'
  ) {
    return {
      kind: 'job',
      label: type.includes('referral') ? 'Job Referral' : 'Jobs & Careers',
      Icon: Briefcase,
      iconBg: 'bg-blue-500/15 text-blue-600 dark:text-blue-400',
      badgeClass: 'bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/20',
      actionLabel: type.includes('referral') ? 'View Referral' : 'View Opportunity',
      defaultRoute: '/jobs'
    };
  }

  // Event, contest, interview, and deadline reminders
  if (
    type.includes('event') ||
    type.includes('contest') ||
    type.includes('interview') ||
    type.includes('deadline') ||
    Boolean(related.eventId || related.contestId)
  ) {
    return {
      kind: 'event',
      label: type.includes('contest') ? 'Contest' : type.includes('interview') ? 'Interview' : 'Event',
      Icon: Calendar,
      iconBg: 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
      badgeClass: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20',
      actionLabel: type.includes('contest') ? 'View Contest' : 'View Event',
      defaultRoute: type.includes('contest') ? '/contests' : '/events'
    };
  }

  // Direct/group chat messages
  if (type === 'message-received' || type === 'chat-message' || Boolean(related.messageId)) {
    return {
      kind: 'message',
      label: 'Message',
      Icon: MessageSquare,
      iconBg: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400',
      badgeClass: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/20',
      actionLabel: 'Reply',
      defaultRoute: '/chat'
    };
  }

  // Activity intelligence notifications
  if (
    type.startsWith('activity-') ||
    type.startsWith('streak-') ||
    type.startsWith('goal-') ||
    type === 'weekly-activity-summary' ||
    type === 'dev-activity-update' ||
    ['activity', 'streakalert', 'milestonealert', 'dailyreminder', 'goalcompletion', 'weeklysummary'].includes(category)
  ) {
    return {
      kind: 'activity',
      label: 'Activity',
      Icon: Flame,
      iconBg: 'bg-orange-500/15 text-orange-600 dark:text-orange-400',
      badgeClass: 'bg-orange-500/10 text-orange-700 dark:text-orange-300 border-orange-500/20',
      actionLabel: 'Open Activity',
      defaultRoute: '/activity'
    };
  }

  // Social / network / forum notifications
  if (
    type.includes('follow') ||
    type.includes('connection') ||
    type.includes('forum') ||
    type === 'profile-view'
  ) {
    return {
      kind: 'social',
      label: type.includes('forum') ? 'Forum' : 'Network',
      Icon: Users,
      iconBg: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400',
      badgeClass: 'bg-cyan-500/10 text-cyan-700 dark:text-cyan-300 border-cyan-500/20',
      actionLabel: type.includes('forum') ? 'Open Forum' : 'View Network',
      defaultRoute: type.includes('forum') ? '/forum' : '/network'
    };
  }

  // System announcements & admin notices
  if (
    type.includes('system') ||
    type.includes('admin') ||
    type.includes('account') ||
    type === 'role_changed'
  ) {
    return {
      kind: 'system',
      label: 'Announcement',
      Icon: Megaphone,
      iconBg: 'bg-purple-500/15 text-purple-600 dark:text-purple-400',
      badgeClass: 'bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-500/20',
      actionLabel: notification.actionUrl ? 'View Details' : null,
      defaultRoute: notification.actionUrl || '/notifications'
    };
  }

  return {
    kind: 'general',
    label: 'Update',
    Icon: Bell,
    iconBg: 'bg-slate-500/15 text-slate-600 dark:text-slate-300',
    badgeClass: 'bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-500/20',
    actionLabel: notification.actionUrl ? 'View' : null,
    defaultRoute: notification.actionUrl || '/notifications'
  };
}

function buildMetadataChips(notification = {}) {
  const chips = [];
  const related = notification.relatedData || {};
  const data = related.data || {};

  if (notification.sender?.name) {
    chips.push(`From ${notification.sender.name}`);
  }
  if (related.jobId?.title || data.jobTitle) {
    chips.push(related.jobId?.title || data.jobTitle);
  }
  if (related.jobId?.company || data.company) {
    chips.push(related.jobId?.company || data.company);
  }
  if (related.eventId?.title || data.eventTitle) {
    chips.push(related.eventId?.title || data.eventTitle);
  }
  const eventDateRaw = related.eventId?.date || related.contestId?.startTime || data.eventDate || data.date;
  if (eventDateRaw) {
    const parsed = new Date(eventDateRaw);
    if (!Number.isNaN(parsed.getTime())) {
      chips.push(parsed.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }));
    }
  }
  if (notification.priority === 'urgent' || notification.priority === 'high') {
    chips.push(notification.priority === 'urgent' ? 'Urgent' : 'High Priority');
  }

  return chips.slice(0, 4);
}

/**
 * Notification card preserving type-specific icon, category badge, distinct title,
 * richly formatted body (via SafeMessageRenderer), metadata chips, timestamp, and action.
 */
const NotificationCard = ({
  notification,
  formattedTime,
  onClick,
  onActionClick
}) => {
  const meta = getNotificationPresentation(notification);
  const { Icon } = meta;
  const chips = buildMetadataChips(notification);
  const bodyContent = notification.content || notification.message || '';
  const safeTitle = toPlainTextPreview(notification.title || meta.label);
  const showAction = Boolean(meta.actionLabel && (notification.actionUrl || meta.defaultRoute));

  return (
    <article
      onClick={() => onClick?.(notification)}
      className={`p-3.5 sm:p-5 w-full max-w-full min-w-0 overflow-hidden transition-colors cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800/50 ${
        !notification.isRead ? 'bg-primary-50/35 dark:bg-primary-900/10' : ''
      }`}
    >
      <div className="flex items-start gap-2.5 sm:gap-4 w-full min-w-0">
        <div className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${meta.iconBg}`}>
          <Icon className="w-4 h-4 sm:w-5 sm:h-5" />
        </div>

        <div className="flex-1 min-w-0 max-w-full">
          <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1 mb-1 min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0 max-w-full">
              <span className={`px-2 py-0.5 text-[10px] sm:text-[11px] font-semibold rounded-full border flex-shrink-0 ${meta.badgeClass}`}>
                {meta.label}
              </span>
              <h3 className={`text-sm sm:text-base text-gray-900 dark:text-white break-words [overflow-wrap:anywhere] min-w-0 ${!notification.isRead ? 'font-bold' : 'font-semibold'}`}>
                {safeTitle}
              </h3>
            </div>
            <span className="text-[11px] sm:text-xs text-gray-500 dark:text-gray-400 whitespace-nowrap flex-shrink-0">
              {formattedTime}
            </span>
          </div>

          {bodyContent && (
            <SafeMessageRenderer
              content={bodyContent}
              compact
              className={`text-xs sm:text-sm text-gray-600 dark:text-gray-300 mt-1 [overflow-wrap:anywhere] ${!notification.isRead ? 'font-medium' : ''}`}
              onInternalLinkClick={(e) => e.stopPropagation()}
            />
          )}

          {(chips.length > 0 || showAction) && (
            <div className="flex flex-wrap items-center justify-between gap-2 mt-2.5 min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                {chips.map((chip, idx) => (
                  <span
                    key={`${chip}-${idx}`}
                    className="px-2 py-0.5 text-[10px] sm:text-[11px] font-medium rounded-md bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 break-words max-w-full"
                  >
                    {chip}
                  </span>
                ))}
              </div>
              {showAction && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    (onActionClick || onClick)?.(notification);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-primary-600 dark:text-primary-400 hover:text-primary-700 dark:hover:text-primary-300 flex-shrink-0"
                >
                  {meta.actionLabel}
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
        </div>

        {!notification.isRead && (
          <div className="flex-shrink-0 pt-2">
            <span className="w-2 h-2 sm:w-2.5 sm:h-2.5 bg-primary-500 rounded-full inline-block shadow-sm" aria-label="Unread" />
          </div>
        )}
      </div>
    </article>
  );
};

export default NotificationCard;
