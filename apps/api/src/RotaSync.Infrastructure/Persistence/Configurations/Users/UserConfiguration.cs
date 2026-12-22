using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;
using RotaSync.Domain.Users.Entities;
using RotaSync.Domain.Users.ValueObjects;

namespace RotaSync.Infrastructure.Persistence.Configurations.Users;

public sealed class UserConfiguration : IEntityTypeConfiguration<User>
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase
    };

    public void Configure(EntityTypeBuilder<User> builder)
    {
        builder.ToTable("users");

        builder.HasKey(user => user.Id);

        builder.Property(user => user.Name)
            .IsRequired()
            .HasMaxLength(120);

        builder.Property(user => user.Email)
            .IsRequired()
            .HasMaxLength(160);

        builder.Property(user => user.PasswordHash)
            .IsRequired()
            .HasMaxLength(100);

        builder.Property(user => user.Role)
            .HasConversion<string>()
            .IsRequired()
            .HasMaxLength(20);

        builder.Property(user => user.IsActive)
            .IsRequired()
            .HasDefaultValue(true);

        var permissionsConverter = new ValueConverter<UserPermissions, string>(
            v => JsonSerializer.Serialize(v, JsonOptions),
            v => JsonSerializer.Deserialize<UserPermissions>(v, JsonOptions) ?? UserPermissions.DefaultSeller());

        var permissionsComparer = new ValueComparer<UserPermissions>(
            (a, b) => a == b,
            v => v.GetHashCode(),
            v => v);

        builder.Property(user => user.Permissions)
            .HasConversion(permissionsConverter)
            .Metadata.SetValueComparer(permissionsComparer);

        builder.Property(user => user.Permissions)
            .HasColumnType("jsonb")
            .IsRequired();

        builder.HasIndex(user => user.Email)
            .IsUnique()
            .HasDatabaseName("ux_users_email_active")
            .HasFilter("\"IsDeleted\" = false");
    }
}
