/**
 * Alumnex Connect — Security & MFA Email Notification Templates
 *
 * SECURITY RULE:
 * Never include TOTP secrets, authenticator setup keys, QR data, OTP codes
 * (except in the dedicated email-verification/reset dispatch), or recovery
 * codes in security alert notifications.
 */

const getPortalUrl = () => {
  const envUrl = process.env.PORTAL_URL || process.env.FRONTEND_URL;
  if (envUrl) {
    const urls = envUrl.split(',').map(u => u.trim().replace(/\/+$/, ''));
    const prod = urls.find(u => u.startsWith('https://'));
    if (prod) return prod;
    if (urls[0]) return urls[0];
  }
  return 'https://alumnex-connect.onrender.com';
};

const escapeHtml = (str = '') => String(str)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

function baseSecurityEmail({ title, accentColor = '#4f46e5', badge = 'Security Alert', recipientName = 'there', summary, details = [], ctaLabel = 'Review Security Settings', ctaPath = '/settings', footerNote }) {
  const portalUrl = getPortalUrl();
  const safeName = escapeHtml(recipientName);
  const safeTitle = escapeHtml(title);
  const safeBadge = escapeHtml(badge);
  const safeSummary = escapeHtml(summary);
  const rows = details
    .filter(d => d && d.label && d.value)
    .map(d => `
      <tr>
        <td style="padding: 6px 0; color: #6b7280; font-size: 13px; width: 38%;">${escapeHtml(d.label)}</td>
        <td style="padding: 6px 0; color: #111827; font-size: 13px; font-weight: 600;">${escapeHtml(d.value)}</td>
      </tr>
    `).join('');

  return `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e5e7eb; border-radius: 12px; overflow: hidden;">
      <div style="background: ${accentColor}; padding: 20px 24px; color: #ffffff;">
        <div style="font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; opacity: 0.9; font-weight: 700;">Alumnex Connect • ${safeBadge}</div>
        <h1 style="margin: 8px 0 0; font-size: 20px; line-height: 1.3;">${safeTitle}</h1>
      </div>
      <div style="padding: 24px;">
        <p style="margin: 0 0 12px; color: #111827; font-size: 15px;">Hi ${safeName},</p>
        <p style="margin: 0 0 18px; color: #374151; font-size: 14px; line-height: 1.6;">${safeSummary}</p>
        ${rows ? `
          <div style="background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px; padding: 14px 16px; margin-bottom: 20px;">
            <table style="width: 100%; border-collapse: collapse;">${rows}</table>
          </div>
        ` : ''}
        <div style="text-align: center; margin: 24px 0;">
          <a href="${portalUrl}${ctaPath}" style="display: inline-block; background: ${accentColor}; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 8px; font-weight: 600; font-size: 14px;">${escapeHtml(ctaLabel)}</a>
        </div>
        <p style="margin: 0; color: #6b7280; font-size: 12px; line-height: 1.5;">
          ${escapeHtml(footerNote || 'If you did not perform this action, change your password immediately, revoke all trusted devices and active sessions, and contact Alumnex Connect support.')}
        </p>
      </div>
      <div style="background: #f9fafb; border-top: 1px solid #e5e7eb; padding: 14px 24px; text-align: center; font-size: 11px; color: #9ca3af;">
        This is an automated security notification from Alumnex Connect. For your protection, this email never contains OTP codes, authenticator keys, or recovery codes.
      </div>
    </div>
  `;
}

function formatTime(date = new Date()) {
  try {
    return `${new Date(date).toUTCString()}`;
  } catch {
    return new Date().toISOString();
  }
}

const getMfaEnabledEmail = (user, meta = {}) => ({
  subject: 'Alumnex Connect — Two-Factor Authentication Enabled',
  message: baseSecurityEmail({
    title: 'Authenticator app enabled',
    accentColor: '#059669',
    badge: 'Security Updated',
    recipientName: user.name,
    summary: 'Two-factor authentication (TOTP authenticator app) is now active on your Alumnex Connect account. Every future sign-in will require a 6-digit verification code or a single-use recovery code.',
    details: [
      { label: 'Time', value: formatTime(meta.timestamp) },
      { label: 'Device', value: meta.deviceLabel || 'Web Browser' },
      { label: 'Network', value: meta.ipPrefix || 'Recorded securely' }
    ]
  })
});

const getMfaDisabledEmail = (user, meta = {}) => ({
  subject: 'Alumnex Connect — Two-Factor Authentication Disabled',
  message: baseSecurityEmail({
    title: 'Two-factor authentication disabled',
    accentColor: '#dc2626',
    badge: 'Critical Security Alert',
    recipientName: user.name,
    summary: 'Two-factor authentication (MFA) has been turned off on your Alumnex Connect account. Your account is now protected by your primary sign-in method only.',
    details: [
      { label: 'Time', value: formatTime(meta.timestamp) },
      { label: 'Device', value: meta.deviceLabel || 'Web Browser' },
      { label: 'Network', value: meta.ipPrefix || 'Recorded securely' }
    ]
  })
});

const getAuthenticatorReplacedEmail = (user, meta = {}) => ({
  subject: 'Alumnex Connect — Authenticator App Replaced',
  message: baseSecurityEmail({
    title: 'Authenticator app replaced',
    accentColor: '#4f46e5',
    badge: 'Security Updated',
    recipientName: user.name,
    summary: 'Your linked authenticator app secret has been rotated to a new device. Your previous authenticator app will no longer generate valid verification codes.',
    details: [
      { label: 'Time', value: formatTime(meta.timestamp) },
      { label: 'Device', value: meta.deviceLabel || 'Web Browser' },
      { label: 'Network', value: meta.ipPrefix || 'Recorded securely' }
    ]
  })
});

const getRecoveryCodeUsedEmail = (user, meta = {}) => ({
  subject: 'Alumnex Connect — Recovery Code Used',
  message: baseSecurityEmail({
    title: 'A recovery code was used to sign in',
    accentColor: '#d97706',
    badge: 'Recovery Alert',
    recipientName: user.name,
    summary: `One of your single-use MFA recovery codes was consumed to access your account. You have ${Number.isFinite(meta.remainingCount) ? meta.remainingCount : 'fewer'} unused recovery code(s) remaining.`,
    details: [
      { label: 'Time', value: formatTime(meta.timestamp) },
      { label: 'Device', value: meta.deviceLabel || 'Web Browser' },
      { label: 'Network', value: meta.ipPrefix || 'Recorded securely' },
      { label: 'Remaining codes', value: Number.isFinite(meta.remainingCount) ? String(meta.remainingCount) : 'Check Security Settings' }
    ],
    footerNote: 'If you lost access to your authenticator app, please enroll a new authenticator app and regenerate your recovery codes in Settings → Security.'
  })
});

const getRecoveryCodesRegeneratedEmail = (user, meta = {}) => ({
  subject: 'Alumnex Connect — Recovery Codes Regenerated',
  message: baseSecurityEmail({
    title: 'New recovery codes generated',
    accentColor: '#4f46e5',
    badge: 'Security Updated',
    recipientName: user.name,
    summary: 'Your previous set of MFA recovery codes has been invalidated and replaced with a new set of single-use codes. Store the new codes safely offline.',
    details: [
      { label: 'Time', value: formatTime(meta.timestamp) },
      { label: 'Device', value: meta.deviceLabel || 'Web Browser' },
      { label: 'Network', value: meta.ipPrefix || 'Recorded securely' }
    ]
  })
});

const getPasswordChangedEmail = (user, meta = {}) => ({
  subject: 'Alumnex Connect — Your Password Was Changed',
  message: baseSecurityEmail({
    title: 'Account password updated',
    accentColor: '#4f46e5',
    badge: 'Security Alert',
    recipientName: user.name,
    summary: meta.mfaStillEnabled
      ? 'Your Alumnex Connect password was changed and existing active sessions were revoked. For your protection, two-factor authentication (MFA) remains ENABLED and will still be required on your next login.'
      : 'Your Alumnex Connect password was changed and existing active sessions were revoked. Please sign in with your new password.',
    details: [
      { label: 'Time', value: formatTime(meta.timestamp) },
      { label: 'Method', value: meta.source === 'reset' ? 'Password reset' : 'Account settings' },
      { label: 'MFA status', value: meta.mfaStillEnabled ? 'Enabled (unchanged)' : 'Disabled' },
      { label: 'Network', value: meta.ipPrefix || 'Recorded securely' }
    ]
  })
});

const getNewTrustedDeviceEmail = (user, meta = {}) => ({
  subject: 'Alumnex Connect — New Trusted Device Registered',
  message: baseSecurityEmail({
    title: 'New trusted device added (30 days)',
    accentColor: '#0284c7',
    badge: 'New Device',
    recipientName: user.name,
    summary: 'A device was marked as trusted for 30 days on your Alumnex Connect account. Trusted devices never bypass MFA for sensitive account changes.',
    details: [
      { label: 'Time', value: formatTime(meta.timestamp) },
      { label: 'Device', value: meta.deviceLabel || 'Web Browser' },
      { label: 'Network', value: meta.ipPrefix || 'Recorded securely' },
      { label: 'Expires', value: meta.expiresAt ? formatTime(meta.expiresAt) : 'In 30 days' }
    ]
  })
});

const getUnusualLoginEmail = (user, meta = {}) => ({
  subject: 'Alumnex Connect — Unusual Sign-In Activity Detected',
  message: baseSecurityEmail({
    title: 'Unusual login activity detected',
    accentColor: '#dc2626',
    badge: 'Security Warning',
    recipientName: user.name,
    summary: meta.reason || 'We detected repeated failed MFA verification attempts or a sign-in attempt from an unexpected location/context.',
    details: [
      { label: 'Time', value: formatTime(meta.timestamp) },
      { label: 'Device', value: meta.deviceLabel || 'Web Browser' },
      { label: 'Network', value: meta.ipPrefix || 'Recorded securely' }
    ]
  })
});

const getMfaRecoveryCompletedEmail = (user, meta = {}) => ({
  subject: 'Alumnex Connect — MFA Account Recovery Completed',
  message: baseSecurityEmail({
    title: 'MFA recovery completed',
    accentColor: '#d97706',
    badge: 'Account Recovery',
    recipientName: user.name,
    summary: 'Your approved account recovery request has been completed. Previous MFA credentials, trusted devices, and active sessions have been revoked. Please sign in and re-enroll your authenticator app immediately.',
    details: [
      { label: 'Time', value: formatTime(meta.timestamp) },
      { label: 'Network', value: meta.ipPrefix || 'Recorded securely' }
    ]
  })
});

const getMfaRecoveryApprovedEmail = (user, meta = {}) => {
  const safeToken = encodeURIComponent(meta.completionToken || '');
  return {
    subject: 'Alumnex Connect — Your Account Recovery Request Was Approved',
    message: baseSecurityEmail({
      title: 'Account recovery approved',
      accentColor: '#059669',
      badge: 'Account Recovery',
      recipientName: user.name,
      summary: 'An Alumnex Connect security reviewer has approved your lost-authenticator recovery request. Use the button below within 24 hours to finalize recovery, revoke all old sessions, and re-enroll a new authenticator app.',
      details: [
        { label: 'Approved at', value: formatTime(meta.timestamp) },
        { label: 'Link expires', value: meta.expiresAt ? formatTime(meta.expiresAt) : 'In 24 hours' }
      ],
      ctaLabel: 'Complete Account Recovery',
      ctaPath: `/account-recovery?step=complete&token=${safeToken}`,
      footerNote: 'Never share this recovery link with anyone. Once used, it becomes invalid immediately.'
    })
  };
};

const getMfaRecoveryDeniedEmail = (user, meta = {}) => ({
  subject: 'Alumnex Connect — Account Recovery Request Update',
  message: baseSecurityEmail({
    title: 'Account recovery request denied',
    accentColor: '#dc2626',
    badge: 'Account Recovery',
    recipientName: user.name,
    summary: 'Your recent lost-authenticator recovery request could not be approved. Your existing MFA protection remains active.',
    details: [
      { label: 'Reviewed at', value: formatTime(meta.timestamp) },
      { label: 'Note', value: meta.reviewNote || 'Insufficient identity verification.' }
    ]
  })
});

module.exports = {
  getMfaEnabledEmail,
  getMfaDisabledEmail,
  getAuthenticatorReplacedEmail,
  getRecoveryCodeUsedEmail,
  getRecoveryCodesRegeneratedEmail,
  getPasswordChangedEmail,
  getNewTrustedDeviceEmail,
  getUnusualLoginEmail,
  getMfaRecoveryCompletedEmail,
  getMfaRecoveryApprovedEmail,
  getMfaRecoveryDeniedEmail
};
