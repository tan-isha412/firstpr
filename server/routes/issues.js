const express=require('express');
const issueRoutes=express.Router();
const requireLogin=require('../middleware/requireAuth.js');
const { aiLimiter } = require('../middleware/security.js');
const { validate, schemas } = require('../middleware/validate.js');
const {getIssue,explainIssue,getFeed}=require('../controllers/issuesController');
issueRoutes.post('/explain',requireLogin,aiLimiter,validate({ body: schemas.explain }),explainIssue);
// Browsing and reading need no account. New AI work does (above).
issueRoutes.get('/feed', validate({ query: schemas.feed }), getFeed);   // ← must come before /:id
issueRoutes.get('/:id', validate({ params: schemas.idParam }), getIssue);   // a saved explanation
module.exports=issueRoutes;
