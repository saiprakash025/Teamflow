// Looks for damage that may predate the security fixes.
//   npm run check-data              report only
//   npm run check-data -- --fix     also delete the suspicious links
// Seeded accounts that still use the published password are reported, never changed.
require('dotenv').config();
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { connectDB } = require('../utils/db');
const User = require('../models/User');
const Project = require('../models/Project');
const Task = require('../models/Task');
const ProjectTaskLink = require('../models/ProjectTaskLink');
const { canEditTask } = require('../utils/permissions');

async function run() {
  await connectDB();
  const fix = process.argv.includes('--fix');

  console.log('Accounts using the old seed password:');
  for (const user of await User.find({ email: /@test\.com$/ })) {
    if (await bcrypt.compare('password123', user.passwordHash)) {
      console.log(`  ${user.email} [${user.role}]`);
    }
  }

  // A legitimate link needs at least one person who can edit both ends.
  console.log('\nTask links that nobody in the target project could have made legitimately:');
  for (const link of await ProjectTaskLink.find()) {
    const target = await Project.findById(link.project);
    const task = await Task.findById(link.task);
    const source = task ? await Project.findById(task.project) : null;
    const people = target ? [target.owner, ...target.members.map((m) => m.user)] : [];
    let ok = false;
    for (const id of people) {
      const user = await User.findById(id).select('role');
      const who = user && { userId: String(user._id), role: user.role };
      if (who && source && canEditTask(target, who) && canEditTask(source, who)) ok = true;
    }
    if (ok) continue;
    console.log(`  link ${link._id}: task "${task?.title}" -> project "${target?.name}"`);
    if (fix) await link.deleteOne();
  }

  await mongoose.disconnect();
}

run().catch((err) => {
  console.error('Check failed:', err);
  process.exit(1);
});
