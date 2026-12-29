const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const { requireDatabaseReady } = require('../middleware/dbReady');
const WorkspaceProject = require('../models/WorkspaceProject');
const WorkspaceWorkflow = require('../models/WorkspaceWorkflow');
const WorkspaceIssue = require('../models/WorkspaceIssue');
const { WORKSPACE_ROLES } = require('../constants/projectTemplates');
const { getProjectAccess, hasPermission } = require('../services/workspacePermissionService');
const { recordActivity } = require('../services/workspaceProjectService');

const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;
const STATUS_ID_RE = /^[a-z][a-z0-9_]{1,39}$/;

function sendError(res, err, fallback = 'Server error') {
  const status = err.statusCode || (err.name === 'ValidationError' ? 400 : 500);
  return res.status(status).json({ success: false, message: status < 500 ? err.message : fallback });
}

router.get('/:projectId', protect, requireDatabaseReady, async (req, res) => {
  try {
    const access = await getProjectAccess(req.params.projectId, req.user);
    if (!access.allowed) return res.status(access.status).json({ success: false, message: access.message });

    const [workflow, issueCounts] = await Promise.all([
      WorkspaceWorkflow.findOne({ project: access.project._id, isDefault: true }).lean(),
      WorkspaceIssue.aggregate([
        { $match: { project: access.project._id } },
        { $group: { _id: '$status', count: { $sum: 1 } } }
      ])
    ]);

    const countMap = {};
    for (const row of issueCounts) {
      countMap[row._id] = row.count;
    }

    return res.json({
      success: true,
      workflow: workflow || {
        name: `${access.project.name} Workflow`,
        statuses: access.project.statuses || [],
        transitions: []
      },
      statusCounts: countMap,
      roles: WORKSPACE_ROLES,
      canManage: hasPermission(access, 'manage_workflow'),
      permissions: access.permissions
    });
  } catch (err) {
    return sendError(res, err, 'Unable to load project workflow.');
  }
});

router.put('/:projectId', protect, requireDatabaseReady, async (req, res) => {
  try {
    const access = await getProjectAccess(req.params.projectId, req.user);
    if (!access.allowed) return res.status(access.status).json({ success: false, message: access.message });
    if (!hasPermission(access, 'manage_workflow')) {
      return res.status(403).json({ success: false, message: 'Only Project Administrators can modify workflow rules.' });
    }

    const project = access.project;
    const rawStatuses = req.body?.statuses;
    const rawTransitions = req.body?.transitions;
    const statusRemap = (req.body?.statusRemap && typeof req.body.statusRemap === 'object') ? req.body.statusRemap : {};

    if (!Array.isArray(rawStatuses) || rawStatuses.length < 2 || rawStatuses.length > 15) {
      return res.status(400).json({ success: false, message: 'Workflow must contain between 2 and 15 statuses.' });
    }

    const seenIds = new Set();
    const statuses = [];
    for (let i = 0; i < rawStatuses.length; i++) {
      const s = rawStatuses[i] || {};
      const id = String(s.id || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
      const name = String(s.name || '').trim().slice(0, 40);
      const category = ['todo', 'in_progress', 'done'].includes(s.category) ? s.category : 'todo';
      const color = HEX_COLOR_RE.test(String(s.color || '')) ? String(s.color) : '#64748b';
      if (!STATUS_ID_RE.test(id)) {
        return res.status(400).json({ success: false, message: `Invalid status id "${s.id}". Use 2–40 lowercase letters, numbers, or underscores.` });
      }
      if (!name) {
        return res.status(400).json({ success: false, message: `Status "${id}" requires a display name.` });
      }
      if (seenIds.has(id)) {
        return res.status(400).json({ success: false, message: `Duplicate status id "${id}".` });
      }
      seenIds.add(id);
      statuses.push({ id, name, category, color, order: i });
    }

    if (!statuses.some(s => s.category === 'done')) {
      return res.status(400).json({ success: false, message: 'Workflow must include at least one "done" category status.' });
    }

    // Check whether removed statuses still have active issues
    const existingCounts = await WorkspaceIssue.aggregate([
      { $match: { project: project._id } },
      { $group: { _id: '$status', count: { $sum: 1 } } }
    ]);

    const remapOps = [];
    for (const row of existingCounts) {
      if (!seenIds.has(row._id)) {
        const targetId = typeof statusRemap[row._id] === 'string' ? statusRemap[row._id].trim().toLowerCase() : '';
        if (!targetId || !seenIds.has(targetId)) {
          return res.status(400).json({
            success: false,
            message: `Cannot remove status "${row._id}" because ${row.count} issue(s) use it. Specify a valid replacement status.`
          });
        }
        const targetMeta = statuses.find(s => s.id === targetId);
        remapOps.push({ from: row._id, to: targetId, category: targetMeta.category });
      }
    }

    // Validate transitions
    if (!Array.isArray(rawTransitions) || rawTransitions.length === 0 || rawTransitions.length > 120) {
      return res.status(400).json({ success: false, message: 'Workflow must define between 1 and 120 transitions.' });
    }
    const seenEdge = new Set();
    const transitions = [];
    for (const tr of rawTransitions) {
      const from = String(tr?.from || '').trim().toLowerCase();
      const to = String(tr?.to || '').trim().toLowerCase();
      if (!seenIds.has(from) || !seenIds.has(to)) {
        return res.status(400).json({ success: false, message: `Transition "${from} -> ${to}" references an unknown status.` });
      }
      if (from === to) continue;
      const edgeKey = `${from}::${to}`;
      if (seenEdge.has(edgeKey)) continue;
      seenEdge.add(edgeKey);
      const allowedRoles = Array.isArray(tr.allowedRoles)
        ? Array.from(new Set(tr.allowedRoles.filter(r => WORKSPACE_ROLES.includes(r))))
        : [...WORKSPACE_ROLES];
      if (allowedRoles.length === 0) {
        return res.status(400).json({ success: false, message: `Transition "${from} -> ${to}" must allow at least one role.` });
      }
      transitions.push({
        from,
        to,
        allowedRoles,
        requireComment: Boolean(tr.requireComment)
      });
    }
    if (transitions.length === 0) {
      return res.status(400).json({ success: false, message: 'Workflow must contain at least one valid transition between distinct statuses.' });
    }

    // Apply issue remappings first
    for (const op of remapOps) {
      await WorkspaceIssue.updateMany(
        { project: project._id, status: op.from },
        { $set: { status: op.to, statusCategory: op.category } }
      );
    }

    // Keep statusCategory synchronized if any retained status changed category
    await Promise.all(statuses.map(s =>
      WorkspaceIssue.updateMany(
        { project: project._id, status: s.id, statusCategory: { $ne: s.category } },
        { $set: { statusCategory: s.category } }
      )
    ));

    // Synchronize boardColumns so no issue status vanishes from Kanban board
    const existingCols = (project.boardColumns || []).map(c => ({
      id: c.id,
      name: c.name,
      statusIds: (c.statusIds || []).filter(sid => seenIds.has(sid)),
      statusCategory: c.statusCategory,
      wipLimit: c.wipLimit ?? null,
      order: c.order ?? 0
    })).filter(c => c.statusIds.length > 0);

    const mappedStatusIds = new Set(existingCols.flatMap(c => c.statusIds));
    for (const st of statuses) {
      if (!mappedStatusIds.has(st.id)) {
        const sameCatCol = existingCols.find(c => c.statusCategory === st.category);
        if (sameCatCol) {
          sameCatCol.statusIds.push(st.id);
        } else {
          existingCols.push({
            id: `col_${st.id}`,
            name: st.name,
            statusIds: [st.id],
            statusCategory: st.category,
            wipLimit: null,
            order: existingCols.length
          });
        }
        mappedStatusIds.add(st.id);
      }
    }
    existingCols.forEach((c, idx) => { c.order = idx; });

    const workflowName = typeof req.body?.name === 'string' && req.body.name.trim()
      ? req.body.name.trim().slice(0, 100)
      : `${project.name} Workflow`;

    const [updatedWorkflow] = await Promise.all([
      WorkspaceWorkflow.findOneAndUpdate(
        { project: project._id, isDefault: true },
        { $set: { name: workflowName, statuses, transitions, isDefault: true } },
        { upsert: true, returnDocument: 'after' }
      ).lean(),
      WorkspaceProject.findByIdAndUpdate(
        project._id,
        { $set: { statuses, boardColumns: existingCols } },
        { returnDocument: 'after' }
      )
    ]);

    await recordActivity({
      projectId: project._id,
      actorId: req.user._id || req.user.id,
      action: 'workflow.updated',
      entityType: 'workflow',
      entityId: updatedWorkflow._id,
      summary: `updated workflow (${statuses.length} statuses, ${transitions.length} transitions)`,
      metadata: { remappedCount: remapOps.length }
    });

    return res.json({
      success: true,
      workflow: updatedWorkflow,
      statuses,
      boardColumns: existingCols
    });
  } catch (err) {
    return sendError(res, err, 'Unable to update workflow.');
  }
});

module.exports = router;
