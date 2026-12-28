CREATE TABLE IF NOT EXISTS `audit_events` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `actor_id` BIGINT UNSIGNED,
  `payload` JSON,
  PRIMARY KEY (`id`),
  KEY `idx_actor` (`actor_id`),
  CONSTRAINT `fk_audit_actor` FOREIGN KEY (`actor_id`) REFERENCES `users` (`id`)
) ENGINE=InnoDB;
ALTER TABLE `audit_events` ADD UNIQUE KEY `uk_audit` (`actor_id`, `id`);
DROP INDEX idx_items_product ON line_items;
