const escapeRegex = require('../utils/escapeRegex');
const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const Project = require('../models/Project');
const { protect, optionalAuth } = require('../middleware/auth');

const isSafeProjectUrl = (val) => {
  if (val === undefined || val === null || val === '') return true;
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
};

// @desc    Get all projects
// @route   GET /api/projects
// @access  Public
router.get('/', async (req, res) => {
  try {
    const { search, tag, limit = 20, page = 1 } = req.query;
    
    let query = {};
    
    if (search && typeof search === 'string') {
      const safeSearch = escapeRegex(search.trim());
      query = {
        $or: [
          { title: { $regex: safeSearch, $options: 'i' } },
          { description: { $regex: safeSearch, $options: 'i' } }
        ]
      };
    }
    
    if (tag && typeof tag === 'string') {
      const safeTag = escapeRegex(tag.trim());
      query.tags = { $in: [new RegExp(safeTag, 'i')] };
    }

    const projects = await Project.find(query)
      .populate('user', 'name role photo')
      .populate('teamMembers', 'name photo')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(parseInt(limit));
      
    const total = await Project.countDocuments(query);

    res.json({
      success: true,
      projects,
      total,
      pages: Math.ceil(total / limit),
      currentPage: parseInt(page)
    });
  } catch (error) {
    console.error('Error in get projects:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Get projects of followers
// @route   GET /api/projects/followers
// @access  Private
router.get('/followers', protect, async (req, res) => {
  try {
    const User = require('../models/User');
    const user = await User.findById(req.user.id);
    
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    // Find projects where the owner is in the user's followers array
    const projects = await Project.find({ user: { $in: user.followers } })
      .populate('user', 'name role photo')
      .populate('teamMembers', 'name photo')
      .sort({ createdAt: -1 });

    res.json({
      success: true,
      projects,
      total: projects.length,
      pages: 1,
      currentPage: 1
    });
  } catch (error) {
    console.error('Error in get follower projects:', error);
    res.status(500).json({ message: 'Server error' });
  }
});



// @desc    Get projects by user
// @route   GET /api/projects/user/:userId
// @access  Public
router.get('/user/:userId', optionalAuth, async (req, res) => {
  try {
    const userId = String(req.params.userId);
    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({ message: 'Invalid user ID' });
    }

    const User = require('../models/User');
    const targetUser = await User.findById(userId).select('isPrivate followers');
    if (targetUser?.isPrivate) {
      const viewerId = req.user ? String(req.user._id || req.user.id) : null;
      const isOwnerOrAdmin = Boolean(req.user && (viewerId === userId || req.user.role === 'admin'));
      const isFollower = Boolean(viewerId && (targetUser.followers || []).some(f => String(f) === viewerId));
      if (!isOwnerOrAdmin && !isFollower) {
        return res.json({ success: true, projects: [], isPrivateRestricted: true });
      }
    }

    const projects = await Project.find({ user: userId })
      .populate('user', 'name role photo')
      .populate('teamMembers', 'name photo')
      .sort({ createdAt: -1 });
      
    res.json({ success: true, projects });
  } catch (error) {
    console.error('Error in get user projects:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Get single project
// @route   GET /api/projects/:id
// @access  Public
router.get('/:id', async (req, res) => {
  try {
    const projectId = String(req.params.id);
    if (!mongoose.Types.ObjectId.isValid(projectId)) {
      return res.status(404).json({ message: 'Project not found' });
    }
    const project = await Project.findByIdAndUpdate(
      projectId,
      { $inc: { views: 1 } },
      { new: true }
    )
      .populate('user', 'name role photo headline bio')
      .populate('teamMembers', 'name photo')
      .populate('likes', 'name photo');
      
    if (!project) {
      return res.status(404).json({ message: 'Project not found' });
    }
    
    res.json(project);
  } catch (error) {
    console.error('Error in get single project:', error);
    if (error.kind === 'ObjectId') {
      return res.status(404).json({ message: 'Project not found' });
    }
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Create a project
// @route   POST /api/projects
// @access  Private
router.post('/', protect, async (req, res) => {
  try {
    const { title, description, tags, githubLink, liveLink, thumbnail, teamMembers } = req.body;
    const cleanTitle = typeof title === 'string' ? title.trim().slice(0, 150) : '';
    const cleanDescription = typeof description === 'string' ? description.trim().slice(0, 5000) : '';
    if (!cleanTitle || !cleanDescription) {
      return res.status(400).json({ message: 'Title and description are required' });
    }
    if (!isSafeProjectUrl(githubLink) || !isSafeProjectUrl(liveLink) || !isSafeProjectUrl(thumbnail)) {
      return res.status(400).json({ message: 'Project URLs must use http or https protocol' });
    }
    
    // Ensure tags is always a non-empty array of bounded strings
    const cleanTags = Array.isArray(tags)
      ? tags.filter(t => typeof t === 'string').map(t => t.trim().slice(0, 40)).filter(Boolean).slice(0, 20)
      : [];
    const safeTags = cleanTags.length > 0 ? cleanTags : ['General'];
    const safeTeamMembers = Array.isArray(teamMembers)
      ? teamMembers.map(id => String(id)).filter(id => mongoose.Types.ObjectId.isValid(id)).slice(0, 20)
      : [];
    
    const project = await Project.create({
      title: cleanTitle,
      description: cleanDescription,
      tags: safeTags,
      teamMembers: safeTeamMembers,
      githubLink: typeof githubLink === 'string' ? githubLink.trim().slice(0, 1000) : '',
      liveLink: typeof liveLink === 'string' ? liveLink.trim().slice(0, 1000) : '',
      thumbnail: typeof thumbnail === 'string' ? thumbnail.trim().slice(0, 1000) : '',
      user: req.user.id
    });
    
    await project.populate('user', 'name role photo');
    res.status(201).json(project);
  } catch (error) {
    console.error('Error creating project:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Update a project
// @route   PUT /api/projects/:id
// @access  Private
router.put('/:id', protect, async (req, res) => {
  try {
    const safeId = String(req.params.id);
    if (!mongoose.Types.ObjectId.isValid(safeId)) {
      return res.status(400).json({ message: 'Invalid project ID' });
    }
    let project = await Project.findById(safeId);
    
    if (!project) {
      return res.status(404).json({ message: 'Project not found' });
    }
    
    // Make sure user is project owner
    if (project.user.toString() !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Not authorized to update this project' });
    }
    
    const { title, description, tags, teamMembers, githubLink, liveLink, thumbnail } = req.body;
    if (!isSafeProjectUrl(githubLink) || !isSafeProjectUrl(liveLink) || !isSafeProjectUrl(thumbnail)) {
      return res.status(400).json({ message: 'Project URLs must use http or https protocol' });
    }
    const updateData = {};
    if (typeof title === 'string' && title.trim()) updateData.title = title.trim().slice(0, 150);
    if (typeof description === 'string' && description.trim()) updateData.description = description.trim().slice(0, 5000);
    if (Array.isArray(tags)) {
      const cleanTags = tags.filter(t => typeof t === 'string').map(t => t.trim().slice(0, 40)).filter(Boolean).slice(0, 20);
      if (cleanTags.length > 0) updateData.tags = cleanTags;
    }
    if (Array.isArray(teamMembers)) {
      updateData.teamMembers = teamMembers.map(id => String(id)).filter(id => mongoose.Types.ObjectId.isValid(id)).slice(0, 20);
    }
    if (typeof githubLink === 'string') updateData.githubLink = githubLink.trim().slice(0, 1000);
    if (typeof liveLink === 'string') updateData.liveLink = liveLink.trim().slice(0, 1000);
    if (typeof thumbnail === 'string') updateData.thumbnail = thumbnail.trim().slice(0, 1000);

    project = await Project.findByIdAndUpdate(safeId, updateData, {
      new: true,
      runValidators: true
    });
    
    res.json(project);
  } catch (error) {
    console.error('Error updating project:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Delete a project
// @route   DELETE /api/projects/:id
// @access  Private
router.delete('/:id', protect, async (req, res) => {
  try {
    const safeId = String(req.params.id);
    if (!mongoose.Types.ObjectId.isValid(safeId)) {
      return res.status(400).json({ message: 'Invalid project ID' });
    }
    const project = await Project.findById(safeId);
    
    if (!project) {
      return res.status(404).json({ message: 'Project not found' });
    }
    
    // Make sure user is project owner
    if (project.user.toString() !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Not authorized to delete this project' });
    }
    
    await project.deleteOne();
    
    res.json({ message: 'Project removed' });
  } catch (error) {
    console.error('Error deleting project:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Like/Unlike a project
// @route   PUT /api/projects/:id/like
// @access  Private
router.put('/:id/like', protect, async (req, res) => {
  try {
    const safeId = String(req.params.id);
    if (!mongoose.Types.ObjectId.isValid(safeId)) {
      return res.status(400).json({ message: 'Invalid project ID' });
    }
    const project = await Project.findById(safeId);
    
    if (!project) {
      return res.status(404).json({ message: 'Project not found' });
    }
    
    // Check if the project has already been liked by this user
    if (project.likes.filter(like => like.toString() === req.user.id).length > 0) {
      // Get remove index
      const removeIndex = project.likes.map(like => like.toString()).indexOf(req.user.id);
      project.likes.splice(removeIndex, 1);
    } else {
      project.likes.unshift(req.user.id);
    }
    
    await project.save();
    
    res.json(project.likes);
  } catch (error) {
    console.error('Error liking project:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;
