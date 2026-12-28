DELIMITER //
CREATE PROCEDURE archive_orders()
BEGIN
  CREATE TABLE IF NOT EXISTS orders_archive LIKE orders;
  INSERT INTO orders_archive SELECT * FROM orders WHERE status = 'shipped';
  ALTER TABLE orders_archive ADD COLUMN archived_at DATETIME;
  IF (SELECT COUNT(*) FROM orders) > 1000 THEN
    DROP TABLE IF EXISTS orders_tmp;
  END IF;
END //

CREATE DEFINER=`admin`@`%` FUNCTION order_count() RETURNS INT DETERMINISTIC
BEGIN
  DECLARE n INT;
  SELECT COUNT(*) INTO n FROM orders;
  RETURN n;
END //

CREATE TRIGGER users_bi BEFORE INSERT ON users FOR EACH ROW
BEGIN
  SET NEW.email = LOWER(NEW.email);
END //
DELIMITER ;

CREATE EVENT purge_sessions ON SCHEDULE EVERY 1 DAY DO DELETE FROM sessions WHERE expires_at < NOW();
