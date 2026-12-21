const mongoose = require('mongoose');

// When someone deletes their account, today's AI-use count is kept here until the day is over,
// so deleting and signing in again can't reset the daily limit. Holds nothing else, and MongoDB
// removes each one by itself after expiresAt (TTL index).
const usageHoldSchema = new mongoose.Schema({
    githubID:  { type: String, required: true, unique: true },
    day:       { type: String, required: true },          // IST "YYYY-MM-DD", like User.aiUsage.day
    count:     { type: Number, required: true },
    expiresAt: { type: Date, required: true },
});
usageHoldSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('UsageHold', usageHoldSchema);
