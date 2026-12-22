using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using RotaSync.Domain.Auditing.Entities;

namespace RotaSync.Infrastructure.Persistence.Configurations.Auditing;

public sealed class AuditLogConfiguration : IEntityTypeConfiguration<AuditLog>
{
    public void Configure(EntityTypeBuilder<AuditLog> builder)
    {
        builder.ToTable("audit_logs");

        builder.HasKey(log => log.Id);

        builder.Property(log => log.UserId)
            .IsRequired();

        builder.Property(log => log.Entity)
            .IsRequired()
            .HasMaxLength(60);

        builder.Property(log => log.EntityId)
            .IsRequired();

        builder.Property(log => log.Action)
            .IsRequired()
            .HasMaxLength(40);

        builder.Property(log => log.Before)
            .IsRequired()
            .HasColumnType("jsonb");

        builder.Property(log => log.After)
            .IsRequired()
            .HasColumnType("jsonb");

        builder.Property(log => log.CreatedAt)
            .IsRequired();

        builder.HasIndex(log => new { log.Entity, log.EntityId, log.CreatedAt })
            .HasDatabaseName("ix_audit_logs_entity_entity_id_created_at");
    }
}
