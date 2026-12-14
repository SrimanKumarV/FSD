const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const Business = require('../models/Business');
const auth = require('../middleware/auth');

const cleanText = (val, maxLen = 500) => {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
};

const isSafeUrl = (val) => {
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

// Get all businesses
router.get('/', async (req, res) => {
  try {
    const businessQuery = Business.find()
      .populate('founder', 'name profilePicture role')
      .sort({ createdAt: -1 });
    const businesses = typeof businessQuery.limit === 'function'
      ? await businessQuery.limit(200)
      : await businessQuery;
    res.json({ businesses });
  } catch (error) {
    console.error('Error fetching businesses:', error);
    res.status(500).json({ message: 'Server error fetching businesses' });
  }
});

// Create a business
router.post('/', auth.protect, async (req, res) => {
  try {
    const { name, industry, location, stage, description, logo, website, hiring, tags } = req.body;

    const cleanName = cleanText(name, 150);
    const cleanIndustry = cleanText(industry, 100);
    const cleanDescription = cleanText(description, 4000);
    if (!cleanName || !cleanIndustry || !cleanDescription) {
      return res.status(400).json({ message: 'Name, industry, and description are required' });
    }
    if ((website !== undefined && !isSafeUrl(website)) || (logo !== undefined && !isSafeUrl(logo))) {
      return res.status(400).json({ message: 'Website and logo must be valid http/https URLs' });
    }
    const safeTags = Array.isArray(tags)
      ? tags.filter(t => typeof t === 'string').map(t => t.trim().slice(0, 40)).filter(Boolean).slice(0, 20)
      : [];

    const business = new Business({
      name: cleanName,
      founder: req.user.id,
      industry: cleanIndustry,
      location: cleanText(location, 120),
      stage: cleanText(stage, 60),
      description: cleanDescription,
      logo: typeof logo === 'string' ? logo.trim().slice(0, 1000) : '',
      website: typeof website === 'string' ? website.trim().slice(0, 1000) : '',
      hiring: Boolean(hiring),
      tags: safeTags
    });

    await business.save();
    res.status(201).json({ message: 'Business created successfully', business });
  } catch (error) {
    console.error('Error creating business:', error);
    res.status(500).json({ message: 'Server error creating business' });
  }
});

// View a business
router.get('/:id', async (req, res) => {
  try {
    const id = String(req.params.id);
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid business ID' });
    }
    const business = await Business.findById(id)
      .populate('founder', 'name profilePicture role');
    
    if (!business) {
      return res.status(404).json({ message: 'Business not found' });
    }

    // Increment views
    business.views += 1;
    await business.save();

    res.json({ business });
  } catch (error) {
    console.error('Error fetching business:', error);
    res.status(500).json({ message: 'Server error fetching business' });
  }
});

// Update a business
router.put('/:id', auth.protect, async (req, res) => {
  try {
    const id = String(req.params.id);
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid business ID' });
    }
    const business = await Business.findById(id);
    if (!business) {
      return res.status(404).json({ message: 'Business not found' });
    }

    // Check ownership
    if (business.founder.toString() !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Not authorized to update this business' });
    }

    const { name, industry, location, stage, description, logo, website, hiring, tags } = req.body;
    if ((website !== undefined && !isSafeUrl(website)) || (logo !== undefined && !isSafeUrl(logo))) {
      return res.status(400).json({ message: 'Website and logo must be valid http/https URLs' });
    }

    if (typeof name === 'string' && name.trim()) business.name = name.trim().slice(0, 150);
    if (typeof industry === 'string' && industry.trim()) business.industry = industry.trim().slice(0, 100);
    if (typeof location === 'string') business.location = location.trim().slice(0, 120);
    if (typeof stage === 'string') business.stage = stage.trim().slice(0, 60);
    if (typeof description === 'string' && description.trim()) business.description = description.trim().slice(0, 4000);
    if (logo !== undefined) business.logo = String(logo).trim().slice(0, 1000);
    if (website !== undefined) business.website = String(website).trim().slice(0, 1000);
    if (hiring !== undefined) business.hiring = Boolean(hiring);
    if (Array.isArray(tags)) {
      business.tags = tags.filter(t => typeof t === 'string').map(t => t.trim().slice(0, 40)).filter(Boolean).slice(0, 20);
    }

    await business.save();
    res.json({ message: 'Business updated successfully', business });
  } catch (error) {
    console.error('Error updating business:', error);
    res.status(500).json({ message: 'Server error updating business' });
  }
});

// Delete a business
router.delete('/:id', auth.protect, async (req, res) => {
  try {
    const id = String(req.params.id);
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid business ID' });
    }
    const business = await Business.findById(id);
    if (!business) {
      return res.status(404).json({ message: 'Business not found' });
    }

    // Check ownership
    if (business.founder.toString() !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Not authorized to delete this business' });
    }

    await business.deleteOne();
    res.json({ message: 'Business deleted successfully' });
  } catch (error) {
    console.error('Error deleting business:', error);
    res.status(500).json({ message: 'Server error deleting business' });
  }
});

module.exports = router;
