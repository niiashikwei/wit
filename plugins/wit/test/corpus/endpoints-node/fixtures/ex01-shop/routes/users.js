const express = require('express');
const router = express.Router();
const users = require('../controllers/users');
const { requireAuth } = require('../middleware/auth');

router.get('/', users.list);
router.post('/', requireAuth, users.create);
router.get('/:id', users.show);
router.put('/:id', requireAuth, users.update);
router.delete('/:id', requireAuth, users.remove);
router.get('/:id/orders', requireAuth, users.orders);

/*
router.get('/:id/avatar', users.avatar);
*/

module.exports = router;
