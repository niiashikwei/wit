IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE Name = N'Phone' AND Object_ID = Object_ID(N'dbo.Customers'))
BEGIN
    ALTER TABLE dbo.Customers ADD Phone NVARCHAR(32) NULL;
END
GO
ALTER TABLE [dbo].[Customers] ADD [Country] CHAR(2) NULL, [Region] NVARCHAR(64) NULL
GO
ALTER TABLE dbo.Customers ADD CONSTRAINT DF_Customers_Country DEFAULT ('US') FOR Country
GO
ALTER TABLE dbo.Orders DROP COLUMN Notes
GO
ALTER TABLE dbo.Orders ALTER COLUMN Total DECIMAL(19, 4) NOT NULL
GO
EXEC sp_rename 'dbo.Customers.DisplayName', 'FullName', 'COLUMN';
GO
EXEC sys.sp_rename @objname = N'dbo.Orders', @newname = N'SalesOrders';
GO
ALTER TABLE dbo.SalesOrders ADD ShippedAt DATETIME2 NULL
ALTER TABLE dbo.SalesOrders ADD CONSTRAINT FK_SalesOrders_Customers2 FOREIGN KEY (CustomerId) REFERENCES dbo.Customers(CustomerId)
GO
