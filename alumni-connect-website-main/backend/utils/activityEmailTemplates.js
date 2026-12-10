/**
 * Activity Hub email templates for Alumnex Connect
 * Reuses the existing email infrastructure (sendEmail.js)
 */

const getPortalUrl = () => {
  const envUrl = process.env.PORTAL_URL || process.env.FRONTEND_URL;
  if (envUrl) {
    const urls = envUrl.split(',').map(u => u.trim().replace(/\/+$/, ''));
    const prod = urls.find(u => u.startsWith('https://'));
    if (prod) return prod;
    if (urls[0] && !urls[0].includes('localhost')) return urls[0];
  }
  return 'https://alumnex-connect.onrender.com';
};

const baseStyle = `
  font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
  max-width: 600px;
  margin: 0 auto;
  background: #ffffff;
  border-radius: 12px;
  overflow: hidden;
  border: 1px solid #e5e7eb;
`;

const headerStyle = `
  background: linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%);
  padding: 32px 24px;
  text-align: center;
  color: #ffffff;
`;

const bodyStyle = `padding: 24px;`;

const btnStyle = `
  display: inline-block;
  background: linear-gradient(135deg, #4f46e5, #7c3aed);
  color: #ffffff;
  padding: 12px 28px;
  text-decoration: none;
  border-radius: 8px;
  font-weight: 600;
  font-size: 14px;
`;

const footerStyle = `
  padding: 16px 24px;
  background: #f9fafb;
  text-align: center;
  font-size: 12px;
  color: #9ca3af;
  border-top: 1px solid #e5e7eb;
`;

/**
 * Daily Activity Reminder Email
 */
const getDailyReminderTemplate = (user, pendingGoals = [], streakInfo = {}) => {
  const portalUrl = getPortalUrl();
  const goalsList = pendingGoals.map(g => `
    <tr>
      <td style="padding: 8px 12px; border-bottom: 1px solid #f3f4f6;">
        <span style="font-size: 14px; color: #374151;">☐ ${g.title}</span>
        ${g.target ? `<br><span style="font-size: 12px; color: #9ca3af;">${g.target}</span>` : ''}
      </td>
    </tr>
  `).join('');

  return `
    <div style="${baseStyle}">
      <div style="${headerStyle}">
        <h1 style="margin: 0; font-size: 22px; font-weight: 700;">🔔 Daily Activity Reminder</h1>
        <p style="margin: 8px 0 0 0; font-size: 14px; opacity: 0.9;">Stay consistent, stay ahead</p>
      </div>
      <div style="${bodyStyle}">
        <p style="font-size: 15px; color: #374151; margin: 0 0 16px 0;">Hi <strong>${user.name}</strong>,</p>
        
        ${streakInfo.currentStreak > 0 ? `
          <div style="background: #fef3c7; border-left: 4px solid #f59e0b; padding: 12px 16px; border-radius: 0 8px 8px 0; margin-bottom: 16px;">
            <p style="margin: 0; font-size: 14px; color: #92400e;">
              🔥 <strong>${streakInfo.currentStreak}-day streak!</strong> Don't break it.
            </p>
          </div>
        ` : ''}
        
        <p style="font-size: 14px; color: #6b7280; margin: 0 0 12px 0;">
          You have <strong>${pendingGoals.length} goal${pendingGoals.length !== 1 ? 's' : ''}</strong> remaining for today:
        </p>
        
        ${goalsList ? `
          <table style="width: 100%; border-collapse: collapse; background: #f9fafb; border-radius: 8px; overflow: hidden; margin-bottom: 20px;">
            ${goalsList}
          </table>
        ` : ''}
        
        <div style="text-align: center; margin: 24px 0;">
          <a href="${portalUrl}/activity" style="${btnStyle}">Open Activity Hub →</a>
        </div>
      </div>
      <div style="${footerStyle}">
        <p style="margin: 0;">You're receiving this because you enabled daily reminders on Alumnex Connect.</p>
        <p style="margin: 4px 0 0 0;">
          <a href="${portalUrl}/activity" style="color: #6366f1; text-decoration: none;">Manage reminder preferences</a>
        </p>
      </div>
    </div>
  `;
};

/**
 * Streak Warning Email
 */
const getStreakWarningTemplate = (user, streakInfo = {}) => {
  const portalUrl = getPortalUrl();
  return `
    <div style="${baseStyle}">
      <div style="${headerStyle.replace('#4f46e5', '#ef4444').replace('#7c3aed', '#f97316')}">
        <h1 style="margin: 0; font-size: 22px; font-weight: 700;">⚠️ Your Streak Needs Attention</h1>
        <p style="margin: 8px 0 0 0; font-size: 14px; opacity: 0.9;">Don't lose your progress</p>
      </div>
      <div style="${bodyStyle}">
        <p style="font-size: 15px; color: #374151; margin: 0 0 16px 0;">Hi <strong>${user.name}</strong>,</p>
        
        <div style="background: #fef2f2; border-left: 4px solid #ef4444; padding: 12px 16px; border-radius: 0 8px 8px 0; margin-bottom: 16px;">
          <p style="margin: 0; font-size: 14px; color: #991b1b;">
            🔥 Your <strong>${streakInfo.currentStreak || 0}-day streak</strong> hasn't been completed today yet.
          </p>
        </div>
        
        <p style="font-size: 14px; color: #6b7280; margin: 0 0 20px 0;">
          You've worked hard to build this habit. Complete at least one activity to keep your streak going.
        </p>
        
        <div style="text-align: center; margin: 24px 0;">
          <a href="${portalUrl}/activity" style="${btnStyle.replace('#4f46e5', '#ef4444').replace('#7c3aed', '#f97316')}">Keep My Streak →</a>
        </div>
      </div>
      <div style="${footerStyle}">
        <p style="margin: 0;">
          <a href="${portalUrl}/activity" style="color: #6366f1; text-decoration: none;">Manage reminder preferences</a>
        </p>
      </div>
    </div>
  `;
};

/**
 * Goal Completed Celebration Email
 */
const getGoalCompletedTemplate = (user, goalTitle, streakInfo = {}) => {
  const portalUrl = getPortalUrl();
  return `
    <div style="${baseStyle}">
      <div style="${headerStyle.replace('#4f46e5', '#059669').replace('#7c3aed', '#10b981')}">
        <h1 style="margin: 0; font-size: 22px; font-weight: 700;">🎉 Goal Completed!</h1>
        <p style="margin: 8px 0 0 0; font-size: 14px; opacity: 0.9;">Great work, keep it up</p>
      </div>
      <div style="${bodyStyle}">
        <p style="font-size: 15px; color: #374151; margin: 0 0 16px 0;">Hi <strong>${user.name}</strong>,</p>
        
        <div style="background: #ecfdf5; border-left: 4px solid #10b981; padding: 12px 16px; border-radius: 0 8px 8px 0; margin-bottom: 16px;">
          <p style="margin: 0; font-size: 14px; color: #065f46;">
            ✓ <strong>${goalTitle}</strong> — completed for today!
          </p>
        </div>
        
        ${streakInfo.currentStreak > 0 ? `
          <p style="font-size: 14px; color: #6b7280; margin: 0 0 12px 0;">
            🔥 Current streak: <strong>${streakInfo.currentStreak} day${streakInfo.currentStreak !== 1 ? 's' : ''}</strong>
          </p>
        ` : ''}
        
        <div style="text-align: center; margin: 24px 0;">
          <a href="${portalUrl}/activity" style="${btnStyle.replace('#4f46e5', '#059669').replace('#7c3aed', '#10b981')}">View Activity Hub →</a>
        </div>
      </div>
      <div style="${footerStyle}">
        <p style="margin: 0;">
          <a href="${portalUrl}/activity" style="color: #6366f1; text-decoration: none;">Manage notification preferences</a>
        </p>
      </div>
    </div>
  `;
};

/**
 * Streak Milestone Email
 */
const getStreakMilestoneTemplate = (user, milestone, streakType = 'activity') => {
  const portalUrl = getPortalUrl();
  return `
    <div style="${baseStyle}">
      <div style="${headerStyle.replace('#4f46e5', '#7c3aed').replace('#7c3aed', '#a855f7')}">
        <h1 style="margin: 0; font-size: 22px; font-weight: 700;">🏆 Streak Milestone!</h1>
        <p style="margin: 8px 0 0 0; font-size: 14px; opacity: 0.9;">${milestone} days of consistency</p>
      </div>
      <div style="${bodyStyle}">
        <p style="font-size: 15px; color: #374151; margin: 0 0 16px 0;">Hi <strong>${user.name}</strong>,</p>
        
        <div style="text-align: center; margin: 20px 0;">
          <div style="display: inline-block; background: linear-gradient(135deg, #fef3c7, #fde68a); border-radius: 50%; width: 80px; height: 80px; line-height: 80px; font-size: 32px;">
            🏆
          </div>
          <h2 style="margin: 12px 0 4px 0; color: #1f2937; font-size: 28px;">${milestone} Days!</h2>
          <p style="margin: 0; color: #6b7280; font-size: 14px;">You've maintained your ${streakType} habit for ${milestone} consecutive days.</p>
        </div>
        
        <p style="font-size: 14px; color: #6b7280; margin: 16px 0;">
          This is an incredible achievement. Consistency is what separates those who wish from those who do. Keep building! 💪
        </p>
        
        <div style="text-align: center; margin: 24px 0;">
          <a href="${portalUrl}/activity" style="${btnStyle}">Continue Your Journey →</a>
        </div>
      </div>
      <div style="${footerStyle}">
        <p style="margin: 0;">
          <a href="${portalUrl}/activity" style="color: #6366f1; text-decoration: none;">Manage notification preferences</a>
        </p>
      </div>
    </div>
  `;
};

/**
 * Weekly Activity Summary Email
 */
const getWeeklyActivitySummaryTemplate = (user, summary = {}) => {
  const portalUrl = getPortalUrl();
  const codingDays = summary.coding?.activeDays || 0;
  const learningDays = summary.learning?.activeDays || 0;
  const projectDays = summary.project?.activeDays || 0;
  const careerDays = summary.career?.activeDays || 0;
  const activeDaysCount = summary.activeDaysCount || 0;
  const goalsCompleted = summary.goalsCompleted ?? summary.totalActivities ?? 0;
  const longestStreak = summary.longestStreak || 0;
  const currentStreak = summary.currentStreak || 0;
  const consistencyScore = summary.consistencyScore ?? null;
  const highlights = Array.isArray(summary.recentHighlights) ? summary.recentHighlights : [];
  const percentChange = summary.comparison?.percentChange;

  return `
    <div style="${baseStyle}">
      <div style="${headerStyle}">
        <h1 style="margin: 0; font-size: 22px; font-weight: 700;">📊 Your Live Weekly Activity Summary</h1>
        <p style="margin: 8px 0 0 0; font-size: 14px; opacity: 0.9;">${summary.period?.start || ''} → ${summary.period?.end || ''}</p>
      </div>
      <div style="${bodyStyle}">
        <p style="font-size: 15px; color: #374151; margin: 0 0 16px 0;">Hi <strong>${user.name}</strong>, here is your live Activity Intelligence summary for the week (${activeDaysCount}/7 active days):</p>

        ${percentChange ? `
          <div style="background: #eef2ff; border-left: 4px solid #4f46e5; padding: 10px 14px; border-radius: 0 8px 8px 0; margin-bottom: 16px; font-size: 13px; color: #312e81;">
            Week-over-week change: <strong>${percentChange}</strong> compared to last week${consistencyScore !== null ? ` &bull; Consistency Score: <strong>${consistencyScore}/100</strong>` : ''}.
          </div>
        ` : (consistencyScore !== null ? `
          <div style="background: #eef2ff; border-left: 4px solid #4f46e5; padding: 10px 14px; border-radius: 0 8px 8px 0; margin-bottom: 16px; font-size: 13px; color: #312e81;">
            Consistency Score: <strong>${consistencyScore}/100</strong> (${summary.consistencyGrade || 'Active'}) &bull; Current Streak: <strong>${currentStreak} day${currentStreak === 1 ? '' : 's'}</strong>
          </div>
        ` : '')}
        
        <table style="width: 100%; border-collapse: collapse; margin-bottom: 20px;">
          <tr>
            <td style="padding: 12px; background: #eff6ff; border-radius: 8px 0 0 0; text-align: center; width: 50%;">
              <div style="font-size: 24px; font-weight: 700; color: #1e40af;">${codingDays}/7</div>
              <div style="font-size: 12px; color: #6b7280; margin-top: 4px;">Coding Days (${summary.coding?.count || 0} logs)</div>
            </td>
            <td style="padding: 12px; background: #f0fdf4; border-radius: 0 8px 0 0; text-align: center; width: 50%;">
              <div style="font-size: 24px; font-weight: 700; color: #166534;">${learningDays}/7</div>
              <div style="font-size: 12px; color: #6b7280; margin-top: 4px;">Learning Days (${summary.learning?.count || 0} logs)</div>
            </td>
          </tr>
          <tr>
            <td style="padding: 12px; background: #fef3c7; border-radius: 0 0 0 8px; text-align: center;">
              <div style="font-size: 24px; font-weight: 700; color: #92400e;">${goalsCompleted}</div>
              <div style="font-size: 12px; color: #6b7280; margin-top: 4px;">Completed Activities (${projectDays + careerDays} proj/career days)</div>
            </td>
            <td style="padding: 12px; background: #faf5ff; border-radius: 0 0 8px 0; text-align: center;">
              <div style="font-size: 24px; font-weight: 700; color: #7c3aed;">🔥 ${currentStreak} / ${longestStreak}</div>
              <div style="font-size: 12px; color: #6b7280; margin-top: 4px;">Current / Best Streak</div>
            </td>
          </tr>
        </table>

        ${highlights.length > 0 ? `
          <div style="background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px; padding: 14px; margin-bottom: 20px;">
            <p style="margin: 0 0 8px 0; font-size: 13px; font-weight: 700; color: #111827;">Recent Verified Highlights</p>
            <ul style="margin: 0; padding-left: 18px; font-size: 13px; color: #374151; line-height: 1.6;">
              ${highlights.map(item => `<li><strong>${item.title}</strong> (${item.date})</li>`).join('')}
            </ul>
          </div>
        ` : ''}
        
        <div style="text-align: center; margin: 24px 0;">
          <a href="${portalUrl}/activity" style="${btnStyle}">View Full Activity Hub →</a>
        </div>
      </div>
      <div style="${footerStyle}">
        <p style="margin: 0;">You're receiving this weekly summary because you enabled it on Alumnex Connect.</p>
        <p style="margin: 4px 0 0 0;">
          <a href="${portalUrl}/activity" style="color: #6366f1; text-decoration: none;">Manage preferences</a>
        </p>
      </div>
    </div>
  `;
};

/**
 * Platform Broadcast Announcement Email Template: Activity Hub Launch
 */
const getActivityHubAnnouncementTemplate = (user) => {
  const portalUrl = getPortalUrl();
  const userName = user?.name ? user.name.split(' ')[0] : 'Member';

  return `
    <div style="${baseStyle}">
      <div style="${headerStyle}">
        <div style="display: inline-block; background: rgba(255, 255, 255, 0.2); padding: 4px 12px; border-radius: 20px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 12px;">
          ⚡ Major Feature Release
        </div>
        <h1 style="margin: 0; font-size: 24px; font-weight: 800; line-height: 1.3;">
          Introducing Activity Hub
        </h1>
        <p style="margin: 8px 0 0 0; font-size: 14px; opacity: 0.95;">
          Automated habit tracking & career momentum intelligence
        </p>
      </div>

      <div style="${bodyStyle}">
        <p style="font-size: 15px; color: #374151; margin: 0 0 16px 0;">
          Hi <strong>${userName}</strong>,
        </p>
        
        <p style="font-size: 14px; color: #4b5563; line-height: 1.6; margin: 0 0 20px 0;">
          Consistency is the #1 predictor of career breakthroughs. Today, we're thrilled to introduce <strong>Activity Hub</strong> — an intelligent, automated momentum engine built right into your Alumnex Connect portal.
        </p>

        <!-- Feature Grid Table -->
        <table style="width: 100%; border-collapse: collapse; margin-bottom: 24px;">
          <tr>
            <td style="padding: 14px; background: #f8fafc; border-radius: 8px; margin-bottom: 10px; border: 1px solid #e2e8f0;">
              <div style="font-size: 15px; font-weight: 700; color: #1e293b; margin-bottom: 4px;">
                ⚡ Automated Platform Verification
              </div>
              <div style="font-size: 13px; color: #64748b; line-height: 1.5;">
                Link GitHub, LeetCode, and Codeforces to automatically verify your daily commits, solved problems, and contest ratings without manual logging.
              </div>
            </td>
          </tr>
          <tr><td style="height: 10px;"></td></tr>
          <tr>
            <td style="padding: 14px; background: #fffbeb; border-radius: 8px; margin-bottom: 10px; border: 1px solid #fef3c7;">
              <div style="font-size: 15px; font-weight: 700; color: #92400e; margin-bottom: 4px;">
                🔥 Streak Center & Protection
              </div>
              <div style="font-size: 13px; color: #78350f; line-height: 1.5;">
                Build compounding daily streaks across Coding, Learning, Projects, and Career. Real-time streak protection alerts you before your day boundary resets.
              </div>
            </td>
          </tr>
          <tr><td style="height: 10px;"></td></tr>
          <tr>
            <td style="padding: 14px; background: #f0fdf4; border-radius: 8px; margin-bottom: 10px; border: 1px solid #dcfce7;">
              <div style="font-size: 15px; font-weight: 700; color: #166534; margin-bottom: 4px;">
                📊 0–100 Consistency Score
              </div>
              <div style="font-size: 13px; color: #14532d; line-height: 1.5;">
                Evaluate your long-term dedication with an objective Consistency Index factoring active days (50%), goal completion (30%), and streak continuity (20%).
              </div>
            </td>
          </tr>
          <tr><td style="height: 10px;"></td></tr>
          <tr>
            <td style="padding: 14px; background: #f5f3ff; border-radius: 8px; border: 1px solid #ede9fe;">
              <div style="font-size: 15px; font-weight: 700; color: #5b21b6; margin-bottom: 4px;">
                📱 Designed for Mobile & Desktop
              </div>
              <div style="font-size: 13px; color: #4c1d95; line-height: 1.5;">
                Enjoy a focused mobile activity briefing with one-tap habit completion, Sunday-first weekly calendar dots, and Apple-style settings navigation.
              </div>
            </td>
          </tr>
        </table>

        <!-- CTA Button -->
        <div style="text-align: center; margin: 30px 0 24px 0;">
          <a href="${portalUrl}/activity" style="${btnStyle}">
            Launch Your Activity Hub →
          </a>
        </div>

        <p style="font-size: 12px; color: #6b7280; text-align: center; margin: 0;">
          Ready to set your first goal? It takes less than 30 seconds to connect your accounts.
        </p>
      </div>

      <div style="${footerStyle}">
        <p style="margin: 0; font-weight: 600; color: #4b5563;">Alumnex Connect — Career & Mentorship Portal</p>
        <p style="margin: 4px 0 0 0;">
          <a href="${portalUrl}/activity?tab=settings" style="color: #6366f1; text-decoration: none;">Notification Settings</a> &bull; 
          <a href="${portalUrl}/faq" style="color: #6366f1; text-decoration: none;">FAQ & Help</a>
        </p>
      </div>
    </div>
  `;
};

module.exports = {
  getDailyReminderTemplate,
  getStreakWarningTemplate,
  getGoalCompletedTemplate,
  getStreakMilestoneTemplate,
  getWeeklyActivitySummaryTemplate,
  getActivityHubAnnouncementTemplate
};

