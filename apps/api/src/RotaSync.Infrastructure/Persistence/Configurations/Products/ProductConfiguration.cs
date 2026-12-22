using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using RotaSync.Domain.Products.Entities;

namespace RotaSync.Infrastructure.Persistence.Configurations.Products;

public sealed class ProductConfiguration : IEntityTypeConfiguration<Product>
{
    public void Configure(EntityTypeBuilder<Product> builder)
    {
        builder.ToTable("products");

        builder.HasKey(product => product.Id);

        builder.Property(product => product.Sku)
            .IsRequired()
            .HasMaxLength(40);

        builder.Property(product => product.Name)
            .IsRequired()
            .HasMaxLength(150);

        builder.Property(product => product.Price)
            .IsRequired()
            .HasPrecision(12, 2);

        builder.Property(product => product.StockQty)
            .IsRequired();

        builder.Property(product => product.IsActive)
            .IsRequired()
            .HasDefaultValue(true);

        builder.Property(product => product.Version)
            .HasColumnName("xmin")
            .HasColumnType("xid")
            .IsRowVersion()
            .ValueGeneratedOnAddOrUpdate();

        builder.HasIndex(product => product.Sku)
            .IsUnique()
            .HasDatabaseName("ux_products_sku_active")
            .HasFilter("\"IsDeleted\" = false");
    }
}
