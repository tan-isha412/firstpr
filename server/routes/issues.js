const express=require('express');
const issueRoutes=express.Router();
const requireLogin=require('../middleware/requireAuth.js');
const { optionalLogin } = requireLogin;
const { aiLimiter } = require('../middleware/security.js');
const { validate, schemas } = require('../middleware/validate.js');
const {getIssue,explainIssue,getFeed}=require('../controllers/issuesController');
issueRoutes.post('/explain',requireLogin,aiLimiter,validate({ body: schemas.explain }),explainIssue);
issueRoutes.get('/feed', optionalLogin, validate({ query: schemas.feed }), getFeed);   // ← must come before /:id; signed out = 3-issue preview
issueRoutes.get('/:id', requireLogin, validate({ params: schemas.idParam }), getIssue);   // saved explanations are for signed-in users
module.exports=issueRoutes;
