CREATE TABLE Pallets (
    Id int IDENTITY(1,1) PRIMARY KEY,
    BinId int NOT NULL REFERENCES Bins(Id),
    Label nvarchar(32) NOT NULL
);
