import { useEffect, useRef } from 'react';
import { useQueryClient } from 'react-query';
import toast from 'react-hot-toast';
import { useOptionalSocket } from '../../../../contexts/SocketContext';

/**
 * Reuses Alumnex Connect's single SocketContext connection to subscribe to an
 * RBAC-authorized workspace project room. Deduplicates event IDs and coalesces
 * React Query invalidations so bursts never flood the 3 Render backend instances.
 */
export const useWorkspaceRealtime = (activeProject) => {
  const { socket, isConnected } = useOptionalSocket();
  const queryClient = useQueryClient();
  const seenEventIdsRef = useRef(new Set());
  const pendingKeysRef = useRef(new Set());
  const flushTimerRef = useRef(null);

  const projectId = activeProject?._id || activeProject?.key || '';
  const projectKey = activeProject?.key || '';

  useEffect(() => {
    if (!socket || !isConnected || !projectId) return undefined;

    const scheduleInvalidate = (keys) => {
      keys.forEach(k => pendingKeysRef.current.add(JSON.stringify(k)));
      if (flushTimerRef.current) return;
      flushTimerRef.current = setTimeout(() => {
        const batch = Array.from(pendingKeysRef.current);
        pendingKeysRef.current.clear();
        flushTimerRef.current = null;
        batch.forEach(raw => {
          try {
            queryClient.invalidateQueries(JSON.parse(raw));
          } catch {
            // ignore
          }
        });
      }, 150);
    };

    const isDuplicate = (payload) => {
      const eid = payload?.eventId;
      if (!eid) return false;
      if (seenEventIdsRef.current.has(eid)) return true;
      seenEventIdsRef.current.add(eid);
      if (seenEventIdsRef.current.size > 200) {
        const first = seenEventIdsRef.current.values().next().value;
        seenEventIdsRef.current.delete(first);
      }
      return false;
    };

    socket.emit('workspace:joinProject', { projectId });

    const onIssueMutated = (payload) => {
      if (isDuplicate(payload)) return;
      scheduleInvalidate([
        ['workspace-issues'],
        ['workspace-board', projectKey],
        ['workspace-backlog', projectKey],
        ['workspace-overview', projectKey],
        ['workspace-timeline', projectKey],
        ['workspace-calendar', projectKey],
        ['workspace-filter-search']
      ]);
      if (payload?.issueKey) {
        scheduleInvalidate([['workspace-issue', payload.issueKey]]);
      }
    };

    const onCommentAdded = (payload) => {
      if (isDuplicate(payload)) return;
      if (payload?.issueKey) {
        scheduleInvalidate([['workspace-comments', payload.issueKey]]);
      }
    };

    const onMentioned = (payload) => {
      if (isDuplicate(payload)) return;
      if (payload?.issueKey) {
        toast(`${payload.by || 'Someone'} mentioned you on ${payload.issueKey}`, { icon: '💬' });
      }
    };

    const onSprintMutated = (payload) => {
      if (isDuplicate(payload)) return;
      scheduleInvalidate([
        ['workspace-sprints', projectKey],
        ['workspace-backlog', projectKey],
        ['workspace-board', projectKey],
        ['workspace-overview', projectKey],
        ['workspace-calendar', projectKey]
      ]);
    };

    const onBoardUpdated = (payload) => {
      if (isDuplicate(payload)) return;
      scheduleInvalidate([
        ['workspace-board', projectKey],
        ['workspace-backlog', projectKey]
      ]);
    };

    const onMemberAdded = (payload) => {
      if (isDuplicate(payload)) return;
      scheduleInvalidate([
        ['workspace-members', projectKey],
        ['workspace-overview', projectKey]
      ]);
    };

    const onActivityUpdated = (payload) => {
      if (isDuplicate(payload)) return;
      scheduleInvalidate([
        ['workspace-overview', projectKey],
        ['workspace-activity']
      ]);
    };

    const bindings = [
      ['issue:created', onIssueMutated],
      ['issue:updated', onIssueMutated],
      ['issue:deleted', onIssueMutated],
      ['issue:assigned', onIssueMutated],
      ['issue:statusChanged', onIssueMutated],
      ['issue:commentAdded', onCommentAdded],
      ['issue:mentioned', onMentioned],
      ['sprint:created', onSprintMutated],
      ['sprint:started', onSprintMutated],
      ['sprint:completed', onSprintMutated],
      ['board:updated', onBoardUpdated],
      ['project:memberAdded', onMemberAdded],
      ['project:activityUpdated', onActivityUpdated]
    ];

    bindings.forEach(([evt, fn]) => socket.on(evt, fn));

    return () => {
      bindings.forEach(([evt, fn]) => socket.off(evt, fn));
      socket.emit('workspace:leaveProject', { projectId });
      if (flushTimerRef.current) {
        clearTimeout(flushTimerRef.current);
        flushTimerRef.current = null;
      }
    };
  }, [socket, isConnected, projectId, projectKey, queryClient]);

  return { isRealtimeConnected: Boolean(socket && isConnected) };
};
