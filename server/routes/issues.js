const express=require('express');
const issueRoutes=express.Router();
const {getIssue,explainIssue}=require('../controllers/issuesController');
issueRoutes.get('/:id',getIssue);
issueRoutes.post('/explain',explainIssue);
module.exports=issueRoutes;