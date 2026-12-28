CREATE TABLE Inventory.Warehouses (
    WarehouseId int IDENTITY PRIMARY KEY,
    Code varchar(10) NOT NULL UNIQUE,
    City nvarchar(100)
);
CREATE TABLE Inventory.Stock (
    WarehouseId int NOT NULL FOREIGN KEY REFERENCES Inventory.Warehouses(WarehouseId),
    Sku varchar(32) NOT NULL,
    Quantity int NOT NULL DEFAULT 0,
    Total AS (Quantity * 2),
    INDEX IX_Stock_Sku NONCLUSTERED (Sku),
    PRIMARY KEY (WarehouseId, Sku)
);
CREATE CLUSTERED INDEX CIX_Warehouses_City ON Inventory.Warehouses (City);
DROP INDEX IX_Stock_Sku ON Inventory.Stock;
DROP TABLE IF EXISTS Inventory.Legacy;
DROP TABLE dbo.Temp_Import, dbo.Temp_Export;
