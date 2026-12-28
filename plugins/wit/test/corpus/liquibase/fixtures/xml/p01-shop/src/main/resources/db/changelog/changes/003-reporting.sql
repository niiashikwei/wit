--liquibase formatted sql

--changeset ana:003-1
CREATE TABLE daily_sales (
    sale_date DATE NOT NULL,
    store_id INT NOT NULL,
    revenue_cents BIGINT,
    PRIMARY KEY (sale_date, store_id)
);
--rollback DROP TABLE daily_sales;

--changeset ana:003-2
CREATE INDEX idx_daily_sales_store ON daily_sales (store_id);
ALTER TABLE daily_sales ADD COLUMN refunds_cents BIGINT;
--rollback ALTER TABLE daily_sales DROP COLUMN refunds_cents;

--changeset ana:003-3
--comment: a view over the sales, which is no table
CREATE VIEW v_sales_by_store AS SELECT store_id, SUM(revenue_cents) AS revenue FROM daily_sales GROUP BY store_id;
--rollback DROP VIEW v_sales_by_store;
