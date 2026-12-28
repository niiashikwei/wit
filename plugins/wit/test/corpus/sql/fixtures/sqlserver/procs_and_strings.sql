CREATE PROCEDURE dbo.RebuildReport
AS
BEGIN
    SET NOCOUNT ON;
    CREATE TABLE #Report (CustomerId INT, Total MONEY);
    CREATE TABLE dbo.ReportCache (Id INT);
    ALTER TABLE dbo.Customers ADD TempFlag BIT;
    DROP TABLE dbo.ReportCache;
END
GO
CREATE OR ALTER PROCEDURE dbo.Purge @days int
AS
    DELETE FROM dbo.SalesOrders WHERE PlacedAt < DATEADD(day, -@days, SYSUTCDATETIME());
    CREATE INDEX IX_Nope ON dbo.SalesOrders (PlacedAt);
GO
CREATE FUNCTION dbo.OrderCount (@CustomerId int) RETURNS int
AS
BEGIN
    DECLARE @n int;
    SELECT @n = COUNT(*) FROM dbo.SalesOrders WHERE CustomerId = @CustomerId;
    RETURN @n;
END
GO
CREATE TRIGGER trg_Customers_Audit ON dbo.Customers AFTER UPDATE
AS
BEGIN
    INSERT INTO audit.Events (EventId, Actor, OccurredAt) SELECT 1, SUSER_SNAME(), SYSUTCDATETIME();
END
GO
CREATE VIEW dbo.vActiveCustomers AS SELECT CustomerId, Email FROM dbo.Customers;
GO
CREATE TABLE #Staging (Id INT PRIMARY KEY);
CREATE TABLE ##GlobalStaging (Id INT);
DECLARE @Batch TABLE (Id INT NOT NULL, Name NVARCHAR(50));
SELECT 'CREATE TABLE dbo.X (Id INT)' AS Ddl;
INSERT INTO dbo.Customers (Email) VALUES (N'ALTER TABLE dbo.Customers DROP COLUMN Email');
UPDATE dbo.Customers SET FullName = 'DROP TABLE dbo.Customers' WHERE CustomerId = 1;
DELETE FROM dbo.Customers WHERE Email IS NULL;
EXEC sp_executesql N'CREATE INDEX IX_Dyn ON dbo.Customers (Email)';
EXEC sp_rename N'dbo.Customers.IX_Customers_Email', N'IX_Customers_Email2', N'INDEX';
-- CREATE TABLE dbo.Commented (Id INT);
/* ALTER TABLE dbo.Customers ADD Hidden BIT;
   /* nested */ DROP TABLE dbo.Customers; */
CREATE TYPE dbo.IdList AS TABLE (Id INT NOT NULL);
CREATE SCHEMA reporting;
CREATE SYNONYM dbo.Clients FOR dbo.Customers;
CREATE STATISTICS st_Email ON dbo.Customers (Email);
ALTER TABLE dbo.Customers DROP CONSTRAINT DF_Customers_Country;
ALTER TABLE dbo.Customers NOCHECK CONSTRAINT ALL;
ALTER TABLE dbo.Customers ALTER COLUMN Phone NVARCHAR(64) NULL;
ALTER TABLE dbo.Customers SET (LOCK_ESCALATION = TABLE);
ALTER INDEX IX_Orders_CustomerId ON dbo.SalesOrders REBUILD;
DROP STATISTICS dbo.Customers.st_Email;
DROP VIEW IF EXISTS dbo.vActiveCustomers;
DROP PROCEDURE IF EXISTS dbo.RebuildReport;
DROP TABLE #Staging;
TRUNCATE TABLE dbo.SalesOrders;
