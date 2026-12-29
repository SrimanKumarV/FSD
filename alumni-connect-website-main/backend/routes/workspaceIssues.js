const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const { requireDatabaseReady } = require('../middleware/dbReady');
const issueService = require('../services/workspaceIssueService');

function sendError(res, err, fallback = 'Server error') {
  const status = err.statusCode || (err.code === 11000 ? 409 : err.name === 'ValidationError' ? 400 : 500);
  const message = status < 500 ? err.message : fallback;
  return res.status(status).json({ success: false, message });
}

router.get('/', protect, requireDatabaseReady, async (req, res) => {
  try {
    const result = await issueService.listIssues(req.query, req.user);
    res.json({ success: true, ...result });
  } catch (err) {
    return sendError(res, err, 'Unable to load issues.');
  }
});

router.post('/', protect, requireDatabaseReady, async (req, res) => {
  try {
    const issue = await issueService.createIssue(req.body || {}, req.user);
    res.status(201).json({ success: true, issue });
  } catch (err) {
    return sendError(res, err, 'Unable to create issue.');
  }
});

router.get('/:issueId', protect, requireDatabaseReady, async (req, res) => {
  try {
    const { issue, access } = await issueService.getAuthorizedIssue(req.params.issueId, req.user);
    const detail = await issueService.populateIssueDetail(issue._id);
    res.json({
      success: true,
      issue: detail,
      project: {
        _id: access.project._id,
        name: access.project.name,
        key: access.project.key,
        statuses: access.project.statuses,
        issueTypes: access.project.issueTypes,
        myRole: access.role,
        permissions: access.permissions
      }
    });
  } catch (err) {
    return sendError(res, err, 'Unable to load issue.');
  }
});

router.put('/:issueId', protect, requireDatabaseReady, async (req, res) => {
  try {
    const issue = await issueService.updateIssue(req.params.issueId, req.body || {}, req.user);
    res.json({ success: true, issue });
  } catch (err) {
    return sendError(res, err, 'Unable to update issue.');
  }
});

router.delete('/:issueId', protect, requireDatabaseReady, async (req, res) => {
  try {
    const result = await issueService.deleteIssue(req.params.issueId, req.user);
    res.json({ success: true, ...result });
  } catch (err) {
    return sendError(res, err, 'Unable to delete issue.');
  }
});

router.post('/:issueId/transitions', protect, requireDatabaseReady, async (req, res) => {
  try {
    const issue = await issueService.transitionIssue(req.params.issueId, req.body || {}, req.user);
    res.json({ success: true, issue });
  } catch (err) {
    return sendError(res, err, 'Unable to transition issue status.');
  }
});

router.post('/:issueId/clone', protect, requireDatabaseReady, async (req, res) => {
  try {
    const issue = await issueService.cloneIssue(req.params.issueId, req.body || {}, req.user);
    res.status(201).json({ success: true, issue });
  } catch (err) {
    return sendError(res, err, 'Unable to clone issue.');
  }
});

router.post('/:issueId/move', protect, requireDatabaseReady, async (req, res) => {
  try {
    const issue = await issueService.moveIssue(req.params.issueId, req.body || {}, req.user);
    res.json({ success: true, issue });
  } catch (err) {
    return sendError(res, err, 'Unable to move issue.');
  }
});

router.post('/:issueId/watch', protect, requireDatabaseReady, async (req, res) => {
  try {
    const result = await issueService.toggleWatch(req.params.issueId, req.user);
    res.json({ success: true, ...result });
  } catch (err) {
    return sendError(res, err, 'Unable to update watch preference.');
  }
});

router.get('/:issueId/comments', protect, requireDatabaseReady, async (req, res) => {
  try {
    const result = await issueService.listComments(req.params.issueId, req.user);
    res.json({ success: true, ...result });
  } catch (err) {
    return sendError(res, err, 'Unable to load comments.');
  }
});

router.post('/:issueId/comments', protect, requireDatabaseReady, async (req, res) => {
  try {
    const comment = await issueService.addComment(req.params.issueId, req.body || {}, req.user);
    res.status(201).json({ success: true, comment });
  } catch (err) {
    return sendError(res, err, 'Unable to post comment.');
  }
});

router.put('/:issueId/comments/:commentId', protect, requireDatabaseReady, async (req, res) => {
  try {
    const comment = await issueService.updateComment(req.params.issueId, req.params.commentId, req.body || {}, req.user);
    res.json({ success: true, comment });
  } catch (err) {
    return sendError(res, err, 'Unable to update comment.');
  }
});

router.delete('/:issueId/comments/:commentId', protect, requireDatabaseReady, async (req, res) => {
  try {
    const result = await issueService.deleteComment(req.params.issueId, req.params.commentId, req.user);
    res.json({ success: true, ...result });
  } catch (err) {
    return sendError(res, err, 'Unable to delete comment.');
  }
});

router.post('/:issueId/attachments', protect, requireDatabaseReady, async (req, res) => {
  try {
    const issue = await issueService.addAttachment(req.params.issueId, req.body || {}, req.user);
    res.status(201).json({ success: true, issue });
  } catch (err) {
    return sendError(res, err, 'Unable to add attachment.');
  }
});

router.delete('/:issueId/attachments/:attachmentId', protect, requireDatabaseReady, async (req, res) => {
  try {
    const issue = await issueService.removeAttachment(req.params.issueId, req.params.attachmentId, req.user);
    res.json({ success: true, issue });
  } catch (err) {
    return sendError(res, err, 'Unable to remove attachment.');
  }
});

router.post('/:issueId/links', protect, requireDatabaseReady, async (req, res) => {
  try {
    const issue = await issueService.addIssueLink(req.params.issueId, req.body || {}, req.user);
    res.status(201).json({ success: true, issue });
  } catch (err) {
    return sendError(res, err, 'Unable to link issues.');
  }
});

router.delete('/:issueId/links/:linkId', protect, requireDatabaseReady, async (req, res) => {
  try {
    const issue = await issueService.removeIssueLink(req.params.issueId, req.params.linkId, req.user);
    res.json({ success: true, issue });
  } catch (err) {
    return sendError(res, err, 'Unable to unlink issues.');
  }
});

router.post('/:issueId/worklogs', protect, requireDatabaseReady, async (req, res) => {
  try {
    const issue = await issueService.addWorklog(req.params.issueId, req.body || {}, req.user);
    res.status(201).json({ success: true, issue });
  } catch (err) {
    return sendError(res, err, 'Unable to log work.');
  }
});

router.delete('/:issueId/worklogs/:worklogId', protect, requireDatabaseReady, async (req, res) => {
  try {
    const issue = await issueService.deleteWorklog(req.params.issueId, req.params.worklogId, req.user);
    res.json({ success: true, issue });
  } catch (err) {
    return sendError(res, err, 'Unable to delete worklog.');
  }
});

module.exports = router;
