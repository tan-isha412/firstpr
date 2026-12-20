const express=require('express');
const issueRoutes=express.Router();
const requireLogin=require('../middleware/requireAuth.js');
const { aiLimiter } = require('../middleware/security.js');
const { validate, schemas } = require('../middleware/validate.js');
const {getIssue,explainIssue,getFeed}=require('../controllers/issuesController');
issueRoutes.post('/explain',requireLogin,aiLimiter,validate({ body: schemas.explain }),explainIssue);
issueRoutes.get('/feed', validate({ query: schemas.feed }), getFeed);   // ← must come before /:id
issueRoutes.get('/:id', validate({ params: schemas.idParam }), getIssue);
module.exports=issueRoutes;
