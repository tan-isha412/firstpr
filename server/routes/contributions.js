const express=require('express');
const router=express.Router();
const requireLogin=require('../middleware/requireAuth.js')
const {rateLimiter}=require('../middleware/rateLimiter.js');
router.use(requireLogin);
const {getContributions,updateContribution,createContribution,deleteContribution,getHint,fetchContribution,syncContribution, syncContributions, getRelevantFiles}=require('../controllers/contributionController.js');
router.route('/').get(getContributions).post(createContribution);
router.post('/sync',syncContributions);
router.route('/:id').patch(updateContribution).delete(deleteContribution).get(fetchContribution);
router.post('/:id/hint',rateLimiter,getHint)
router.post('/:id/sync',syncContribution);
router.get('/:id/files',getRelevantFiles);
module.exports=router;