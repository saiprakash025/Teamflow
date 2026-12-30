// "A is blocked by B" is written to A.blockedBy and mirrored in B.blocks.
// Older data may only have one side, so every read takes the union of both.
const Task = require('../models/Task');

async function blockerIds(taskId) {
  const [task, reverse] = await Promise.all([
    Task.findById(taskId).select('blockedBy'),
    Task.find({ blocks: taskId }).distinct('_id'),
  ]);
  return [...new Set([...(task?.blockedBy || []), ...reverse].map(String))];
}

async function blockedIds(taskId) {
  const [task, reverse] = await Promise.all([
    Task.findById(taskId).select('blocks'),
    Task.find({ blockedBy: taskId }).distinct('_id'),
  ]);
  return [...new Set([...(task?.blocks || []), ...reverse].map(String))];
}

// Would "blockedId is blocked by blockerId" close a loop?
async function createsCycle(blockedId, blockerId) {
  const target = String(blockedId);
  const seen = new Set();
  const stack = [String(blockerId)];
  while (stack.length) {
    const current = stack.pop();
    if (current === target) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    stack.push(...(await blockerIds(current)));
  }
  return false;
}

module.exports = { blockerIds, blockedIds, createsCycle };
