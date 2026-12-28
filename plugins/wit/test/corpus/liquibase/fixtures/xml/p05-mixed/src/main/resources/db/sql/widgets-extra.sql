ALTER TABLE widgets ADD COLUMN sku VARCHAR(32);
CREATE UNIQUE INDEX ux_widgets_sku ON widgets (sku);
