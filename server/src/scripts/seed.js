// Test users. Passwords come from the environment so none is published:
//   SEED_PASSWORD        for the member accounts (required)
//   SEED_ADMIN_PASSWORD  for the global admin (omit to skip creating it)

require('dotenv').config();
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { connectDB } = require('../utils/db');
const User = require('../models/User');

const USERS = [
  { name: 'Sai Prakash', email: 'sai@test.com', role: 'member' },
  { name: 'Rahul', email: 'rahul@test.com', role: 'member' },
  { name: 'Priya', email: 'priya@test.com', role: 'member' },
  { name: 'Admin', email: 'admin@test.com', role: 'admin' },
];

const passwordFor = (user) =>
  user.role === 'admin' ? process.env.SEED_ADMIN_PASSWORD : process.env.SEED_PASSWORD;

async function seed() {
  if ((process.env.SEED_PASSWORD || '').length < 6) {
    throw new Error('Set SEED_PASSWORD (at least 6 characters) before seeding');
  }
  const adminPassword = process.env.SEED_ADMIN_PASSWORD;
  if (adminPassword && adminPassword.length < 12) {
    throw new Error('SEED_ADMIN_PASSWORD must be at least 12 characters');
  }
  await connectDB();

  for (const u of USERS) {
    const existing = await User.findOne({ email: u.email });
    if (existing) {
      console.log(`- Skipping ${u.email} (already exists)`);
      continue;
    }

    const password = passwordFor(u);
    if (!password) {
      console.log(`- Skipping ${u.email} (SEED_ADMIN_PASSWORD not set)`);
      continue;
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    await User.create({
      name: u.name,
      email: u.email,
      passwordHash,
      role: u.role,
    });

    console.log(`✓ Created ${u.email} (role: ${u.role})`);
  }

  console.log('\nDone.');
  await mongoose.disconnect();
  process.exit(0);
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});