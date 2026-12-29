const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();

const { protect } = require('../middleware/auth');
const { requireDatabaseReady } = require('../middleware/dbReady');
const { searchLimiter } = require('../middleware/rateLimiters');
const User = require('../models/User');
const WorkspaceProject = require('../models/WorkspaceProject');
const WorkspaceMember = require('../models/WorkspaceMember');
const WorkspaceWorkflow = require('../models/WorkspaceWorkflow');
const WorkspaceIssue = require('../models/WorkspaceIssue');
const WorkspaceSprint = require('../models/WorkspaceSprint');
const WorkspaceActivity = require('../models/WorkspaceActivity');
const escapeRegex = require('../utils/escapeRegex');
const {
  WORKSPACE_ROLES,
  ROLE_LABELS,
  ROLE_PERMISSIONS,
  PROJECT_CATEGORIES,
  PROJECT_VISIBILITIES,
  PROJECT_ICON_OPTIONS,
  PROJECT_COLOR_OPTIONS,
  listTemplates
} = require('../constants/projectTemplates');
const {
  getProjectAccess,
  hasPermission
} = require('../services/workspacePermissionService');
const {
  createWorkspaceProject,
  listWorkspaceProjects,
  getProjectDetail,
  getProjectOverview,
  listPeopleDirectory,
  recordActivity,
  safeNotifyProjectInvite
} = require('../services/workspaceProjectService');
const { emitWorkspaceEvent } = require('../utils/workspaceRealtime');

function sendError(res, err, fallback = 'Server error') {
  const status = err.statusCode || (err.code === 11000 ? 409 : err.name === 'ValidationError' ? 400 : 500);
  const message = err.code === 11000
    ? 'A project with this key already exists.'
    : (status < 500 ? err.message : fallback);
  return res.status(status).json({ success: false, message });
}

// ── Templates & Metadata ──────────────────────────────────────────────────────
router.get('/workspace/templates', protect, (req, res) => {
  res.json({
    success: true,
    templates: listTemplates(),
    categories: PROJECT_CATEGORIES,
    visibilities: PROJECT_VISIBILITIES,
    icons: PROJECT_ICON_OPTIONS,
    colors: PROJECT_COLOR_OPTIONS,
    roles: WORKSPACE_ROLES.map(r => ({
      id: r,
      label: ROLE_LABELS[r],
      permissions: ROLE_PERMISSIONS[r]
    }))
  });
});

// ── Safe User Lookup (reuses existing User collection) ────────────────────────
router.get('/workspace/users-lookup', protect, requireDatabaseReady, searchLimiter, async (req, res) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const filter = { isActive: { $ne: false } };
    if (q) {
      const rx = new RegExp(escapeRegex(q), 'i');
      filter.$or = [{ name: rx }, { email: rx }, { department: rx }];
    }
    const users = await User.find(filter)
      .select('name email photo role department college')
      .sort({ name: 1 })
      .limit(20)
      .lean();
    res.json({ success: true, users });
  } catch (err) {
    return sendError(res, err, 'Unable to search users');
  }
});

// ── People Directory across accessible workspace projects ─────────────────────
router.get('/workspace/people', protect, requireDatabaseReady, async (req, res) => {
  try {
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    const result = await listPeopleDirectory(req.user, search);
    res.json({ success: true, ...result });
  } catch (err) {
    return sendError(res, err, 'Unable to load people directory');
  }
});

// ── List Accessible Workspace Projects ────────────────────────────────────────
router.get('/workspace', protect, requireDatabaseReady, async (req, res) => {
  try {
    const result = await listWorkspaceProjects(req.query, req.user);
    res.json({ success: true, ...result });
  } catch (err) {
    return sendError(res, err, 'Unable to load workspace projects');
  }
});

// ── Create Workspace Project from Template ────────────────────────────────────
router.post('/workspace', protect, requireDatabaseReady, async (req, res) => {
  try {
    const result = await createWorkspaceProject(req.body || {}, req.user);
    res.status(201).json({ success: true, ...result });
  } catch (err) {
    return sendError(res, err, 'Unable to create project');
  }
});

// ── Get Single Workspace Project (by ObjectId or KEY) ─────────────────────────
router.get('/workspace/:projectId', protect, requireDatabaseReady, async (req, res) => {
  try {
    const access = await getProjectAccess(req.params.projectId, req.user);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, message: access.message });
    }
    const detail = await getProjectDetail(access.project, req.user);
    res.json({ success: true, ...detail });
  } catch (err) {
    return sendError(res, err, 'Unable to load project');
  }
});

// ── Update Workspace Project Settings ─────────────────────────────────────────
router.put('/workspace/:projectId', protect, requireDatabaseReady, async (req, res) => {
  try {
    const access = await getProjectAccess(req.params.projectId, req.user);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, message: access.message });
    }
    if (!hasPermission(access, 'manage_settings')) {
      return res.status(403).json({ success: false, message: 'You do not have permission to update project settings.' });
    }

    const body = req.body || {};
    const updates = {};

    if (typeof body.name === 'string') {
      const trimmed = body.name.trim();
      if (trimmed.length < 2 || trimmed.length > 100) {
        return res.status(400).json({ success: false, message: 'Project name must be between 2 and 100 characters.' });
      }
      updates.name = trimmed;
    }
    if (typeof body.description === 'string') {
      updates.description = body.description.trim().slice(0, 5000);
    }
    if (body.category && PROJECT_CATEGORIES.includes(body.category)) {
      updates.category = body.category;
    }
    if (body.visibility && PROJECT_VISIBILITIES.includes(body.visibility)) {
      updates.visibility = body.visibility;
    }
    if (typeof body.icon === 'string' && body.icon.trim()) {
      updates.icon = body.icon.trim().slice(0, 40);
    }
    if (typeof body.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(body.color.trim())) {
      updates.color = body.color.trim();
    }
    if (body.defaultView && ['overview', 'board', 'backlog', 'issues', 'timeline'].includes(body.defaultView)) {
      updates.defaultView = body.defaultView;
    }
    if (body.defaultIssueType && access.project.issueTypes.some(t => t.id === body.defaultIssueType)) {
      updates.defaultIssueType = body.defaultIssueType;
    }
    if (body.startDate !== undefined) {
      updates.startDate = body.startDate ? new Date(body.startDate) : null;
      if (updates.startDate && Number.isNaN(updates.startDate.getTime())) {
        return res.status(400).json({ success: false, message: 'Invalid start date.' });
      }
    }
    if (body.targetDate !== undefined) {
      updates.targetDate = body.targetDate ? new Date(body.targetDate) : null;
      if (updates.targetDate && Number.isNaN(updates.targetDate.getTime())) {
        return res.status(400).json({ success: false, message: 'Invalid target date.' });
      }
    }
    if (body.status && ['active', 'archived'].includes(body.status)) {
      if (!hasPermission(access, 'delete_project')) {
        return res.status(403).json({ success: false, message: 'Only a Project Administrator can archive or restore a project.' });
      }
      updates.status = body.status;
    }
    if (body.lead && mongoose.Types.ObjectId.isValid(String(body.lead))) {
      const leadExists = await User.exists({ _id: String(body.lead) });
      if (leadExists) updates.lead = String(body.lead);
    }

    const effectiveStart = updates.startDate !== undefined ? updates.startDate : access.project.startDate;
    const effectiveTarget = updates.targetDate !== undefined ? updates.targetDate : access.project.targetDate;
    if (effectiveStart && effectiveTarget && effectiveTarget < effectiveStart) {
      return res.status(400).json({ success: false, message: 'Target completion date cannot precede start date.' });
    }

    const updated = await WorkspaceProject.findByIdAndUpdate(
      access.project._id,
      { $set: updates },
      { returnDocument: 'after', runValidators: true }
    );

    await recordActivity({
      projectId: access.project._id,
      actorId: req.user._id || req.user.id,
      action: 'project.updated',
      entityType: 'project',
      entityId: access.project._id,
      summary: `updated settings for ${updated.name} (${updated.key})`,
      metadata: { fields: Object.keys(updates) }
    });

    const detail = await getProjectDetail(updated, req.user);
    res.json({ success: true, ...detail });
  } catch (err) {
    return sendError(res, err, 'Unable to update project');
  }
});

// ── Archive or Hard-Delete Workspace Project (Admin Only) ─────────────────────
router.delete('/workspace/:projectId', protect, requireDatabaseReady, async (req, res) => {
  try {
    const access = await getProjectAccess(req.params.projectId, req.user);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, message: access.message });
    }
    if (!hasPermission(access, 'delete_project')) {
      return res.status(403).json({ success: false, message: 'Only a Project Administrator can delete this project.' });
    }

    const hardDelete = req.query.hard === 'true';
    if (!hardDelete) {
      await WorkspaceProject.findByIdAndUpdate(access.project._id, { $set: { status: 'archived' } });
      await recordActivity({
        projectId: access.project._id,
        actorId: req.user._id || req.user.id,
        action: 'project.archived',
        entityType: 'project',
        entityId: access.project._id,
        summary: `archived project ${access.project.name} (${access.project.key})`
      });
      return res.json({ success: true, archived: true, message: 'Project archived successfully.' });
    }

    await Promise.all([
      WorkspaceIssue.deleteMany({ project: access.project._id }),
      WorkspaceSprint.deleteMany({ project: access.project._id }),
      WorkspaceWorkflow.deleteMany({ project: access.project._id }),
      WorkspaceMember.deleteMany({ project: access.project._id }),
      WorkspaceActivity.deleteMany({ project: access.project._id }),
      WorkspaceProject.deleteOne({ _id: access.project._id })
    ]);

    res.json({ success: true, deleted: true, message: 'Project permanently deleted.' });
  } catch (err) {
    return sendError(res, err, 'Unable to delete project');
  }
});

// ── Project Overview (Real Aggregations Only) ─────────────────────────────────
router.get('/:projectId/overview', protect, requireDatabaseReady, async (req, res) => {
  try {
    const access = await getProjectAccess(req.params.projectId, req.user);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, message: access.message });
    }
    const [detail, overview] = await Promise.all([
      getProjectDetail(access.project, req.user),
      getProjectOverview(access.project._id)
    ]);
    res.json({ success: true, ...detail, overview });
  } catch (err) {
    return sendError(res, err, 'Unable to load project overview');
  }
});

// ── Toggle Starred State for Caller ───────────────────────────────────────────
router.post('/:projectId/star', protect, requireDatabaseReady, async (req, res) => {
  try {
    const access = await getProjectAccess(req.params.projectId, req.user);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, message: access.message });
    }
    const userId = String(req.user._id || req.user.id);
    let membership = await WorkspaceMember.findOne({ project: access.project._id, user: userId });

    if (!membership) {
      // Allow starring public projects by creating a viewer membership entry
      membership = await WorkspaceMember.create({
        project: access.project._id,
        user: userId,
        role: access.isPlatformAdmin ? 'admin' : 'viewer',
        starred: true,
        invitedBy: userId,
        lastViewedAt: new Date()
      });
    } else {
      membership.starred = !membership.starred;
      await membership.save();
    }

    res.json({ success: true, starred: membership.starred });
  } catch (err) {
    return sendError(res, err, 'Unable to update star preference');
  }
});

// ── Record Recent View for Caller ─────────────────────────────────────────────
router.post('/:projectId/view', protect, requireDatabaseReady, async (req, res) => {
  try {
    const access = await getProjectAccess(req.params.projectId, req.user);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, message: access.message });
    }
    const userId = String(req.user._id || req.user.id);
    await WorkspaceMember.updateOne(
      { project: access.project._id, user: userId },
      { $set: { lastViewedAt: new Date() } }
    );
    res.json({ success: true });
  } catch (err) {
    return sendError(res, err, 'Unable to record view');
  }
});

// ── Project Members & RBAC ────────────────────────────────────────────────────
router.get('/:projectId/members', protect, requireDatabaseReady, async (req, res) => {
  try {
    const access = await getProjectAccess(req.params.projectId, req.user);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, message: access.message });
    }
    const members = await WorkspaceMember.find({ project: access.project._id })
      .populate('user', 'name email photo role department college')
      .populate('invitedBy', 'name')
      .sort({ joinedAt: 1 })
      .limit(100)
      .lean();
    res.json({ success: true, members, myRole: access.role, permissions: access.permissions });
  } catch (err) {
    return sendError(res, err, 'Unable to load project members');
  }
});

router.post('/:projectId/members', protect, requireDatabaseReady, async (req, res) => {
  try {
    const access = await getProjectAccess(req.params.projectId, req.user);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, message: access.message });
    }
    if (!hasPermission(access, 'manage_members')) {
      return res.status(403).json({ success: false, message: 'You do not have permission to manage project members.' });
    }

    const { userId, email, role = 'developer' } = req.body || {};
    if (!WORKSPACE_ROLES.includes(role)) {
      return res.status(400).json({ success: false, message: 'Invalid project role.' });
    }
    if (role === 'admin' && !hasPermission(access, 'delete_project')) {
      return res.status(403).json({ success: false, message: 'Only a Project Administrator can grant the Admin role.' });
    }

    let targetUser = null;
    if (userId && mongoose.Types.ObjectId.isValid(String(userId))) {
      targetUser = await User.findById(String(userId)).select('name email photo role department isActive');
    } else if (email && typeof email === 'string' && email.includes('@')) {
      targetUser = await User.findOne({ email: email.trim().toLowerCase() }).select('name email photo role department isActive');
    }

    if (!targetUser || targetUser.isActive === false) {
      return res.status(404).json({ success: false, message: 'No active Alumnex Connect user found.' });
    }

    const existing = await WorkspaceMember.findOne({
      project: access.project._id,
      user: targetUser._id
    });
    if (existing) {
      return res.status(409).json({ success: false, message: `${targetUser.name} is already a member of this project.` });
    }

    const actorId = String(req.user._id || req.user.id);
    const membership = await WorkspaceMember.create({
      project: access.project._id,
      user: targetUser._id,
      role,
      invitedBy: actorId,
      joinedAt: new Date()
    });

    await recordActivity({
      projectId: access.project._id,
      actorId,
      action: 'member.added',
      entityType: 'member',
      entityId: membership._id,
      summary: `added ${targetUser.name} as ${ROLE_LABELS[role]}`,
      metadata: { memberUserId: String(targetUser._id), role }
    });

    safeNotifyProjectInvite(targetUser._id, req.user, access.project);
    emitWorkspaceEvent(access.project._id, 'project:memberAdded', {
      memberUserId: String(targetUser._id),
      memberName: targetUser.name,
      role
    });

    const populated = await WorkspaceMember.findById(membership._id)
      .populate('user', 'name email photo role department college')
      .populate('invitedBy', 'name')
      .lean();

    res.status(201).json({ success: true, member: populated });
  } catch (err) {
    return sendError(res, err, 'Unable to add member');
  }
});

router.put('/:projectId/members/:memberUserId', protect, requireDatabaseReady, async (req, res) => {
  try {
    const access = await getProjectAccess(req.params.projectId, req.user);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, message: access.message });
    }
    if (!hasPermission(access, 'manage_members')) {
      return res.status(403).json({ success: false, message: 'You do not have permission to change member roles.' });
    }

    const targetUserId = String(req.params.memberUserId);
    if (!mongoose.Types.ObjectId.isValid(targetUserId)) {
      return res.status(400).json({ success: false, message: 'Invalid member user ID.' });
    }

    const { role } = req.body || {};
    if (!WORKSPACE_ROLES.includes(role)) {
      return res.status(400).json({ success: false, message: 'Invalid project role.' });
    }

    const membership = await WorkspaceMember.findOne({
      project: access.project._id,
      user: targetUserId
    }).populate('user', 'name email photo role department');

    if (!membership) {
      return res.status(404).json({ success: false, message: 'Member not found in this project.' });
    }

    // Prevent managers from promoting/demoting admins
    if ((membership.role === 'admin' || role === 'admin') && !hasPermission(access, 'delete_project')) {
      return res.status(403).json({ success: false, message: 'Only a Project Administrator can modify Admin roles.' });
    }

    // Protect last remaining Project Administrator
    if (membership.role === 'admin' && role !== 'admin') {
      const adminCount = await WorkspaceMember.countDocuments({ project: access.project._id, role: 'admin' });
      if (adminCount <= 1) {
        return res.status(400).json({ success: false, message: 'Cannot demote the last Project Administrator.' });
      }
    }

    const previousRole = membership.role;
    membership.role = role;
    await membership.save();

    await recordActivity({
      projectId: access.project._id,
      actorId: req.user._id || req.user.id,
      action: 'member.role_updated',
      entityType: 'member',
      entityId: membership._id,
      summary: `changed ${membership.user?.name || 'member'}'s role from ${ROLE_LABELS[previousRole]} to ${ROLE_LABELS[role]}`,
      metadata: { memberUserId: targetUserId, previousRole, role }
    });

    res.json({ success: true, member: membership });
  } catch (err) {
    return sendError(res, err, 'Unable to update member role');
  }
});

router.delete('/:projectId/members/:memberUserId', protect, requireDatabaseReady, async (req, res) => {
  try {
    const access = await getProjectAccess(req.params.projectId, req.user);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, message: access.message });
    }

    const targetUserId = String(req.params.memberUserId);
    const callerId = String(req.user._id || req.user.id);
    if (!mongoose.Types.ObjectId.isValid(targetUserId)) {
      return res.status(400).json({ success: false, message: 'Invalid member user ID.' });
    }

    const isSelfLeave = targetUserId === callerId;
    if (!isSelfLeave && !hasPermission(access, 'manage_members')) {
      return res.status(403).json({ success: false, message: 'You do not have permission to remove members.' });
    }

    const membership = await WorkspaceMember.findOne({
      project: access.project._id,
      user: targetUserId
    }).populate('user', 'name');

    if (!membership) {
      return res.status(404).json({ success: false, message: 'Member not found in this project.' });
    }

    if (membership.role === 'admin') {
      if (!isSelfLeave && !hasPermission(access, 'delete_project')) {
        return res.status(403).json({ success: false, message: 'Only a Project Administrator can remove an Administrator.' });
      }
      const adminCount = await WorkspaceMember.countDocuments({ project: access.project._id, role: 'admin' });
      if (adminCount <= 1) {
        return res.status(400).json({ success: false, message: 'Cannot remove the last Project Administrator.' });
      }
    }

    await WorkspaceMember.deleteOne({ _id: membership._id });

    await recordActivity({
      projectId: access.project._id,
      actorId: callerId,
      action: isSelfLeave ? 'member.left' : 'member.removed',
      entityType: 'member',
      entityId: membership._id,
      summary: isSelfLeave
        ? `${membership.user?.name || 'A member'} left the project`
        : `removed ${membership.user?.name || 'a member'} from the project`,
      metadata: { memberUserId: targetUserId }
    });

    res.json({ success: true, message: 'Member removed from project.' });
  } catch (err) {
    return sendError(res, err, 'Unable to remove member');
  }
});

module.exports = router;
