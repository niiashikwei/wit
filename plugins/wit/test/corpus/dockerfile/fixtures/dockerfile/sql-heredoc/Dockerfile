FROM postgres:16-alpine AS seed
COPY <<SQL /docker-entrypoint-initdb.d/init.sql
CREATE TABLE users (id serial primary key);
SELECT id
FROM users AS u;
SQL
FROM seed AS seeded-test
