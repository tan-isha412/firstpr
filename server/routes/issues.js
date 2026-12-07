const express=require('express');
const issueRoutes=express.Router();
const {rateLimiter}=require('../middleware/rateLimiter.js');
const {getIssue,explainIssue}=require('../controllers/issuesController');
issueRoutes.get('/:id',getIssue);
issueRoutes.post('/explain',rateLimiter,explainIssue);
module.exports=issueRoutes;