const { Router } = require('express');
const products = require('../controllers/products');

const router = Router();

router
  .route('/')
  .get(products.list)
  .post(products.create);

router
  .route('/:sku')
  .get(products.show)
  .patch(products.update)
  .delete(products.remove);

router.get('/:sku/reviews', products.reviews);
router.head('/:sku', products.exists);

const cache = new Map();
function cached(key) {
  return cache.get(key);
}

module.exports = router;
module.exports.cached = cached;
