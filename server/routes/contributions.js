const express=require('express');
const router=express.Router();
const requireLogin=require('../middleware/requireAuth.js')
const {rateLimiter}=require('../middleware/rateLimiter.js');
router.use(requireLogin);
const {getContributions,updateContribution,createContribution,deleteContribution,getHint,fetchContribution,syncContribution, syncContributions}=require('../controllers/contributionController.js');
router.route('/').get(getContributions).post(createContribution);
router.post('/sync',syncContributions);
router.route('/:id').patch(updateContribution).delete(deleteContribution).get(fetchContribution);
router.post('/:id/hint',rateLimiter,getHint)
router.post('/:id/sync',syncContribution);
module.exports=router;