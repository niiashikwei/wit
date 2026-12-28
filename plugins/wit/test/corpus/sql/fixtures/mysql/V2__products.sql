# Catalogue tables
CREATE TABLE products (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  sku CHAR(12) NOT NULL,
  title VARCHAR(255) NOT NULL,
  price_cents INT NOT NULL DEFAULT 0,
  description MEDIUMTEXT,
  PRIMARY KEY (id),
  UNIQUE INDEX ux_products_sku (sku),
  FULLTEXT KEY ft_products_text (title, description)
);

CREATE TABLE order_items (
  order_id INT NOT NULL,
  product_id INT UNSIGNED NOT NULL,
  qty SMALLINT NOT NULL DEFAULT 1,
  PRIMARY KEY (order_id, product_id),
  FOREIGN KEY (order_id) REFERENCES orders(id),
  FOREIGN KEY (product_id) REFERENCES products(id)
);

CREATE INDEX idx_items_product USING BTREE ON order_items (product_id);
