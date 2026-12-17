const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    githubID: {
      type: String,
      required: true,
      trim: true,
      unique: true,
    },
    userName: {
      type: String,
      required: true,
      trim: true,
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      unique: true,
      sparse:true
    },
    skillLevel: {
      type: String,
      enum: ['Beginner', 'Intermediate', 'Advanced'],
      default: 'Beginner',
    },
    languages: {
      type: [String],
      default: [],
    },
    avatarUrl:
    {
      type:String
    },
    aiUsage: {
      day:   { type: String, default: '' },   // "2026-12-17" (something like this)
      count: { type: Number, default: 0 },
    },
    onBoarded:
    {
      type:Boolean,
      default:false
    },
  },
  {timestamps:true}
);

const User = mongoose.model('User', userSchema);

module.exports = User;
