const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const dotenv = require('dotenv');
const User = require('./models/User'); // Adjust path if needed

dotenv.config();

const createAdmin = async () => {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('Connected to MongoDB');

    const adminEmail = process.env.INITIAL_ADMIN_EMAIL || 'admin@alumnex.com';
    const adminPassword = process.env.INITIAL_ADMIN_PASSWORD;
    if (!adminPassword || adminPassword.length < 12) {
      console.error('Set INITIAL_ADMIN_PASSWORD (min 12 chars) in environment before running createAdmin.');
      process.exit(1);
    }

    // Check if admin exists
    const adminExists = await User.findOne({ email: adminEmail });
    if (adminExists) {
      console.log('Admin user already exists');
      process.exit();
    }

    const admin = new User({
      name: 'System Admin',
      email: adminEmail,
      password: adminPassword,
      role: 'admin',
      isVerified: true,
      isActive: true,
    });

    await admin.save();
    console.log(`Admin user created successfully for ${adminEmail}.`);
    process.exit();
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
};

createAdmin();
