const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const { TechAssistanceQuestion, TechAssistanceReply } = require('../models/TechHub');
const { protect } = require('../middleware/auth');

// @route   POST /api/tech-hub/questions
// @desc    Create a new question
// @access  Private
router.post('/questions', protect, async (req, res) => {
  try {
    const { title, description, techStack } = req.body;
    const cleanTitle = typeof title === 'string' ? title.trim().slice(0, 200) : '';
    const cleanDescription = typeof description === 'string' ? description.trim().slice(0, 5000) : '';
    if (!cleanTitle || !cleanDescription) {
      return res.status(400).json({ message: 'Title and description are required' });
    }
    const safeTechStack = Array.isArray(techStack)
      ? techStack.filter(t => typeof t === 'string').map(t => t.trim().slice(0, 50)).filter(Boolean).slice(0, 15)
      : [];

    const newQuestion = new TechAssistanceQuestion({
      author: req.user._id,
      title: cleanTitle,
      description: cleanDescription,
      techStack: safeTechStack
    });

    await newQuestion.save();
    res.status(201).json(newQuestion);
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
});

// @route   GET /api/tech-hub/questions
// @desc    Get all questions
// @access  Private
router.get('/questions', protect, async (req, res) => {
  try {
    const questions = await TechAssistanceQuestion.find()
      .populate('author', 'name photo role')
      .sort({ createdAt: -1 })
      .limit(200);
    res.json(questions);
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
});

// @route   GET /api/tech-hub/questions/:id
// @desc    Get question by ID with replies
// @access  Private
router.get('/questions/:id', protect, async (req, res) => {
  try {
    const questionId = String(req.params.id);
    if (!mongoose.Types.ObjectId.isValid(questionId)) {
      return res.status(400).json({ message: 'Invalid question ID' });
    }
    const question = await TechAssistanceQuestion.findById(questionId)
      .populate('author', 'name photo role')
      .populate({
        path: 'replies',
        populate: { path: 'author', select: 'name photo role' }
      });

    if (!question) {
      return res.status(404).json({ message: 'Question not found' });
    }

    question.views += 1;
    await question.save();

    res.json(question);
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
});

// @route   POST /api/tech-hub/questions/:id/replies
// @desc    Add a reply to a question
// @access  Private
router.post('/questions/:id/replies', protect, async (req, res) => {
  try {
    const questionId = String(req.params.id);
    if (!mongoose.Types.ObjectId.isValid(questionId)) {
      return res.status(400).json({ message: 'Invalid question ID' });
    }
    const cleanContent = typeof req.body?.content === 'string' ? req.body.content.trim().slice(0, 5000) : '';
    if (!cleanContent) {
      return res.status(400).json({ message: 'Reply content is required' });
    }

    const question = await TechAssistanceQuestion.findById(questionId);
    if (!question) {
      return res.status(404).json({ message: 'Question not found' });
    }

    const newReply = new TechAssistanceReply({
      questionId,
      author: req.user._id,
      content: cleanContent
    });

    await newReply.save();
    
    // Award Gamification Points for replying to a verified question
    const User = require('../models/User');
    await User.findByIdAndUpdate(req.user._id, { $inc: { rewardPoints: 10 } });

    res.status(201).json(newReply);
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;
