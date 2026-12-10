/**
 * Helper to get the canonical public portal URL for email hyperlinks
 * Prioritizes production deployment URL https://alumnex-connect.onrender.com
 */
const getPortalUrl = (providedUrl) => {
  if (providedUrl && !providedUrl.includes('localhost')) {
    return providedUrl.replace(/\/+$/, '');
  }
  const envUrl = process.env.PORTAL_URL || process.env.FRONTEND_URL;
  if (envUrl) {
    const urls = envUrl.split(',').map(u => u.trim().replace(/\/+$/, ''));
    const prod = urls.find(u => u.startsWith('https://'));
    if (prod) return prod;
    if (urls[0] && !urls[0].includes('localhost')) return urls[0];
  }
  return 'https://alumnex-connect.onrender.com';
};

const getNewPeerEmailTemplate = (newUser, recipient) => `
  <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e5e7eb; border-radius: 8px;">
    <h1 style="color: #4f46e5; text-align: center;">New Peer in Your Department!</h1>
    <p>Hi ${recipient.name},</p>
    <p>We thought you'd like to know that <strong>${newUser.name}</strong> just joined Alumnex Connect!</p>
    
    <div style="background-color: #f3f4f6; padding: 15px; border-radius: 6px; margin: 20px 0;">
      <p style="margin: 0;"><strong>Role:</strong> ${newUser.role.charAt(0).toUpperCase() + newUser.role.slice(1)}</p>
      <p style="margin: 5px 0 0 0;"><strong>College:</strong> ${newUser.college || 'Not specified'}</p>
      <p style="margin: 5px 0 0 0;"><strong>Department:</strong> ${newUser.department || 'Not specified'}</p>
    </div>

    <p>As part of the same department, this is a great opportunity to connect, share experiences, or offer mentorship.</p>
    
    <div style="text-align: center; margin: 30px 0;">
      <a href="${getPortalUrl()}/network" style="background-color: #4f46e5; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold;">View Network</a>
    </div>

    <p style="font-size: 12px; color: #6b7280; text-align: center; margin-top: 40px;">
      You received this email because you have Network Updates enabled in your email preferences.<br/>
      To unsubscribe, update your profile settings on Alumnex Connect.
    </p>
  </div>
`;

const getDevPulseDigestTemplate = (recipient, recentProjects, recentJobs) => `
  <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e5e7eb; border-radius: 8px;">
    <h1 style="color: #4f46e5; text-align: center;">Your Weekly Dev Pulse ⚡</h1>
    <p>Hi ${recipient.name},</p>
    <p>Here's what's been happening in your network recently. Don't miss out on these new opportunities and projects!</p>
    
    ${recentProjects && recentProjects.length > 0 ? `
      <h2 style="color: #1f2937; border-bottom: 2px solid #e5e7eb; padding-bottom: 5px;">🚀 Latest Projects</h2>
      ${recentProjects.map(p => `
        <div style="margin-bottom: 15px;">
          <h3 style="margin: 0 0 5px 0; color: #4f46e5;">${p.title}</h3>
          <p style="margin: 0 0 5px 0; font-size: 14px; color: #4b5563;">By ${p.user?.name || 'A Student'} • ${p.category || 'Tech'}</p>
          <p style="margin: 0; font-size: 14px;">${p.description ? p.description.substring(0, 100) + '...' : ''}</p>
        </div>
      `).join('')}
    ` : ''}

    ${recentJobs && recentJobs.length > 0 ? `
      <h2 style="color: #1f2937; border-bottom: 2px solid #e5e7eb; padding-bottom: 5px; margin-top: 30px;">💼 New Opportunities</h2>
      ${recentJobs.map(j => `
        <div style="margin-bottom: 15px;">
          <h3 style="margin: 0 0 5px 0; color: #059669;">${j.title} at ${j.company}</h3>
          <p style="margin: 0 0 5px 0; font-size: 14px; color: #4b5563;">Type: ${j.jobType} • Location: ${j.location}</p>
        </div>
      `).join('')}
    ` : ''}

    <div style="text-align: center; margin: 40px 0;">
      <a href="${getPortalUrl()}" style="background-color: #4f46e5; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold;">Explore More on Alumnex Connect</a>
    </div>

    <p style="font-size: 12px; color: #6b7280; text-align: center; margin-top: 40px;">
      You received this email because you have Dev Pulse enabled in your email preferences.<br/>
      To unsubscribe, update your profile settings on Alumnex Connect.
    </p>
  </div>
`;

/**
 * Generate weekly engagement & inactivity reminder email template
 * @param {Object} recipient - User document
 * @param {Object} data - Aggregated data (recentJobs, recentProjects, upcomingEvents, featuredMentors, portalUrl)
 * @param {boolean} isInactive - Whether user has been inactive for >= 7 days
 * @param {number} daysInactive - Number of days since user was last active
 */
const getWeeklyEngagementTemplate = (recipient, data = {}, isInactive = false, daysInactive = 7) => {
  const portalUrl = getPortalUrl(data.portalUrl);
  const firstName = (recipient.name || 'there').split(' ')[0];
  const role = recipient.role || 'student';
  const roleName = role.charAt(0).toUpperCase() + role.slice(1);
  const { recentJobs = [], recentProjects = [], upcomingEvents = [], featuredMentors = [], personalDigest = null } = data;

  const dateStr = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const ws = personalDigest?.weeklySummary || null;
  const unreadNotifications = personalDigest?.unreadNotifications ?? 0;
  const unreadMessages = personalDigest?.unreadMessages ?? 0;
  const pendingFollowRequests = personalDigest?.pendingFollowRequests ?? 0;
  const newJobsSinceVisit = personalDigest?.newJobsSinceVisit ?? recentJobs.length;
  const newCollegePeers = personalDigest?.newCollegePeers ?? 0;
  const missingFields = personalDigest?.missingProfileFields || [];

  const lastSeenText = personalDigest?.lastActiveAt
    ? new Date(personalDigest.lastActiveAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    : 'recent sign-in';

  // Live action items derived from real account state (not static text)
  const liveActions = [];
  if (unreadMessages > 0) {
    liveActions.push(`<strong>${unreadMessages} Unread Message${unreadMessages === 1 ? '' : 's'}:</strong> You have pending messages in <a href="${portalUrl}/chat" style="color:#4f46e5;">Chat</a>.`);
  }
  if (pendingFollowRequests > 0) {
    liveActions.push(`<strong>${pendingFollowRequests} Pending Follow Request${pendingFollowRequests === 1 ? '' : 's'}:</strong> Respond to peers waiting in your <a href="${portalUrl}/network" style="color:#4f46e5;">Network</a>.`);
  }
  if (ws?.todaysPlan?.remaining > 0) {
    liveActions.push(`<strong>${ws.todaysPlan.remaining} Goal${ws.todaysPlan.remaining === 1 ? '' : 's'} Remaining Today:</strong> Complete today's plan in <a href="${portalUrl}/activity" style="color:#4f46e5;">Activity Hub</a> to keep your ${ws.currentStreak || 0}-day streak going.`);
  }
  if (missingFields.length > 0) {
    liveActions.push(`<strong>Profile Incomplete:</strong> Add your ${missingFields.join(', ')} in <a href="${portalUrl}/profile" style="color:#4f46e5;">Profile</a> so peers and mentors can find you.`);
  }
  if (newJobsSinceVisit > 0) {
    liveActions.push(`<strong>${newJobsSinceVisit} New Job &amp; Internship Opening${newJobsSinceVisit === 1 ? '' : 's'}:</strong> Browse fresh listings on the <a href="${portalUrl}/jobs" style="color:#4f46e5;">Job Board</a>.`);
  }
  if (upcomingEvents.length > 0) {
    liveActions.push(`<strong>${upcomingEvents.length} Upcoming Event${upcomingEvents.length === 1 ? '' : 's'}:</strong> Next up is "${upcomingEvents[0].title}".`);
  }
  if (liveActions.length === 0) {
    liveActions.push(`Explore ${featuredMentors.length > 0 ? `${featuredMentors.length} active alumni mentors` : 'the community directory'} and check this week's discussions on the <a href="${portalUrl}/forum" style="color:#4f46e5;">Forum</a>.`);
  }

  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Weekly Network Digest</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f8fafc; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; -webkit-font-smoothing: antialiased;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f8fafc; padding: 30px 10px;">
    <tr>
      <td align="center">
        <!-- Main Card -->
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 620px; background-color: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 20px rgba(0,0,0,0.06); border: 1px solid #e2e8f0;">
          
          <!-- Header Banner -->
          <tr>
            <td style="background: linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%); padding: 36px 30px; text-align: center; color: #ffffff;">
              <div style="font-size: 13px; font-weight: 700; text-transform: uppercase; letter-spacing: 1.5px; opacity: 0.9; margin-bottom: 6px;">Alumnex Connect • Live Weekly Pulse</div>
              <h1 style="margin: 0; font-size: 26px; font-weight: 800; letter-spacing: -0.5px; color: #ffffff;">🎓 Your Personal Network &amp; Activity Catch-Up</h1>
              <p style="margin: 8px 0 0 0; font-size: 14px; opacity: 0.85;">${dateStr}</p>
            </td>
          </tr>

          <!-- Content Body -->
          <tr>
            <td style="padding: 30px 30px 20px 30px;">
              <p style="font-size: 17px; font-weight: 600; color: #1e293b; margin: 0 0 16px 0;">
                Hi ${firstName},
              </p>

              ${isInactive ? `
              <!-- Live Inactivity Notice Banner -->
              <div style="background-color: #eff6ff; border-left: 4px solid #3b82f6; border-radius: 8px; padding: 16px 18px; margin-bottom: 24px;">
                <p style="margin: 0; font-size: 15px; font-weight: 700; color: #1e40af;">
                  👋 You have been away for ${daysInactive} day${daysInactive === 1 ? '' : 's'} (last active ${lastSeenText})
                </p>
                <p style="margin: 6px 0 0 0; font-size: 14px; color: #1d4ed8; line-height: 1.5;">
                  While you were away: <strong>${newJobsSinceVisit}</strong> new job/internship openings, <strong>${unreadMessages}</strong> unread message${unreadMessages === 1 ? '' : 's'}, <strong>${unreadNotifications}</strong> unread notification${unreadNotifications === 1 ? '' : 's'}${newCollegePeers > 0 ? `, and <strong>${newCollegePeers}</strong> new peers from ${recipient.college}` : ''}.
                </p>
              </div>
              ` : `
              <!-- Live Active User Pulse -->
              <div style="background-color: #f0fdf4; border-left: 4px solid #22c55e; border-radius: 8px; padding: 14px 18px; margin-bottom: 24px;">
                <p style="margin: 0; font-size: 14px; color: #166534; line-height: 1.5;">
                  ⚡ Here is your live <strong>${roleName}</strong> digest: <strong>${unreadNotifications}</strong> unread alert${unreadNotifications === 1 ? '' : 's'}, <strong>${unreadMessages}</strong> unread message${unreadMessages === 1 ? '' : 's'}, and <strong>${newJobsSinceVisit}</strong> new opportunities since your last visit.
                </p>
              </div>
              `}

              ${ws ? `
              <!-- Live Weekly Activity Intelligence Scorecard -->
              <div style="margin-bottom: 24px;">
                <h3 style="margin: 0 0 10px 0; font-size: 15px; color: #0f172a; font-weight: 700;">
                  🔥 Live Activity Intelligence Summary (${ws.period?.start || ''} → ${ws.period?.end || ''})
                </h3>
                <table width="100%" cellspacing="6" cellpadding="0" style="border-collapse: separate;">
                  <tr>
                    <td style="background:#eef2ff; padding:12px; border-radius:10px; text-align:center; width:25%;">
                      <div style="font-size:20px; font-weight:800; color:#4338ca;">${ws.activeDaysCount || 0}/7</div>
                      <div style="font-size:11px; color:#475569; margin-top:2px;">Active Days</div>
                    </td>
                    <td style="background:#ecfdf5; padding:12px; border-radius:10px; text-align:center; width:25%;">
                      <div style="font-size:20px; font-weight:800; color:#047857;">${ws.goalsCompleted || 0}</div>
                      <div style="font-size:11px; color:#475569; margin-top:2px;">Activities</div>
                    </td>
                    <td style="background:#fffbeb; padding:12px; border-radius:10px; text-align:center; width:25%;">
                      <div style="font-size:20px; font-weight:800; color:#b45309;">${ws.currentStreak || 0}d</div>
                      <div style="font-size:11px; color:#475569; margin-top:2px;">Current Streak</div>
                    </td>
                    <td style="background:#faf5ff; padding:12px; border-radius:10px; text-align:center; width:25%;">
                      <div style="font-size:20px; font-weight:800; color:#7e22ce;">${ws.consistencyScore ?? 0}/100</div>
                      <div style="font-size:11px; color:#475569; margin-top:2px;">Consistency</div>
                    </td>
                  </tr>
                </table>
              </div>
              ` : ''}

              <!-- Live Personalized Actions -->
              <div style="background: #f8fafc; border-radius: 12px; padding: 20px; border: 1px solid #e2e8f0; margin-bottom: 26px;">
                <h3 style="margin: 0 0 12px 0; font-size: 16px; color: #0f172a; font-weight: 700;">
                  📌 Live Action Items for Your Account
                </h3>
                <ul style="margin: 0; padding-left: 20px; color: #334155; font-size: 14px; line-height: 1.75;">
                  ${liveActions.map(item => `<li>${item}</li>`).join('')}
                </ul>
              </div>

              ${recentJobs && recentJobs.length > 0 ? `
              <!-- Featured Jobs & Internships -->
              <div style="margin-bottom: 26px;">
                <h3 style="margin: 0 0 12px 0; font-size: 16px; color: #0f172a; font-weight: 700;">
                  💼 New Jobs & Internship Openings
                </h3>
                <div style="display: flex; flex-direction: column; gap: 10px;">
                  ${recentJobs.map(job => `
                    <div style="background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 16px; margin-bottom: 8px;">
                      <div style="display: flex; justify-content: space-between; align-items: baseline;">
                        <a href="${portalUrl}/jobs" style="font-size: 15px; font-weight: 600; color: #4f46e5; text-decoration: none;">${job.title}</a>
                        <span style="background-color: #e0e7ff; color: #3730a3; font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 9999px; text-transform: uppercase;">${job.jobType || 'Job'}</span>
                      </div>
                      <p style="margin: 4px 0 0 0; font-size: 13px; color: #64748b;">${job.company} • ${job.location || 'Remote/Onsite'}</p>
                    </div>
                  `).join('')}
                </div>
                <div style="text-align: right; margin-top: 6px;">
                  <a href="${portalUrl}/jobs" style="font-size: 13px; color: #4f46e5; font-weight: 600; text-decoration: none;">Browse all openings &rarr;</a>
                </div>
              </div>
              ` : ''}

              ${recentProjects && recentProjects.length > 0 ? `
              <!-- Recent Projects Showcase -->
              <div style="margin-bottom: 26px;">
                <h3 style="margin: 0 0 12px 0; font-size: 16px; color: #0f172a; font-weight: 700;">
                  🚀 Project Showcase & Innovations
                </h3>
                ${recentProjects.map(proj => `
                  <div style="background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 16px; margin-bottom: 8px;">
                    <a href="${portalUrl}/projects" style="font-size: 15px; font-weight: 600; color: #0f172a; text-decoration: none;">${proj.title}</a>
                    <p style="margin: 4px 0 0 0; font-size: 13px; color: #64748b;">By ${proj.user?.name || 'A Student'} • ${proj.category || 'Tech Hub'}</p>
                  </div>
                `).join('')}
              </div>
              ` : ''}

              ${upcomingEvents && upcomingEvents.length > 0 ? `
              <!-- Upcoming Events -->
              <div style="margin-bottom: 26px;">
                <h3 style="margin: 0 0 12px 0; font-size: 16px; color: #0f172a; font-weight: 700;">
                  📅 Upcoming Webinars & Campus Events
                </h3>
                ${upcomingEvents.map(evt => `
                  <div style="background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 16px; margin-bottom: 8px;">
                    <div style="font-size: 15px; font-weight: 600; color: #0f172a;">${evt.title}</div>
                    <p style="margin: 4px 0 0 0; font-size: 13px; color: #64748b;">Date: ${new Date(evt.startDate).toLocaleDateString()} • ${evt.eventType || 'Event'}</p>
                  </div>
                `).join('')}
              </div>
              ` : ''}

              <!-- Main Call To Action Button -->
              <div style="text-align: center; margin: 34px 0 20px 0;">
                <a href="${portalUrl}/dashboard" style="display: inline-block; background: linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%); color: #ffffff; font-size: 16px; font-weight: 700; text-decoration: none; padding: 14px 34px; border-radius: 10px; box-shadow: 0 4px 14px rgba(79, 70, 229, 0.35);">
                  🚀 Jump Back into Alumnex Connect
                </a>
                <p style="font-size: 12px; color: #94a3b8; margin: 10px 0 0 0;">Takes less than a minute to check in and see new updates!</p>
              </div>

            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color: #f1f5f9; padding: 24px 30px; text-align: center; border-top: 1px solid #e2e8f0;">
              <p style="margin: 0 0 8px 0; font-size: 13px; font-weight: 600; color: #475569;">
                Alumnex Connect — Bridging Students and Alumni
              </p>
              <p style="margin: 0 0 12px 0; font-size: 12px; color: #64748b; line-height: 1.5;">
                You are receiving this weekly digest to keep your account active and stay connected with campus opportunities.<br/>
                To manage notification preferences, visit <a href="${portalUrl}/settings" style="color: #4f46e5; text-decoration: underline;">Account Settings</a>.
              </p>
              <p style="margin: 0; font-size: 11px; color: #94a3b8;">
                &copy; ${new Date().getFullYear()} Alumnex Connect. All rights reserved.
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>
  `;
};

module.exports = {
  getNewPeerEmailTemplate,
  getDevPulseDigestTemplate,
  getWeeklyEngagementTemplate
};

