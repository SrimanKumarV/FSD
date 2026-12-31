import React from 'react';
import { Globe, ExternalLink, Plus, Trash2, Rss, Link2, PenLine } from 'lucide-react';
import { getSafeExternalUrl } from '../../utils/safeUrl';

export function getConnectorPillInfo(integration) {
  const type = integration?.connectorType;
  if (type === 'rss') {
    return {
      label: 'RSS Sync',
      className: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20',
      Icon: Rss
    };
  }
  if (type === 'og_profile') {
    return {
      label: 'Profile Linked',
      className: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 border-indigo-500/20',
      Icon: Link2
    };
  }
  return {
    label: 'Self-Reported',
    className: 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20',
    Icon: PenLine
  };
}

const CustomPlatformCard = ({ integration, onLogActivity, onDelete, isDeleting = false }) => {
  const pill = getConnectorPillInfo(integration);
  const PillIcon = pill.Icon;
  const safeProfileUrl = getSafeExternalUrl(integration?.profileUrl);
  const handleOrTitle = integration?.metadata?.handle
    ? `@${integration.metadata.handle}`
    : (integration?.metadata?.title || integration?.domain);

  return (
    <div className="glass-card rounded-2xl p-5 border border-gray-200/70 dark:border-gray-800 bg-white dark:bg-gray-900/50 transition-all min-w-0 flex flex-col justify-between gap-4">
      <div className="flex items-start justify-between gap-3 min-w-0">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div className="w-10 h-10 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center shrink-0 overflow-hidden">
            {integration?.metadata?.favicon && getSafeExternalUrl(integration.metadata.favicon) ? (
              <img
                src={getSafeExternalUrl(integration.metadata.favicon)}
                alt=""
                className="w-5 h-5 object-contain"
                onError={(e) => { e.currentTarget.style.display = 'none'; }}
              />
            ) : (
              <Globe className="w-5 h-5 text-indigo-500" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h5 className="text-sm font-bold text-gray-900 dark:text-white truncate">
                {integration.platformName}
              </h5>
              <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border ${pill.className}`}>
                <PillIcon className="w-3 h-3" />
                <span>{pill.label}</span>
              </span>
            </div>
            <p className="text-xs text-gray-500 dark:text-gray-400 truncate mt-0.5">
              {handleOrTitle}
            </p>
          </div>
        </div>

        {onDelete && (
          <button
            type="button"
            onClick={() => onDelete(integration)}
            disabled={isDeleting}
            title={`Remove ${integration.platformName}`}
            aria-label={`Remove ${integration.platformName}`}
            className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors shrink-0 disabled:opacity-50"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="pt-3 border-t border-gray-100 dark:border-gray-800 flex items-center justify-between gap-2 text-xs">
        {onLogActivity ? (
          <button
            type="button"
            onClick={() => onLogActivity(integration)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 font-bold hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Log Activity</span>
          </button>
        ) : (
          <span className="text-gray-400">{integration.domain}</span>
        )}

        {safeProfileUrl && (
          <a
            href={safeProfileUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 font-bold hover:underline shrink-0"
          >
            <span>Profile</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        )}
      </div>
    </div>
  );
};

export default CustomPlatformCard;
