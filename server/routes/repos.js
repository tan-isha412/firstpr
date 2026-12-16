const express = require('express');
const router = express.Router();
const requireLogin = require('../middleware/requireAuth.js');
const { startIndex, getIndexStatus } = require('../controllers/repoController.js');
router.use(requireLogin);
router.post('/index', startIndex);
router.get('/status', getIndexStatus);
module.exports = router;