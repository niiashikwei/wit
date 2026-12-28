-- liquibase formatted sql

-- changeset lee:tax-1
CREATE TABLE billing.tax_rates (
  code varchar(8) PRIMARY KEY,
  rate numeric(5,4) NOT NULL,
  valid_from date
);

-- changeset lee:tax-2 context:test
INSERT INTO billing.tax_rates (code, rate) VALUES ('TEST', 0.1);
CREATE TABLE billing.tax_fixtures (id int);

-- changeset lee:tax-3
ALTER TABLE billing.invoices ADD tax_code varchar(8) REFERENCES billing.tax_rates (code);
-- rollback ALTER TABLE billing.invoices DROP COLUMN tax_code;
