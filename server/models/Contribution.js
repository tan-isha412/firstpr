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
    hintLevel: { type: Number, default: 0, min: 0, max: 3 },    //based on user experience
    hints: [{ level: Number, text: String, createdAt: Date }]   , //level and text
    pr:
    {
      url:{type:String},
      number:{type:Number},
      repo:{type:String},
      state:{type:String,enum:['open','closed','merged']}
    },
    lastSyncedAt:{type:Date},
    // Part 6 cache: the files found for this issue, and which version of the repo they came from
    relevantFiles: [{ path: String, startLine: Number, endLine: Number, score: Number, _id: false }],
    filesCommitSha: { type: String },
    // Day 17: "Ask about this issue". Only the last MAX_CHAT messages are kept ($slice in the controller).
    // stopped: why an answer ended early ('code' = cut by the no-code guard, 'user' = Stop pressed, 'error').
    chat: [{
      role: { type: String, enum: ['user', 'model'], required: true },
      text: { type: String, default: '' },
      grounded: { type: Boolean },
      stopped: { type: String, enum: ['code', 'user', 'error'] },
      at: { type: Date, default: Date.now },
      _id: false,
    }],
  },
  
  { timestamps: true }
);

// A user can save the same issue only once,
// but many users can save the same issue and a user can save many issues.
contributionSchema.index({ user: 1, issue: 1 }, { unique: true });

const Contribution = mongoose.model('Contribution', contributionSchema);

module.exports = Contribution;
