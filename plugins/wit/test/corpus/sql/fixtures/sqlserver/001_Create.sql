SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[Customers](
	[CustomerId] [int] IDENTITY(1,1) NOT NULL,
	[Email] [nvarchar](256) NOT NULL,
	[DisplayName] [nvarchar](max) NULL,
	[CreatedUtc] [datetime2](7) NOT NULL CONSTRAINT [DF_Customers_CreatedUtc] DEFAULT (sysutcdatetime()),
	[RowVersion] [rowversion] NOT NULL,
 CONSTRAINT [PK_Customers] PRIMARY KEY CLUSTERED 
(
	[CustomerId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF) ON [PRIMARY]
) ON [PRIMARY] TEXTIMAGE_ON [PRIMARY]
GO
CREATE TABLE dbo.Orders
(
    OrderId INT NOT NULL PRIMARY KEY,
    CustomerId INT NOT NULL,
    Total DECIMAL(18, 2) NOT NULL,
    Notes NVARCHAR(400) NULL,
    PlacedAt DATETIMEOFFSET NOT NULL,
    CONSTRAINT FK_Orders_Customers FOREIGN KEY (CustomerId) REFERENCES dbo.Customers (CustomerId)
)
GO
CREATE NONCLUSTERED INDEX [IX_Orders_CustomerId] ON [dbo].[Orders]
(
	[CustomerId] ASC,
	[PlacedAt] DESC
)
INCLUDE ([Total])
GO
CREATE UNIQUE INDEX UX_Customers_Email ON dbo.Customers (Email)
GO
