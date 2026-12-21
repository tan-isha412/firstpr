const mongoose = require('mongoose');

// One row per day for the whole site (Day 23). No user IDs or text: only counts.
// - uses: AI uses charged today across everyone; the site-wide daily cap counts these
// - calls / inputTokens / outputTokens / paidInr: what Gemini actually did, for the usage report
//   (scripts/usage.js). paidInr = what it would cost on the paid tier; the free tier costs ₹0.
const siteUsageSchema = new mongoose.Schema({
    day:          { type: String, required: true, unique: true },   // IST "YYYY-MM-DD", like User.aiUsage.day
    uses:         { type: Number, default: 0 },
    calls:        { type: Number, default: 0 },
    inputTokens:  { type: Number, default: 0 },
    outputTokens: { type: Number, default: 0 },                     // thinking counts as output
    paidInr:      { type: Number, default: 0 },
    kinds:        { type: Map, of: Number, default: {} },           // calls per kind: explain, hint, chat, index, search
}, { timestamps: true });

module.exports = mongoose.model('SiteUsage', siteUsageSchema);
