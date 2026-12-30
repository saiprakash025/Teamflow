const mongoose = require('mongoose');

const taskSchema = new mongoose.Schema(
  {
    title: { type: String, required: true,trim:true },
    description: { type: String , trim:true},
    status: {
      type: String,
      enum: ['todo', 'in_progress', 'done'],
      default: 'todo',
    },
    priority: {
      type: String,
      enum: ['low', 'medium', 'high'],
      default: 'medium',
    },

    assignee: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    dueDate: { type: Date },
    completedAt: { type: Date },
    project: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Project',
      required: true,
    },
    blockedBy: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Task' }],
    blocks: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Task' }],
    parent: {
  type: mongoose.Schema.Types.ObjectId,
  ref: 'Task',
},
    comments: [
      {
        author: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        body: String,
        parentComment: { type: mongoose.Schema.Types.ObjectId, default: null },
        createdAt: { type: Date, default: Date.now },
      },
    ],
    attachments: [{ url: String, name: String }],
    mentions: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  },
  { timestamps: true }
);

// Records when a task was finished; reports use this instead of updatedAt.
taskSchema.pre('save', function () {
  if (this.status !== 'done') {
    this.completedAt = undefined;
  } else if (!this.completedAt) {
    // Tasks finished before this field existed keep their last update time.
    this.completedAt = this.isModified('status') ? new Date() : this.updatedAt || new Date();
  }
});

taskSchema.index({ project: 1, status: 1 });
taskSchema.index({ assignee: 1, status: 1 });
taskSchema.index({ parent: 1 });
taskSchema.index({ blockedBy: 1 });
taskSchema.index({ blocks: 1 });

module.exports = mongoose.model('Task', taskSchema);