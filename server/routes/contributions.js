const express=require('express');
const router=express.Router();
const {getContributions,updateContribution,createContribution,deleteContribution}=require('../controllers/contributionController.js');
router.route('/').get(getContributions).post(createContribution);
router.route('/:id').patch(updateContribution).delete(deleteContribution);
module.exports=router;