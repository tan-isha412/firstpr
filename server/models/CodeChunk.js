const mongoose=require('mongoose');
const { DIMENSIONS } = require('../services/embeddingService');
const codeChunkSchema=mongoose.Schema(
    {
        repo: { type: String, required: true, lowercase: true, trim: true },
        path:{
            type:String,
            required:true
        },
        startLine:
        {
            type:Number,
            required:true
        },
        endLine:
        {
            type:Number,
            required:true
        },
        text:
        {
            type:String,
            required:true
        },
        embedding:
        {
            type:[Number],
            validate:(v)=>v.length===DIMENSIONS
        },
        blobSha: { type: String },      // Day 23: the file's git blob sha; same sha next time = file unchanged
    }
    
);
codeChunkSchema.index({ repo: 1 });
const CodeChunk=mongoose.model('CodeChunk',codeChunkSchema);
module.exports={CodeChunk};