const mongoose=require('mongoose');
const repoIndexSchema= new mongoose.Schema(
    {
        repo:{
            type:String,
            unique:true,
            required:true,
            lowercase:true
        },
        commitSha:{
            type:String
        },
        status:{
            type:String,
            enum:['queued','indexing', 'ready', 'failed'],
            default:'queued'                                  // FIX: a new ticket starts in the queue
        },
        fileCount:
        {
            type:Number,
            default:0
        },
        chunkCount:
        {
            type:Number,
            default:0
        },
        error:
        {
            type:String
        },
        docs: {
            readme:       { type: String, default: '' },
            contributing: { type: String, default: '' },
            commitSha:    { type: String },    
        },
        queuedAt:      { type: Date },                       // when it joined the line (also: "not before" time for retries)
        attempts:      { type: Number, default: 0 },         // how many times a worker has tried it   // FIX: was stuck inside the comment above, so Mongoose ignored it
        lockedUntil:   { type: Date },                       // the lease: a worker is on it until this time
        lockId:        { type: String },                     // which claim owns the lease (fencing token): every write checks it
        lastCheckedAt: { type: Date },                       // last time we checked GitHub for a new commit (Part 4)
        lastUsedAt:    { type: Date },                       // Day 23: last time someone used it; only repos used in 7 days are refreshed
        source:        { type: String, enum: ['user', 'preindex', 'refresh'], default: 'user' },   // who asked
    },
    {
        timestamps:true
    }
);
repoIndexSchema.index({ status: 1, queuedAt: 1 });
const RepoIndex=mongoose.model('repoIndex',repoIndexSchema);
module.exports={RepoIndex};