--liquibase formatted sql
--changeset eve:s1 labels:reporting
CREATE TABLE widget_stats (widget_id BIGINT, views INT);
--changeset eve:s2 ignore:true
CREATE TABLE widget_stats_old (widget_id BIGINT);
--changeset eve:s3
/* liquibase rollback
DROP TABLE widget_stats;
*/
ALTER TABLE widget_stats RENAME COLUMN views TO view_count;
