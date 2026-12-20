// Day 20: creates the two MongoDB Atlas search indexes the hybrid search can use.
// Only works on Atlas (the free M0 tier allows a few search indexes; this makes 2).
//
//   node scripts/createSearchIndexes.js            # show what would be created
//   node scripts/createSearchIndexes.js --create   # create them (takes a minute or two to build)
//
// Then set ATLAS_SEARCH=on (SSM parameter /firstpr/prod/ATLAS_SEARCH) and redeploy.
require('dotenv').config({ quiet: true });
const mongoose = require('mongoose');
const { CodeChunk } = require('../models/CodeChunk');
const { DIMENSIONS } = require('../services/embeddingService');
const { VECTOR_INDEX, TEXT_INDEX } = require('../services/searchService');

const INDEXES = [
    {
        name: VECTOR_INDEX,
        type: 'vectorSearch',
        definition: {
            fields: [
                { type: 'vector', path: 'embedding', numDimensions: DIMENSIONS, similarity: 'cosine' },
                { type: 'filter', path: 'repo' },                 // so each search only looks at one repository
            ],
        },
    },
    {
        name: TEXT_INDEX,
        type: 'search',
        definition: {
            mappings: {
                dynamic: false,
                fields: {
                    text: { type: 'string', analyzer: 'lucene.standard' },
                    path: { type: 'string', analyzer: 'lucene.standard' },
                    repo: { type: 'token' },                      // exact match, for the repo filter
                },
            },
        },
    },
];

async function main()
{
    const create = process.argv.includes('--create');
    await mongoose.connect(process.env.MONGO_URI);
    const collection = CodeChunk.collection;
    const existing = await collection.listSearchIndexes().toArray().catch((err) =>
    {
        throw new Error(`This database can't list search indexes (is it Atlas?): ${err.message}`);
    });
    const names = new Set(existing.map((i) => i.name));
    for (const index of INDEXES)
    {
        if (names.has(index.name)) { console.log(`exists: ${index.name}`); continue; }
        if (!create) { console.log(`would create: ${index.name} (${index.type})`); continue; }
        await collection.createSearchIndex(index);
        console.log(`created: ${index.name} (${index.type}), building now`);
    }
    if (!create) console.log('Dry run. Add --create to create them.');
    await mongoose.disconnect();
}

main().catch(async (err) => { console.error('failed:', err.message); await mongoose.disconnect(); process.exit(1); });
