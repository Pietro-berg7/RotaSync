using Microsoft.EntityFrameworkCore;
using RotaSync.Application.Common.Abstractions.Authentication;
using RotaSync.Domain.Users.Entities;
using RotaSync.Domain.Users.Enums;
using RotaSync.Infrastructure.Persistence.Context;

namespace RotaSync.Infrastructure.Persistence.Seeders;

public sealed class UserSeeder
{
    private const string AdminEmail = "admin@rotasync.dev";
    private const string SellerEmail = "seller@rotasync.dev";

    private readonly ApplicationDbContext _dbContext;
    private readonly IPasswordHasher _passwordHasher;

    public UserSeeder(ApplicationDbContext dbContext, IPasswordHasher passwordHasher)
    {
        _dbContext = dbContext;
        _passwordHasher = passwordHasher;
    }

    public async Task SeedAsync(CancellationToken cancellationToken = default)
    {
        var existingEmails = await _dbContext.Users
            .IgnoreQueryFilters()
            .Where(user => user.Email == AdminEmail || user.Email == SellerEmail)
            .Select(user => user.Email)
            .ToListAsync(cancellationToken);

        var added = false;

        if (!existingEmails.Contains(AdminEmail, StringComparer.OrdinalIgnoreCase))
        {
            var admin = User.Create(
                name: "Administrador RotaSync",
                email: AdminEmail,
                passwordHash: _passwordHasher.Hash("Admin@123"),
                role: UserRole.Admin);

            await _dbContext.Users.AddAsync(admin, cancellationToken);
            added = true;
        }

        if (!existingEmails.Contains(SellerEmail, StringComparer.OrdinalIgnoreCase))
        {
            var seller = User.Create(
                name: "Vendedor RotaSync",
                email: SellerEmail,
                passwordHash: _passwordHasher.Hash("Seller@123"),
                role: UserRole.Seller);

            await _dbContext.Users.AddAsync(seller, cancellationToken);
            added = true;
        }

        if (added)
        {
            await _dbContext.SaveChangesAsync(cancellationToken);
        }
    }
}
