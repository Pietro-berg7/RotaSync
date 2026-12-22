using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using RotaSync.Domain.Customers.Entities;
using RotaSync.Domain.Orders.Entities;
using RotaSync.Domain.Users.Entities;

namespace RotaSync.Infrastructure.Persistence.Configurations.Orders;

public sealed class OrderConfiguration : IEntityTypeConfiguration<Order>
{
    public void Configure(EntityTypeBuilder<Order> builder)
    {
        builder.ToTable("orders");

        builder.HasKey(order => order.Id);

        builder.Property(order => order.Number)
            .IsRequired();

        builder.HasIndex(order => order.Number)
            .IsUnique()
            .HasDatabaseName("ux_orders_number");

        builder.Property(order => order.ClientRequestId)
            .IsRequired();

        builder.HasIndex(order => new { order.SellerId, order.ClientRequestId })
            .IsUnique()
            .HasDatabaseName("ux_orders_seller_client_request")
            .HasFilter("\"IsDeleted\" = false");

        builder.Property(order => order.CustomerId)
            .IsRequired();

        builder.HasOne<Customer>()
            .WithMany()
            .HasForeignKey(order => order.CustomerId)
            .OnDelete(DeleteBehavior.Restrict);

        builder.Property(order => order.SellerId)
            .IsRequired();

        builder.HasOne<User>()
            .WithMany()
            .HasForeignKey(order => order.SellerId)
            .OnDelete(DeleteBehavior.Restrict);

        builder.Property(order => order.Status)
            .HasConversion<string>()
            .IsRequired()
            .HasMaxLength(20);

        builder.Property(order => order.Notes)
            .HasMaxLength(500);

        builder.Property(order => order.Total)
            .IsRequired()
            .HasColumnType("numeric(12,2)");

        builder.Property(order => order.CreatedAtDevice)
            .IsRequired();

        builder.Property(order => order.SyncedAt)
            .IsRequired();

        builder.Property(order => order.Version)
            .HasColumnName("xmin")
            .HasColumnType("xid")
            .IsRowVersion()
            .ValueGeneratedOnAddOrUpdate();

        builder.HasMany(order => order.Items)
            .WithOne()
            .HasForeignKey(item => item.OrderId)
            .OnDelete(DeleteBehavior.Cascade);
    }
}
