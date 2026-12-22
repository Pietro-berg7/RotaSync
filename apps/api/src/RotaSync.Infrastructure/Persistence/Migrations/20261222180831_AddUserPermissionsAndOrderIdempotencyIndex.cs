using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RotaSync.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddUserPermissionsAndOrderIdempotencyIndex : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "ux_orders_seller_client_request",
                table: "orders");

            migrationBuilder.AddColumn<string>(
                name: "Permissions",
                table: "users",
                type: "jsonb",
                nullable: true);

            migrationBuilder.Sql(
                """
                UPDATE users
                SET "Permissions" = CASE
                    WHEN "Role" = 'Admin' THEN '{"orders":{"read":true,"create":true,"update":true,"delete":true},"products":{"read":true,"create":true,"update":true,"delete":true},"customers":{"read":true,"create":true,"update":true,"delete":true}}'
                    ELSE '{"orders":{"read":true,"create":true,"update":false,"delete":false},"products":{"read":true,"create":false,"update":false,"delete":false},"customers":{"read":true,"create":false,"update":false,"delete":false}}'
                END::jsonb
                WHERE "Permissions" IS NULL;
                """);

            migrationBuilder.AlterColumn<string>(
                name: "Permissions",
                table: "users",
                type: "jsonb",
                nullable: false,
                oldClrType: typeof(string),
                oldType: "jsonb",
                oldNullable: true);

            migrationBuilder.CreateIndex(
                name: "ux_orders_seller_client_request",
                table: "orders",
                columns: new[] { "SellerId", "ClientRequestId" },
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "ux_orders_seller_client_request",
                table: "orders");

            migrationBuilder.DropColumn(
                name: "Permissions",
                table: "users");

            migrationBuilder.CreateIndex(
                name: "ux_orders_seller_client_request",
                table: "orders",
                columns: new[] { "SellerId", "ClientRequestId" },
                unique: true,
                filter: "\"IsDeleted\" = false");
        }
    }
}
