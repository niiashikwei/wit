--liquibase formatted sql

--changeset noor:prices-1
CREATE TABLE price_history (
  id BIGINT PRIMARY KEY,
  product_id BIGINT NOT NULL REFERENCES products (id),
  price_cents INT NOT NULL,
  valid_from TIMESTAMP NOT NULL
);
--rollback DROP TABLE price_history;

--changeset noor:prices-2
--precondition-sql-check expectedResult:0 SELECT COUNT(*) FROM information_schema.tables WHERE table_name = 'price_history_old'
CREATE INDEX ix_price_history_product ON price_history (product_id, valid_from);
