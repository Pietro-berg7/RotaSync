using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using RotaSync.Domain.Orders.Entities;
using RotaSync.Domain.Products.Entities;

namespace RotaSync.Infrastructure.Persistence.Configurations.Orders;

public sealed class OrderItemConfiguration : IEntityTypeConfiguration<OrderItem>
{
    public void Configure(EntityTypeBuilder<OrderItem> builder)
    {
        builder.ToTable("order_items");

        builder.HasKey(item => item.Id);

        builder.Property(item => item.Id)
            .ValueGeneratedNever();

        builder.Property(item => item.OrderId)
            .IsRequired();

        builder.Property(item => item.ProductId)
            .IsRequired();

        builder.HasOne<Product>()
            .WithMany()
            .HasForeignKey(item => item.ProductId)
            .OnDelete(DeleteBehavior.Restrict);

        builder.Property(item => item.Quantity)
            .IsRequired();

        builder.Property(item => item.UnitPrice)
            .IsRequired()
            .HasColumnType("numeric(12,2)");

        builder.Property(item => item.Total)
            .IsRequired()
            .HasColumnType("numeric(12,2)");

        builder.HasIndex(item => new { item.OrderId, item.ProductId })
            .IsUnique()
            .HasDatabaseName("ux_order_items_order_product");
    }
}
