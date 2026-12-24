const mongoose = require('mongoose');

// One row per GEMINI day (midnight to midnight in California), because Gemini's free daily limit for
// embeddings resets then. SiteUsage counts by the Indian day, which is right for users' AI uses but
// would let the worker spend two budgets inside one Gemini day.
const embedUsageSchema = new mongoose.Schema({
    day:    { type: String, required: true, unique: true },   // "YYYY-MM-DD" in California
    index:  { type: Number, default: 0 },                     // requests to read repos (the worker)
    search: { type: Number, default: 0 },                     // requests to search them (users)
}, { timestamps: true });

module.exports = mongoose.model('EmbedUsage', embedUsageSchema);
