// Admin: read one repository again, even if its latest commit hasn't changed.
// Use it after changing how repos are read (which files, chunk sizes), since the worker's daily
// refresh only re-reads a repo when it has a new commit.
//
//   node scripts/reindex.js owner/name           queue it, and forget the "files likely involved" lists
//                                                 saved for its issues, so they're searched again
//   node scripts/reindex.js owner/name --dry-run  show what would change, change nothing
//
// In production: sudo docker exec firstpr-worker node scripts/reindex.js owner/name
// Old chunks stay usable while the worker re-reads it (status 'queued', chunkCount > 0).
require('dotenv').config({ quiet: true });
const mongoose = require('mongoose');
const { RepoIndex } = require('../models/RepoIndex');
const Issue = require('../models/Issue');
const Contribution = require('../models/Contribution');

async function main()
{
    const repo = (process.argv[2] || '').toLowerCase();
    const dryRun = process.argv.includes('--dry-run');
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo))
    {
        console.error('usage: node scripts/reindex.js owner/name [--dry-run]');
        process.exit(1);
    }
    await mongoose.connect(process.env.MONGO_URI);

    const index = await RepoIndex.findOne({ repo });
    if (!index)
    {
        console.log(`${repo} has never been read: nothing to do (it's read when someone asks for it)`);
        return;
    }
    if (index.status === 'queued' || index.status === 'indexing')
    {
        console.log(`${repo} is already ${index.status}: nothing to do`);
        return;
    }
    // Issues are stored with the repo as GitHub spells it, so match without case.
    const escaped = repo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const issueIds = await Issue.find({ repo: new RegExp(`^${escaped}$`, 'i') }).distinct('_id');
    const cached = await Contribution.countDocuments({ issue: { $in: issueIds }, 'relevantFiles.0': { $exists: true } });
    console.log(`${repo}: ${index.status}, ${index.fileCount ?? '?'} files, ${index.chunkCount ?? '?'} chunks; ${cached} saved file lists`);
    if (dryRun)
    {
        console.log('dry run: nothing changed');
        return;
    }
    await RepoIndex.updateOne({ _id: index._id }, { status: 'queued', queuedAt: new Date(), attempts: 0, error: null, lockedUntil: null });
    const cleared = await Contribution.updateMany({ issue: { $in: issueIds } }, { $set: { relevantFiles: [] }, $unset: { filesCommitSha: '' } });
    console.log(`queued ${repo} for the worker; cleared ${cleared.modifiedCount} saved file lists`);
}

main()
    .catch((err) => { console.error('reindex failed:', err.message); process.exitCode = 1; })
    .finally(() => mongoose.disconnect());
