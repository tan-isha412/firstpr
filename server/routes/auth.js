const express=require('express');
const requireLogin=require('../middleware/requireAuth');
const auth=express.Router();
const {githubLogin,githubCallback,getMe,logout}=require('../controllers/authControllers');
auth.get('/github',githubLogin);
auth.get('/github/callback',githubCallback);
auth.get('/me', requireLogin, getMe);
auth.post('/logout', logout);
module.exports=auth;