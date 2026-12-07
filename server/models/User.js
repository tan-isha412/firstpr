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
    }
  },
  {timestamps:true}
);

const User = mongoose.model('User', userSchema);

module.exports = User;
