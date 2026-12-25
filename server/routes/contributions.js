const express=require('express');
const router=express.Router();
const requireLogin=require('../middleware/requireAuth.js');
const { aiLimiter, fileSearchLimiter, issueCheckLimiter } = require('../middleware/security.js');
const { validate, schemas } = require('../middleware/validate.js');
const {getContributions,updateContribution,createContribution,deleteContribution,getHint,fetchContribution,syncContribution, syncContributions, getSavedFiles, searchFiles, checkContribution}=require('../controllers/contributionController.js');
const { askAboutIssue, clearChat } = require('../controllers/chatController.js');
const id = validate({ params: schemas.idParam });

router.use(requireLogin);
router.route('/')
    .get(validate({ query: schemas.listContributions }), getContributions)
    .post(validate({ body: schemas.saveIssue }), createContribution);
router.post('/sync',syncContributions);
router.route('/:id')
    .get(id, fetchContribution)
    .patch(id, validate({ body: schemas.updateStatus }), updateContribution)
    .delete(id, deleteContribution);
router.post('/:id/hint', id, aiLimiter, getHint);
router.post('/:id/sync', id, syncContribution);
router.get('/:id/check', id, issueCheckLimiter, checkContribution);
router.get('/:id/files', id, getSavedFiles, fileSearchLimiter, searchFiles);   // saved answer first: only a new search counts
router.post('/:id/chat', id, aiLimiter, validate({ body: schemas.chat }), askAboutIssue);   // Day 17: streams the answer
router.delete('/:id/chat', id, clearChat);
module.exports=router;
