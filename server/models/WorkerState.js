const mongoose = require('mongoose');

// One row: what the API needs to know about the worker. The two only share the database.
const workerStateSchema = new mongoose.Schema({
    name:        { type: String, default: 'worker', unique: true },
    pausedUntil: { type: Date, default: null },                              // null or in the past = not paused
    reason:      { type: String, enum: ['gemini', 'budget', null], default: null },
    // gemini: Gemini itself refused, its daily limit is used up. budget: our own EMBED_INDEX_DAILY_LIMIT is.
}, { timestamps: true });

module.exports = mongoose.model('WorkerState', workerStateSchema);
