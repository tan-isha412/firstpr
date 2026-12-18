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
            enum:['indexing', 'ready', 'failed'],
            default:'indexing'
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
    },
    {
        timestamps:true
    }
);
const RepoIndex=mongoose.model('repoIndex',repoIndexSchema);
module.exports={RepoIndex};