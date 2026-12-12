const mongoose = require('mongoose');

const issueSchema = new mongoose.Schema(
  {
    githubIssueID: {
      type: String,
      required: true,
      trim: true,
      unique: true,
    },
    repo: {
      type: String,
      required: true,
      trim: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    labels: 
      [{type: String,
      trim: true}]
    ,
    url: {
      type: String,
      required: true
    },
    difficulty: {
      type: String,
      enum: ['easy', 'medium', 'hard'],
      default: 'easy', // GitHub doesn't provide difficulty; it gets estimated later
    },
    number:
    {
      type:Number,
      required:true
    },
    body: { type: String, default: '' },
    state:
    {
      type:String,
      enum:['open', 'closed'],
      default:'open'
    },
    explanation:
    {
      type:Object,
    }
  },
  {timestamps:true}
);

const Issue = mongoose.model('Issue', issueSchema);

module.exports = Issue;
