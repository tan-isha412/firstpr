const mongoose = require('mongoose');

// "This user paid for reading this repo, and the read worked." RepoIndex can't remember it, because
// trimStorage deletes its rows to save space. With this, the same user never pays for a repo twice.
const paidReadSchema = new mongoose.Schema({
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    repo: { type: String, required: true, lowercase: true },
}, { timestamps: true });
paidReadSchema.index({ user: 1, repo: 1 }, { unique: true });

module.exports = mongoose.model('PaidRead', paidReadSchema);
