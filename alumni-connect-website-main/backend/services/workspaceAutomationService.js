/**
 * Declarative, loop-bounded, idempotent project automation engine.
 * Zero eval() or arbitrary code execution — only allowlisted triggers, conditions, and actions.
 */

const WorkspaceAutomationRule = require('../models/WorkspaceAutomationRule');
const WorkspaceAutomationLog = require('../models/WorkspaceAutomationLog');
const WorkspaceProject = require('../models/WorkspaceProject');
const WorkspaceIssue = require('../models/WorkspaceIssue');
const { recordActivity } = require('./workspaceProjectService');
const { safeDispatchWorkspaceNotification, emitWorkspaceEvent } = require('../utils/workspaceRealtime');

const MAX_EXECUTION_DEPTH = 1;
const MAX_RULES_PER_TRIGGER = 20;

const STARTER_RULES = [
  {
    name: 'Notify lead on HIGH priority issue',
    description: 'Notifies the project lead whenever an issue is created with HIGH or HIGHEST priority.',
    trigger: 'issue_created',
    conditions: { priorityIn: ['high', 'highest'], statusCategory: null, issueTypeIn: [] },
    action: 'notify_lead',
    actionParams: { message: 'A high-priority issue was created and needs triage.' }
  },
  {
    name: 'Record resolution when moved to DONE',
    description: 'Ensures resolution and resolved timestamp are recorded when an issue enters a Done status.',
    trigger: 'issue_status_changed',
    conditions: { priorityIn: [], statusCategory: 'done', issueTypeIn: [] },
    action: 'set_resolution',
    actionParams: { resolution: 'Done' }
  },
  {
    name: 'Alert assignee on overdue issue',
    description: 'Notifies the assignee once per day when an unresolved issue passes its due date.',
    trigger: 'due_date_overdue',
    conditions: { priorityIn: [], statusCategory: null, issueTypeIn: [] },
    action: 'notify_assignee',
    actionParams: { message: 'This issue is past its due date and remains unresolved.' }
  },
  {
    name: 'Flag epic ready for review',
    description: 'Labels an epic ready-for-review when all child issues complete without auto-closing it.',
    trigger: 'epic_children_completed',
    conditions: { priorityIn: [], statusCategory: null, issueTypeIn: [] },
    action: 'flag_epic_ready_for_review',
    actionParams: { label: 'ready-for-review' }
  },
  {
    name: 'Generate sprint completion summary',
    description: 'Logs an auditable sprint summary snapshot whenever a sprint completes.',
    trigger: 'sprint_completed',
    conditions: { priorityIn: [], statusCategory: null, issueTypeIn: [] },
    action: 'generate_sprint_summary',
    actionParams: { message: 'Sprint summary generated automatically.' }
  }
];

function matchesConditions(rule, issue) {
  const c = rule.conditions || {};
  if (!issue) return true;
  if (Array.isArray(c.priorityIn) && c.priorityIn.length > 0) {
    if (!c.priorityIn.includes(issue.priority)) return false;
  }
  if (c.statusCategory && issue.statusCategory !== c.statusCategory) {
    return false;
  }
  if (Array.isArray(c.issueTypeIn) && c.issueTypeIn.length > 0) {
    if (!c.issueTypeIn.includes(issue.issueType)) return false;
  }
  return true;
}

async function evaluateAutomationTrigger({
  projectId,
  trigger,
  issue = null,
  sprint = null,
  actorUser = null,
  depth = 0,
  dedupeBucket = null
}) {
  // Strict loop guard: never recurse deeper than MAX_EXECUTION_DEPTH
  if (depth > MAX_EXECUTION_DEPTH || !projectId || !trigger) {
    return { executed: 0, skipped: 0, failed: 0 };
  }

  const rules = await WorkspaceAutomationRule.find({
    project: projectId,
    trigger,
    enabled: true
  }).limit(MAX_RULES_PER_TRIGGER).lean();

  if (rules.length === 0) return { executed: 0, skipped: 0, failed: 0 };

  const project = await WorkspaceProject.findById(projectId).select('_id key name lead owner').lean();
  if (!project) return { executed: 0, skipped: 0, failed: 0 };

  const actorId = actorUser ? (actorUser._id || actorUser.id) : (project.lead || project.owner);
  const entityId = issue?._id || sprint?._id || project._id;
  const entityKey = issue?.key || sprint?.name || project.key;
  const bucket = dedupeBucket || new Date().toISOString().slice(0, 13); // hourly default bucket

  let executed = 0;
  let skipped = 0;
  let failed = 0;

  for (const rule of rules) {
    if (!matchesConditions(rule, issue)) {
      skipped++;
      continue;
    }

    const idempotencyKey = `${rule._id}:${trigger}:${entityId}:${bucket}`;
    const alreadyRan = await WorkspaceAutomationLog.exists({ idempotencyKey });
    if (alreadyRan) {
      skipped++;
      continue;
    }

    try {
      let message = '';
      if (rule.action === 'notify_lead') {
        const targetLead = project.lead || project.owner;
        await safeDispatchWorkspaceNotification({
          recipientIds: [targetLead],
          senderUser: actorUser,
          dedupeKey: `auto:${idempotencyKey}`,
          title: `Automation: ${rule.name}`,
          content: `${entityKey}: ${rule.actionParams?.message || 'Rule triggered.'}`,
          metadata: { projectId: String(project._id), projectKey: project.key, issueKey: issue?.key }
        });
        message = `Notified project lead regarding ${entityKey}.`;
      } else if (rule.action === 'notify_assignee') {
        if (issue?.assignee) {
          await safeDispatchWorkspaceNotification({
            recipientIds: [issue.assignee],
            senderUser: actorUser,
            dedupeKey: `auto:${idempotencyKey}`,
            title: `Reminder: ${entityKey}`,
            content: rule.actionParams?.message || `${entityKey} requires attention.`,
            metadata: { projectId: String(project._id), projectKey: project.key, issueKey: issue.key }
          });
          message = `Notified assignee of ${entityKey}.`;
        } else {
          message = `Skipped notify_assignee: ${entityKey} is unassigned.`;
        }
      } else if (rule.action === 'set_resolution' && issue?._id) {
        const resVal = rule.actionParams?.resolution || 'Done';
        await WorkspaceIssue.updateOne(
          { _id: issue._id },
          { $set: { resolution: issue.resolution || resVal, resolvedAt: issue.resolvedAt || new Date() } }
        );
        message = `Recorded resolution "${issue.resolution || resVal}" on ${entityKey}.`;
      } else if (rule.action === 'flag_epic_ready_for_review' && issue?._id) {
        const label = rule.actionParams?.label || 'ready-for-review';
        await WorkspaceIssue.updateOne(
          { _id: issue._id },
          { $addToSet: { labels: label } }
        );
        await recordActivity({
          projectId: project._id,
          issueId: issue._id,
          actorId,
          action: 'automation.epic_ready',
          entityType: 'automation',
          entityId: rule._id,
          summary: `flagged epic ${entityKey} as "${label}" (all children completed; awaiting review)`
        });
        emitWorkspaceEvent(project._id, 'issue:updated', { issueId: String(issue._id), issueKey: entityKey, fields: ['labels'] });
        message = `Added "${label}" label to ${entityKey} without auto-closing.`;
      } else if (rule.action === 'generate_sprint_summary' && sprint) {
        const cs = sprint.completedSummary || {};
        message = `Sprint "${sprint.name}" summary: ${cs.completedIssues ?? 0}/${cs.totalIssues ?? 0} done, ${cs.completedPoints ?? 0}/${cs.committedPoints ?? 0} pts completed, unfinished moved to ${cs.movedTo || 'backlog'}.`;
        await recordActivity({
          projectId: project._id,
          actorId,
          action: 'automation.sprint_summary',
          entityType: 'automation',
          entityId: rule._id,
          summary: message
        });
      } else if (rule.action === 'add_label' && issue?._id && rule.actionParams?.label) {
        await WorkspaceIssue.updateOne(
          { _id: issue._id },
          { $addToSet: { labels: rule.actionParams.label } }
        );
        message = `Added label "${rule.actionParams.label}" to ${entityKey}.`;
      }

      await WorkspaceAutomationLog.create({
        project: project._id,
        rule: rule._id,
        ruleName: rule.name,
        trigger,
        idempotencyKey,
        entityKey,
        status: 'success',
        message
      });
      await WorkspaceAutomationRule.updateOne(
        { _id: rule._id },
        { $inc: { runCount: 1 }, $set: { lastRunAt: new Date() } }
      );
      executed++;
    } catch (err) {
      failed++;
      await WorkspaceAutomationLog.create({
        project: project._id,
        rule: rule._id,
        ruleName: rule.name,
        trigger,
        idempotencyKey: `${idempotencyKey}:err`,
        entityKey,
        status: 'failed',
        error: String(err.message || 'Automation failure').slice(0, 500)
      }).catch(() => {});
    }
  }

  return { executed, skipped, failed };
}

async function seedStarterRules(projectId, actorId) {
  const existing = await WorkspaceAutomationRule.find({ project: projectId }).select('name').lean();
  const names = new Set(existing.map(r => r.name));
  const toInsert = STARTER_RULES
    .filter(r => !names.has(r.name))
    .map(r => ({ ...r, project: projectId, createdBy: actorId, enabled: true }));
  if (toInsert.length > 0) {
    await WorkspaceAutomationRule.insertMany(toInsert);
  }
  return { created: toInsert.length, total: existing.length + toInsert.length };
}

async function checkOverdueIssues(projectId, actorUser) {
  const now = new Date();
  const dayBucket = now.toISOString().slice(0, 10);
  const overdue = await WorkspaceIssue.find({
    project: projectId,
    statusCategory: { $ne: 'done' },
    dueDate: { $ne: null, $lt: now }
  }).limit(100).lean();

  let totalExecuted = 0;
  for (const issue of overdue) {
    const res = await evaluateAutomationTrigger({
      projectId,
      trigger: 'due_date_overdue',
      issue,
      actorUser,
      depth: 1,
      dedupeBucket: dayBucket
    });
    totalExecuted += res.executed;
  }
  return { overdueCount: overdue.length, rulesExecuted: totalExecuted };
}

/**
 * Checks whether all child issues belonging to an epic are now completed; if so,
 * triggers `epic_children_completed` (which flags ready-for-review, never auto-closes).
 */
async function checkEpicChildrenCompleted(epicId, projectId, actorUser) {
  if (!epicId || !projectId) return;
  const [total, open] = await Promise.all([
    WorkspaceIssue.countDocuments({ project: projectId, epic: epicId }),
    WorkspaceIssue.countDocuments({ project: projectId, epic: epicId, statusCategory: { $ne: 'done' } })
  ]);
  if (total > 0 && open === 0) {
    const epicDoc = await WorkspaceIssue.findById(epicId).select('_id key issueType status statusCategory priority').lean();
    if (epicDoc) {
      await evaluateAutomationTrigger({
        projectId,
        trigger: 'epic_children_completed',
        issue: epicDoc,
        actorUser,
        depth: 1,
        dedupeBucket: `epic_done_${total}`
      });
    }
  }
}

module.exports = {
  STARTER_RULES,
  evaluateAutomationTrigger,
  seedStarterRules,
  checkOverdueIssues,
  checkEpicChildrenCompleted
};
