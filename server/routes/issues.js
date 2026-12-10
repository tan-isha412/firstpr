const express=require('express');
const issueRoutes=express.Router();
const {rateLimiter}=require('../middleware/rateLimiter.js');
const {getIssue,explainIssue,getFeed}=require('../controllers/issuesController');
issueRoutes.post('/explain',rateLimiter,explainIssue);
issueRoutes.get('/feed', getFeed);   // ← must come first
issueRoutes.get('/:id', getIssue);
module.exports=issueRoutes;