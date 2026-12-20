const express = require('express');
const router = express.Router();
const requireLogin = require('../middleware/requireAuth.js');
const { validate, schemas } = require('../middleware/validate.js');
const { startIndex, getIndexStatus } = require('../controllers/repoController.js');
router.use(requireLogin);
router.post('/index', validate({ body: schemas.repoBody }), startIndex);
router.get('/status', validate({ query: schemas.repoQuery }), getIndexStatus);
module.exports = router;
