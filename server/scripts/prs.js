// Admin: how many people FirstPR got to a pull request, checked against GitHub (not just what users clicked).
//
//   node scripts/prs.js            check GitHub, update statuses, print the counts
//   node scripts/prs.js --dry      check GitHub and print, but don't change the database
//
// In production: sudo docker exec firstpr-api node scripts/prs.js
// It asks GitHub about every saved issue that isn't merged yet (one request each, same check as the
// "Check GitHub" button), so a user who got merged and never came back is still counted.
require('dotenv').config({ quiet: true });
const mongoose = require('mongoose');
const User = require('../models/User');
const Issue = require('../models/Issue');           // registers the model for populate
const Contribution = require('../models/Contribution');
const { findLinkedPR } = require('../services/githubService');

const ORDER = ['saved', 'working', 'pr_opened', 'merged'];
const MAX_CHECKS = 500;                               // well under GitHub's 5000 requests/hour with the token

async function main()
{
    const dry = process.argv.includes('--dry');
    await mongoose.connect(process.env.MONGO_URI);
    void Issue;

    const open = await Contribution.find({ status: { $ne: 'merged' } })
        .populate('issue', 'repo number').populate('user', 'userName').limit(MAX_CHECKS);
    let changed = 0, failed = 0;
    for (const c of open)
    {
        if (!c.issue || !c.user?.userName) continue;  // issue or account gone
        try
        {
            const pr = await findLinkedPR({ repo: c.issue.repo, number: c.issue.number, username: c.user.userName });
            if (pr == null) continue;
            const target = pr.state === 'merged' ? 'merged' : 'pr_opened';
            if (ORDER.indexOf(target) <= ORDER.indexOf(c.status) && c.pr?.state === pr.state) continue;
            changed++;
            if (!dry)
            {
                c.pr = pr;
                if (ORDER.indexOf(target) > ORDER.indexOf(c.status)) c.status = target;
                c.lastSyncedAt = new Date();
                await c.save();
            }
        }
        catch (err) { failed++; console.error(`check failed for ${c.issue.repo}#${c.issue.number}: ${err.message}`); }
    }

    const all = await Contribution.find().populate('issue', 'repo number').lean();
    const byStatus = (s) => all.filter((c) => c.status === s);
    const people = (list) => new Set(list.map((c) => String(c.user))).size;
    const opened = all.filter((c) => c.status === 'pr_opened' || c.status === 'merged');
    const merged = byStatus('merged');

    console.log(`checked ${open.length} on GitHub, ${changed} ${dry ? 'would change (dry run: the table below leaves them out)' : 'updated'}, ${failed} failed\n`);
    console.table({
        'signed up':        { issues: '-',            people: await User.countDocuments() },
        'saved an issue':   { issues: all.length,     people: people(all) },
        'opened a PR':      { issues: opened.length,  people: people(opened) },
        'PR merged':        { issues: merged.length,  people: people(merged) },
    });
    if (merged.length > 0)
    {
        console.log('\nmerged PRs:');
        for (const c of merged) console.log(`  ${c.pr?.url ?? `${c.issue?.repo}#${c.issue?.number}`}`);
    }
}

main()
    .catch((err) => { console.error(err.message); process.exitCode = 1; })
    .finally(() => mongoose.disconnect());
