using RotaSync.Domain.Common.Entities;
using RotaSync.Domain.Common.Exceptions;
using RotaSync.Domain.Users.Enums;
using RotaSync.Domain.Users.ValueObjects;

namespace RotaSync.Domain.Users.Entities;

public class User : SoftDeletableEntity
{
    public string Name { get; private set; } = string.Empty;
    public string Email { get; private set; } = string.Empty;
    public string PasswordHash { get; private set; } = string.Empty;
    public UserRole Role { get; private set; }
    public bool IsActive { get; private set; } = true;
    public UserPermissions Permissions { get; private set; } = UserPermissions.DefaultSeller();

    private User() { }

    public static User Create(string name, string email, string passwordHash, UserRole role)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(name);
        ArgumentException.ThrowIfNullOrWhiteSpace(email);
        ArgumentException.ThrowIfNullOrWhiteSpace(passwordHash);

        return new User
        {
            Name = name.Trim(),
            Email = NormalizeEmail(email),
            PasswordHash = passwordHash,
            Role = role,
            IsActive = true,
            Permissions = role == UserRole.Admin
                ? UserPermissions.FullAccess()
                : UserPermissions.DefaultSeller()
        };
    }

    public static string NormalizeEmail(string email)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(email);
        return email.Trim().ToLowerInvariant();
    }

    public void UpdateProfile(string name, string email, bool isActive)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(name);
        ArgumentException.ThrowIfNullOrWhiteSpace(email);

        Name = name.Trim();
        Email = NormalizeEmail(email);
        IsActive = isActive;
    }

    public void UpdatePasswordHash(string passwordHash)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(passwordHash);
        PasswordHash = passwordHash;
    }

    public void Deactivate()
    {
        IsActive = false;
    }

    public void Activate()
    {
        IsActive = true;
    }

    public void UpdatePermissions(UserPermissions permissions)
    {
        ArgumentNullException.ThrowIfNull(permissions);
        permissions.ValidateDependencies();

        if (Role == UserRole.Admin)
        {
            throw new DomainException("Admin permissions cannot be restricted.");
        }

        Permissions = permissions;
    }
}
