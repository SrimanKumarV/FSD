const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const { protect } = require('../middleware/auth');
const Feedback = require('../models/Feedback');

const VALID_CATEGORIES = ['bug', 'feature', 'ui', 'performance', 'general', 'other'];
const VALID_STATUSES = ['pending', 'in-review', 'resolved', 'closed'];

// @route   POST /api/feedback
// @desc    Submit new feedback
// @access  Private
router.post('/', protect, async (req, res) => {
  try {
    const { category, rating, subject, message } = req.body;
    const cleanCategory = typeof category === 'string' ? category.trim().toLowerCase() : '';
    const cleanSubject = typeof subject === 'string' ? subject.trim().slice(0, 150) : '';
    const cleanMessage = typeof message === 'string' ? message.trim().slice(0, 2000) : '';
    const numericRating = Number(rating);

    if (!cleanCategory || !cleanSubject || !cleanMessage || !Number.isFinite(numericRating)) {
      return res.status(400).json({ message: 'All fields are required' });
    }
    if (!VALID_CATEGORIES.includes(cleanCategory)) {
      return res.status(400).json({ message: 'Invalid feedback category' });
    }
    if (numericRating < 1 || numericRating > 5) {
      return res.status(400).json({ message: 'Rating must be between 1 and 5' });
    }
    const feedback = await Feedback.create({
      user: req.user._id,
      category: cleanCategory,
      rating: numericRating,
      subject: cleanSubject,
      message: cleanMessage,
    });
    res.status(201).json({ message: 'Feedback submitted successfully', feedback });
  } catch (error) {
    console.error('Error submitting feedback:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @route   GET /api/feedback/mine
// @desc    Get current user's feedback history
// @access  Private
router.get('/mine', protect, async (req, res) => {
  try {
    const feedbacks = await Feedback.find({ user: req.user._id })
      .sort({ createdAt: -1 })
      .limit(20);
    res.json({ feedbacks });
  } catch (error) {
    console.error('Error fetching feedback:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @route   GET /api/feedback (admin)
// @desc    Get all feedback (admin only)
// @access  Private/Admin
router.get('/', protect, async (req, res) => {
  try {
    if (req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Forbidden' });
    }
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const rawStatus = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    if (rawStatus && !VALID_STATUSES.includes(rawStatus)) {
      return res.status(400).json({ message: 'Invalid status filter' });
    }
    const limit = 20;
    const filter = rawStatus ? { status: rawStatus } : {};
    
    const feedbacks = await Feedback.find(filter)
      .populate('user', 'name email photo role')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit);
    const total = await Feedback.countDocuments(filter);
    res.json({ feedbacks, total, pages: Math.ceil(total / limit) });
  } catch (error) {
    console.error('Error fetching all feedback:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @route   PATCH /api/feedback/:id/status (admin)
// @desc    Update feedback status and optionally reply
// @access  Private/Admin
router.patch('/:id/status', protect, async (req, res) => {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ message: 'Forbidden' });
    const feedbackId = String(req.params.id);
    if (!mongoose.Types.ObjectId.isValid(feedbackId)) {
      return res.status(400).json({ message: 'Invalid feedback ID' });
    }
    const { status, adminReply } = req.body;
    const update = {};
    if (status !== undefined) {
      const cleanStatus = typeof status === 'string' ? status.trim() : '';
      if (!VALID_STATUSES.includes(cleanStatus)) {
        return res.status(400).json({ message: 'Invalid status value' });
      }
      update.status = cleanStatus;
    }
    if (adminReply !== undefined) {
      update.adminReply = typeof adminReply === 'string' ? adminReply.trim().slice(0, 2000) : '';
    }
    const feedback = await Feedback.findByIdAndUpdate(
      feedbackId,
      update,
      { new: true }
    );
    if (!feedback) return res.status(404).json({ message: 'Feedback not found' });
    res.json({ feedback });
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;
