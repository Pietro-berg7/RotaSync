using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using RotaSync.Domain.Customers.Entities;

namespace RotaSync.Infrastructure.Persistence.Configurations.Customers;

public sealed class CustomerConfiguration : IEntityTypeConfiguration<Customer>
{
    public void Configure(EntityTypeBuilder<Customer> builder)
    {
        builder.ToTable("customers");

        builder.HasKey(customer => customer.Id);

        builder.Property(customer => customer.Name)
            .IsRequired()
            .HasMaxLength(150);

        builder.Property(customer => customer.Document)
            .IsRequired()
            .HasMaxLength(14);

        builder.Property(customer => customer.Email)
            .HasMaxLength(160);

        builder.Property(customer => customer.Phone)
            .HasMaxLength(30);

        builder.Property(customer => customer.City)
            .HasMaxLength(100);

        builder.Property(customer => customer.State)
            .HasMaxLength(2);

        builder.HasIndex(customer => customer.Document)
            .IsUnique()
            .HasDatabaseName("ux_customers_document_active")
            .HasFilter("\"IsDeleted\" = false");
    }
}
