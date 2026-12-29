const mongoose = require('mongoose');
const WorkspaceProject = require('../models/WorkspaceProject');
const WorkspaceMember = require('../models/WorkspaceMember');
const { ROLE_PERMISSIONS } = require('../constants/projectTemplates');

/**
 * Resolves a workspace project by MongoDB ObjectId or uppercase project key.
 * Returns null if invalid or not found.
 */
async function resolveWorkspaceProject(identifier) {
  if (!identifier || typeof identifier !== 'string') return null;
  const trimmed = identifier.trim();
  if (!trimmed) return null;

  if (mongoose.Types.ObjectId.isValid(trimmed) && String(new mongoose.Types.ObjectId(trimmed)) === trimmed) {
    return WorkspaceProject.findById(trimmed);
  }

  const upperKey = trimmed.toUpperCase();
  if (/^[A-Z][A-Z0-9]{1,9}$/.test(upperKey)) {
    return WorkspaceProject.findOne({ key: upperKey });
  }

  return null;
}

/**
 * Computes effective permissions for a role.
 */
function getPermissionsForRole(role) {
  return ROLE_PERMISSIONS[role] || [];
}

/**
 * Checks if a resolved access object grants a specific permission.
 */
function hasPermission(access, permission, context = {}) {
  if (!access || !access.allowed) return false;
  if (access.isPlatformAdmin) return true;

  const perms = access.permissions || [];
  if (perms.includes(permission)) return true;

  // Contributors can edit issues they reported themselves
  if (permission === 'edit_issue' && perms.includes('edit_own_issue') && context.isReporter) {
    return true;
  }

  return false;
}

/**
 * Loads the caller's project access context (project, membership, effective role, permissions).
 * Never relies on client-supplied roles or project IDs without verification.
 */
async function getProjectAccess(projectIdentifier, user) {
  if (!user || !(user._id || user.id)) {
    return { allowed: false, status: 401, message: 'Authentication required' };
  }

  const project = await resolveWorkspaceProject(projectIdentifier);
  if (!project) {
    return { allowed: false, status: 404, message: 'Project not found' };
  }

  const userId = String(user._id || user.id);
  const isPlatformAdmin = user.role === 'admin';

  const membership = await WorkspaceMember.findOne({
    project: project._id,
    user: userId
  }).lean();

  if (membership) {
    const role = isPlatformAdmin && membership.role !== 'admin' ? 'admin' : membership.role;
    return {
      allowed: true,
      project,
      membership,
      role,
      isMember: true,
      isOwner: String(project.owner) === userId,
      isPlatformAdmin,
      permissions: getPermissionsForRole(role)
    };
  }

  if (isPlatformAdmin) {
    return {
      allowed: true,
      project,
      membership: null,
      role: 'admin',
      isMember: false,
      isOwner: false,
      isPlatformAdmin: true,
      permissions: getPermissionsForRole('admin')
    };
  }

  if (project.visibility === 'public' && project.status === 'active') {
    return {
      allowed: true,
      project,
      membership: null,
      role: 'viewer',
      isMember: false,
      isOwner: false,
      isPlatformAdmin: false,
      permissions: getPermissionsForRole('viewer')
    };
  }

  return {
    allowed: false,
    status: 403,
    message: 'You do not have permission to access this project'
  };
}

/**
 * Returns a Mongoose filter matching all workspace projects visible to the user.
 */
async function getAccessibleProjectIds(user) {
  const userId = String(user._id || user.id);
  const memberships = await WorkspaceMember.find({ user: userId }).select('project').lean();
  const memberProjectIds = memberships.map(m => m.project);

  if (user.role === 'admin') {
    const all = await WorkspaceProject.find().select('_id').lean();
    return { allIds: all.map(p => p._id), memberIds: memberProjectIds };
  }

  const publicProjects = await WorkspaceProject.find({ visibility: 'public', status: 'active' }).select('_id').lean();
  const idSet = new Set([...memberProjectIds.map(String), ...publicProjects.map(p => String(p._id))]);
  return {
    allIds: Array.from(idSet).map(id => new mongoose.Types.ObjectId(id)),
    memberIds: memberProjectIds
  };
}

module.exports = {
  resolveWorkspaceProject,
  getPermissionsForRole,
  hasPermission,
  getProjectAccess,
  getAccessibleProjectIds
};
