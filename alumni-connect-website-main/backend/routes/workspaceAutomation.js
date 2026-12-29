const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const { protect } = require('../middleware/auth');
const { requireDatabaseReady } = require('../middleware/dbReady');
const WorkspaceAutomationRule = require('../models/WorkspaceAutomationRule');
const WorkspaceAutomationLog = require('../models/WorkspaceAutomationLog');
const { getProjectAccess, hasPermission } = require('../services/workspacePermissionService');
const { recordActivity } = require('../services/workspaceProjectService');
const { seedStarterRules, checkOverdueIssues } = require('../services/workspaceAutomationService');

const TRIGGERS = WorkspaceAutomationRule.AUTOMATION_TRIGGERS;
const ACTIONS = WorkspaceAutomationRule.AUTOMATION_ACTIONS;

function sendError(res, err, fallback = 'Server error') {
  const status = err.statusCode || (err.name === 'ValidationError' ? 400 : 500);
  return res.status(status).json({ success: false, message: status < 500 ? err.message : fallback });
}

router.get('/', protect, requireDatabaseReady, async (req, res) => {
  try {
    if (!req.query.projectId) return res.status(400).json({ success: false, message: 'projectId is required.' });
    const access = await getProjectAccess(String(req.query.projectId), req.user);
    if (!access.allowed) return res.status(access.status).json({ success: false, message: access.message });

    const [rules, logs] = await Promise.all([
      WorkspaceAutomationRule.find({ project: access.project._id }).sort({ createdAt: -1 }).limit(50).lean(),
      WorkspaceAutomationLog.find({ project: access.project._id }).sort({ executedAt: -1 }).limit(50).lean()
    ]);

    return res.json({
      success: true,
      rules,
      logs,
      triggers: TRIGGERS,
      actions: ACTIONS,
      canManage: hasPermission(access, 'manage_automation')
    });
  } catch (err) {
    return sendError(res, err, 'Unable to load automation rules.');
  }
});

router.post('/', protect, requireDatabaseReady, async (req, res) => {
  try {
    const projectId = req.body?.projectId || req.body?.projectKey;
    if (!projectId) return res.status(400).json({ success: false, message: 'projectId is required.' });
    const access = await getProjectAccess(String(projectId), req.user);
    if (!access.allowed) return res.status(access.status).json({ success: false, message: access.message });
    if (!hasPermission(access, 'manage_automation')) {
      return res.status(403).json({ success: false, message: 'Only Project Administrators can manage automation rules.' });
    }

    const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    if (name.length < 2 || name.length > 120) return res.status(400).json({ success: false, message: 'Rule name must be 2–120 characters.' });
    if (!TRIGGERS.includes(req.body.trigger)) return res.status(400).json({ success: false, message: 'Invalid trigger.' });
    if (!ACTIONS.includes(req.body.action)) return res.status(400).json({ success: false, message: 'Invalid action.' });

    const rawCond = req.body.conditions || {};
    const conditions = {
      priorityIn: Array.isArray(rawCond.priorityIn) ? rawCond.priorityIn.filter(p => ['lowest', 'low', 'medium', 'high', 'highest'].includes(p)) : [],
      statusCategory: ['todo', 'in_progress', 'done'].includes(rawCond.statusCategory) ? rawCond.statusCategory : null,
      issueTypeIn: Array.isArray(rawCond.issueTypeIn) ? rawCond.issueTypeIn.map(String).slice(0, 10) : []
    };

    const rawParams = req.body.actionParams || {};
    const rule = await WorkspaceAutomationRule.create({
      project: access.project._id,
      name,
      description: typeof req.body.description === 'string' ? req.body.description.trim().slice(0, 500) : '',
      enabled: req.body.enabled !== false,
      trigger: req.body.trigger,
      conditions,
      action: req.body.action,
      actionParams: {
        resolution: typeof rawParams.resolution === 'string' ? rawParams.resolution.trim().slice(0, 60) : 'Done',
        label: typeof rawParams.label === 'string' ? rawParams.label.trim().slice(0, 40) : 'ready-for-review',
        message: typeof rawParams.message === 'string' ? rawParams.message.trim().slice(0, 300) : ''
      },
      createdBy: req.user._id || req.user.id
    });

    await recordActivity({
      projectId: access.project._id,
      actorId: req.user._id || req.user.id,
      action: 'automation.created',
      entityType: 'automation',
      entityId: rule._id,
      summary: `created automation rule "${rule.name}"`
    });

    return res.status(201).json({ success: true, rule });
  } catch (err) {
    return sendError(res, err, 'Unable to create automation rule.');
  }
});

router.post('/seed-defaults', protect, requireDatabaseReady, async (req, res) => {
  try {
    const projectId = req.body?.projectId || req.body?.projectKey;
    if (!projectId) return res.status(400).json({ success: false, message: 'projectId is required.' });
    const access = await getProjectAccess(String(projectId), req.user);
    if (!access.allowed) return res.status(access.status).json({ success: false, message: access.message });
    if (!hasPermission(access, 'manage_automation')) {
      return res.status(403).json({ success: false, message: 'Only Project Administrators can seed automation rules.' });
    }
    const result = await seedStarterRules(access.project._id, req.user._id || req.user.id);
    return res.json({ success: true, ...result });
  } catch (err) {
    return sendError(res, err, 'Unable to load starter rules.');
  }
});

router.post('/run-overdue', protect, requireDatabaseReady, async (req, res) => {
  try {
    const projectId = req.body?.projectId || req.body?.projectKey;
    if (!projectId) return res.status(400).json({ success: false, message: 'projectId is required.' });
    const access = await getProjectAccess(String(projectId), req.user);
    if (!access.allowed) return res.status(access.status).json({ success: false, message: access.message });
    if (!hasPermission(access, 'manage_automation')) {
      return res.status(403).json({ success: false, message: 'Only Project Administrators can trigger overdue checks.' });
    }
    const result = await checkOverdueIssues(access.project._id, req.user);
    return res.json({ success: true, ...result });
  } catch (err) {
    return sendError(res, err, 'Unable to run overdue checks.');
  }
});

router.put('/:ruleId', protect, requireDatabaseReady, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.ruleId)) return res.status(400).json({ success: false, message: 'Invalid rule ID.' });
    const rule = await WorkspaceAutomationRule.findById(req.params.ruleId);
    if (!rule) return res.status(404).json({ success: false, message: 'Automation rule not found.' });
    const access = await getProjectAccess(String(rule.project), req.user);
    if (!access.allowed) return res.status(access.status).json({ success: false, message: access.message });
    if (!hasPermission(access, 'manage_automation')) {
      return res.status(403).json({ success: false, message: 'Only Project Administrators can edit automation rules.' });
    }

    if (typeof req.body?.enabled === 'boolean') rule.enabled = req.body.enabled;
    if (typeof req.body?.name === 'string' && req.body.name.trim().length >= 2) rule.name = req.body.name.trim().slice(0, 120);
    if (typeof req.body?.description === 'string') rule.description = req.body.description.trim().slice(0, 500);
    await rule.save();
    return res.json({ success: true, rule });
  } catch (err) {
    return sendError(res, err, 'Unable to update automation rule.');
  }
});

router.delete('/:ruleId', protect, requireDatabaseReady, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.ruleId)) return res.status(400).json({ success: false, message: 'Invalid rule ID.' });
    const rule = await WorkspaceAutomationRule.findById(req.params.ruleId);
    if (!rule) return res.status(404).json({ success: false, message: 'Automation rule not found.' });
    const access = await getProjectAccess(String(rule.project), req.user);
    if (!access.allowed) return res.status(access.status).json({ success: false, message: access.message });
    if (!hasPermission(access, 'manage_automation')) {
      return res.status(403).json({ success: false, message: 'Only Project Administrators can delete automation rules.' });
    }
    await WorkspaceAutomationRule.deleteOne({ _id: rule._id });
    return res.json({ success: true, deleted: true });
  } catch (err) {
    return sendError(res, err, 'Unable to delete automation rule.');
  }
});

router.get('/logs', protect, requireDatabaseReady, async (req, res) => {
  try {
    if (!req.query.projectId) return res.status(400).json({ success: false, message: 'projectId is required.' });
    const access = await getProjectAccess(String(req.query.projectId), req.user);
    if (!access.allowed) return res.status(access.status).json({ success: false, message: access.message });
    const filter = { project: access.project._id };
    if (['success', 'skipped', 'failed'].includes(req.query.status)) filter.status = req.query.status;
    const logs = await WorkspaceAutomationLog.find(filter).sort({ executedAt: -1 }).limit(100).lean();
    return res.json({ success: true, logs });
  } catch (err) {
    return sendError(res, err, 'Unable to load automation logs.');
  }
});

module.exports = router;
