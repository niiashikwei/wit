using System;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Intl.Migrations;

[DbContext(typeof(IntlContext))]
[Migration("20240620000000_Intl")]
public partial class Intl : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.CreateTable(
            name: "Müşteriler",
            columns: table => new
            {
                Kimlik = table.Column<int>(type: "int", nullable: false),
                Ad = table.Column<string>(type: "nvarchar(80)", nullable: false, comment: "token=sk_live_PLANTED_SECRET_1"),
                Eposta = table.Column<string>(name: "E-posta", type: "nvarchar(254)", nullable: true, defaultValue: "admin:hunter2@example.com")
            },
            constraints: table => table.PrimaryKey("PK_Müşteriler", x => x.Kimlik),
            comment: "password=PLANTED_SECRET_2");

        migrationBuilder.CreateTable(
            name: "顧客",
            columns: table => new
            {
                番号 = table.Column<int>(type: "int", nullable: false),
                名前 = table.Column<string>(type: "nvarchar(100)", nullable: false)
            },
            constraints: table => table.PrimaryKey("PK_顧客", x => x.番号));

        migrationBuilder.CreateTable(
            name: "\u00C9tudiants",
            columns: table => new
            {
                Id = table.Column<int>(type: "int", nullable: false),
                Nom = table.Column<string>(name: "Nom\u0020complet", type: "nvarchar(100)", nullable: false)
            },
            constraints: table => table.PrimaryKey("PK_Etudiants", x => x.Id));

        migrationBuilder.CreateTable(
            name: "__proto__",
            columns: table => new
            {
                constructor = table.Column<int>(type: "int", nullable: false),
                toString = table.Column<string>(type: "nvarchar(10)", nullable: true),
                hasOwnProperty = table.Column<bool>(type: "bit", nullable: false, defaultValueSql: "'PLANTED_SECRET_3'")
            },
            constraints: table =>
            {
                table.PrimaryKey("PK___proto__", x => x.constructor);
                table.ForeignKey(name: "FK_proto_Musteri", column: x => x.constructor, principalTable: "Müşteriler", principalColumn: "Kimlik");
            });

        migrationBuilder.Sql("CREATE LOGIN app_reader WITH PASSWORD = 'PLANTED_SECRET_4'");
        migrationBuilder.AddColumn<string>(
            name: "Şehir",
            table: "Müşteriler",
            type: "nvarchar(60)",
            nullable: true,
            computedColumnSql: "'PLANTED_SECRET_5'");
        migrationBuilder.RenameColumn(name: "名前", table: "顧客", newName: "氏名");
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropTable(name: "__proto__");
        migrationBuilder.DropTable(name: "\u00C9tudiants");
        migrationBuilder.DropTable(name: "顧客");
        migrationBuilder.DropTable(name: "Müşteriler");
    }
}
