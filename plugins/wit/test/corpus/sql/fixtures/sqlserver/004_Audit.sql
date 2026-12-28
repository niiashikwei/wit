CREATE TABLE [audit].[Events] (
    [EventId] BIGINT NOT NULL,
    [CustomerId] INT NULL,
    [Actor] SYSNAME NOT NULL,
    [Payload] NVARCHAR(MAX) NULL,
    [At] DATETIME2(3) NOT NULL
);
GO
ALTER TABLE [audit].[Events] ADD CONSTRAINT [FK_Events_Customers] FOREIGN KEY ([CustomerId]) REFERENCES [dbo].[Customers] ([CustomerId]);
GO
EXEC sp_rename N'[audit].[Events].[At]', N'OccurredAt', N'COLUMN';
GO
CREATE INDEX IX_Events_At ON audit.Events (OccurredAt DESC) WITH (ONLINE = ON);
GO
