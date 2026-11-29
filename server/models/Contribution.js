const mongoose = require('mongoose');

const contributionSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    issue: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Issue',
      required: true,
    },
    status: {
      type: String,
      enum: ['saved', 'working', 'pr_opened', 'merged'],
      default: 'saved',
    },
  },
  { timestamps: true }
);

// A user can save the same issue only once,
// but many users can save the same issue and a user can save many issues.
contributionSchema.index({ user: 1, issue: 1 }, { unique: true });

const Contribution = mongoose.model('Contribution', contributionSchema);

module.exports = Contribution;
