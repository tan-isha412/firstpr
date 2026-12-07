const express=require('express');
const router=express.Router();
const requireLogin=require('../middleware/requireAuth.js')
const {rateLimiter}=require('../middleware/rateLimiter.js');
router.use(requireLogin);
const {getContributions,updateContribution,createContribution,deleteContribution,getHint}=require('../controllers/contributionController.js');
router.route('/').get(getContributions).post(createContribution);
router.route('/:id').patch(updateContribution).delete(deleteContribution);
router.post('/:id/hint',rateLimiter,getHint)
module.exports=router;