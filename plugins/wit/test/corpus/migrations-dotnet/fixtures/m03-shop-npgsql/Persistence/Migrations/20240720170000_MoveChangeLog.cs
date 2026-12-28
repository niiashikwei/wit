using System;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace Shop.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class MoveChangeLog : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.RenameTable(
                name: "change_log",
                schema: "audit",
                newName: "audit_entries",
                newSchema: "shop");

            migrationBuilder.RenameColumn(
                name: "changed_by",
                schema: "shop",
                table: "audit_entries",
                newName: "actor");

            migrationBuilder.DropColumn(
                name: "display_name",
                schema: "shop",
                table: "customers");

            migrationBuilder.AddColumn<string>(
                name: "given_name",
                schema: "shop",
                table: "customers",
                type: "character varying(256)",
                maxLength: 256,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "family_name",
                schema: "shop",
                table: "customers",
                type: "character varying(256)",
                maxLength: 256,
                nullable: true);

            migrationBuilder.DropSchema(
                name: "audit");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "family_name",
                schema: "shop",
                table: "customers");

            migrationBuilder.DropColumn(
                name: "given_name",
                schema: "shop",
                table: "customers");

            migrationBuilder.AddColumn<string>(
                name: "display_name",
                schema: "shop",
                table: "customers",
                type: "text",
                nullable: true);

            migrationBuilder.RenameColumn(
                name: "actor",
                schema: "shop",
                table: "audit_entries",
                newName: "changed_by");

            migrationBuilder.RenameTable(
                name: "audit_entries",
                schema: "shop",
                newName: "change_log",
                newSchema: "audit");
        }
    }
}
