using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using RotaSync.Domain.Common.Exceptions;
using RotaSync.Domain.Customers.Entities;
using RotaSync.Domain.Products.Entities;
using RotaSync.Infrastructure.Authentication.Passwords;
using RotaSync.Infrastructure.IntegrationTests.Fixtures;
using RotaSync.Infrastructure.Persistence.Context;
using RotaSync.Infrastructure.Persistence.Interceptors;
using RotaSync.Infrastructure.Persistence.Repositories;
using RotaSync.Infrastructure.Persistence.Seeders;
using RotaSync.Infrastructure.Persistence.Transactions;

namespace RotaSync.Infrastructure.IntegrationTests.Persistence;

public class CatalogRepositoryAndSeedTests : IClassFixture<PostgresContainerFixture>
{
    private readonly PostgresContainerFixture _fixture;

    public CatalogRepositoryAndSeedTests(PostgresContainerFixture fixture)
    {
        _fixture = fixture;
    }

    private ApplicationDbContext CreateDbContext()
    {
        var options = new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseNpgsql(_fixture.ConnectionString)
            .AddInterceptors(new AuditableEntityInterceptor())
            .Options;

        return new ApplicationDbContext(options);
    }

    [Fact]
    public async Task DatabaseSeeder_ShouldSeed30CustomersAnd40ProductsIdempotently()
    {
        await using var dbContext = CreateDbContext();
        await dbContext.Database.EnsureCreatedAsync();

        await dbContext.Orders.IgnoreQueryFilters().ExecuteDeleteAsync();
        await dbContext.Customers.IgnoreQueryFilters().ExecuteDeleteAsync();
        await dbContext.Products.IgnoreQueryFilters().ExecuteDeleteAsync();

        var seeder = new DatabaseSeeder(
            new UserSeeder(dbContext, new PasswordHasher()),
            new CatalogSeeder(dbContext),
            new OrderSeeder(dbContext, TimeProvider.System));

        await seeder.SeedAsync();
        await seeder.SeedAsync();

        var customers = await dbContext.Customers.IgnoreQueryFilters().ToListAsync();
        var products = await dbContext.Products.IgnoreQueryFilters().ToListAsync();

        customers.Should().HaveCount(30);
        products.Should().HaveCount(40);
        products.Count(p => p.IsActive).Should().Be(38);
        products.Count(p => !p.IsActive).Should().Be(2);
    }

    [Fact]
    public async Task CustomerDocumentUniqueIndex_ShouldThrowConflictOnActiveDuplicate_AndAllowReinsertAfterSoftDelete()
    {
        // Valid CPF generated via mod 11: 52998224725
        const string document = "52998224725";

        await using (var setupDb = CreateDbContext())
        {
            await setupDb.Database.EnsureCreatedAsync();

            var first = Customer.Create("Cliente Original", document, "orig@rotasync.dev", "(11) 90000-0001", "São Paulo", "SP");
            await setupDb.Customers.AddAsync(first);
            await setupDb.SaveChangesAsync();
        }

        await using (var duplicateDb = CreateDbContext())
        {
            var unitOfWork = new UnitOfWork(duplicateDb);
            var duplicate = Customer.Create("Cliente Duplicado", document, "dup@rotasync.dev", "(11) 90000-0002", "São Paulo", "SP");
            await duplicateDb.Customers.AddAsync(duplicate);

            var act = () => unitOfWork.SaveChangesAsync();
            await act.Should().ThrowAsync<ConflictException>();
        }

        await using (var deleteDb = CreateDbContext())
        {
            var existing = await deleteDb.Customers.SingleAsync(c => c.Document == document);
            existing.MarkAsDeleted(DateTime.UtcNow);
            await deleteDb.SaveChangesAsync();
        }

        await using (var reinsertDb = CreateDbContext())
        {
            var reinserted = Customer.Create("Cliente Recadastrado", document, "new@rotasync.dev", "(11) 90000-0003", "Campinas", "SP");
            await reinsertDb.Customers.AddAsync(reinserted);
            await reinsertDb.SaveChangesAsync();

            var active = await reinsertDb.Customers.Where(c => c.Document == document).ToListAsync();
            active.Should().ContainSingle().Which.Id.Should().Be(reinserted.Id);

            var all = await reinsertDb.Customers.IgnoreQueryFilters().Where(c => c.Document == document).ToListAsync();
            all.Should().HaveCount(2);
        }
    }

    [Fact]
    public async Task ProductSkuUniqueIndex_ShouldThrowConflictOnActiveDuplicate_AndAllowReinsertAfterSoftDelete()
    {
        var sku = $"TEST-{Guid.NewGuid():N}"[..16].ToUpperInvariant();

        await using (var setupDb = CreateDbContext())
        {
            await setupDb.Database.EnsureCreatedAsync();

            var first = Product.Create(sku, "Produto Original", 19.90m, 10, true);
            await setupDb.Products.AddAsync(first);
            await setupDb.SaveChangesAsync();
        }

        await using (var duplicateDb = CreateDbContext())
        {
            var unitOfWork = new UnitOfWork(duplicateDb);
            var duplicate = Product.Create(sku, "Produto Duplicado", 29.90m, 5, true);
            await duplicateDb.Products.AddAsync(duplicate);

            var act = () => unitOfWork.SaveChangesAsync();
            await act.Should().ThrowAsync<ConflictException>();
        }

        await using (var deleteDb = CreateDbContext())
        {
            var existing = await deleteDb.Products.SingleAsync(p => p.Sku == sku);
            existing.MarkAsDeleted(DateTime.UtcNow);
            await deleteDb.SaveChangesAsync();
        }

        await using (var reinsertDb = CreateDbContext())
        {
            var reinserted = Product.Create(sku, "Produto Recadastrado", 39.90m, 20, true);
            await reinsertDb.Products.AddAsync(reinserted);
            await reinsertDb.SaveChangesAsync();

            var active = await reinsertDb.Products.Where(p => p.Sku == sku).ToListAsync();
            active.Should().ContainSingle().Which.Id.Should().Be(reinserted.Id);

            var all = await reinsertDb.Products.IgnoreQueryFilters().Where(p => p.Sku == sku).ToListAsync();
            all.Should().HaveCount(2);
        }
    }

    [Fact]
    public async Task CustomerRepository_GetPagedAsync_ShouldFilterCaseInsensitivelyByNameAndDocument()
    {
        await using var dbContext = CreateDbContext();
        await dbContext.Database.EnsureCreatedAsync();

        // Valid CPFs generated via mod 11
        var docAlpha = "11144477735";
        var docBeta = "98765432100";
        // Letter-only token: GetPagedAsync also matches document digits extracted from the search term.
        var uniqueToken = string.Concat(Guid.NewGuid().ToByteArray().Take(6).Select(b => (char)('a' + (b % 26))));

        var alpha = Customer.Create($"Alfa Comercio {uniqueToken}", docAlpha, null, null, "Curitiba", "PR");
        var beta = Customer.Create($"Beta Distribuidora {uniqueToken}", docBeta, null, null, "Recife", "PE");
        await dbContext.Customers.AddRangeAsync(alpha, beta);
        await dbContext.SaveChangesAsync();

        var repository = new CustomerRepository(dbContext);

        var byName = await repository.GetPagedAsync($"alfa comercio {uniqueToken}".ToUpperInvariant(), page: 1, pageSize: 10);
        byName.TotalCount.Should().Be(1);
        byName.Items.Should().ContainSingle().Which.Id.Should().Be(alpha.Id);

        var byDoc = await repository.GetPagedAsync("987.654.321-00", page: 1, pageSize: 10);
        byDoc.TotalCount.Should().BeGreaterThanOrEqualTo(1);
        byDoc.Items.Should().Contain(c => c.Id == beta.Id);
    }

    [Fact]
    public async Task ProductRepository_GetPagedAsync_ShouldFilterBySearchAndOnlyActive()
    {
        await using var dbContext = CreateDbContext();
        await dbContext.Database.EnsureCreatedAsync();

        var token = Guid.NewGuid().ToString("N")[..6].ToUpperInvariant();
        var activeProduct = Product.Create($"ACT-{token}", $"Item Especial {token} Ativo", 15.00m, 10, true);
        var inactiveProduct = Product.Create($"INA-{token}", $"Item Especial {token} Inativo", 25.00m, 5, false);

        await dbContext.Products.AddRangeAsync(activeProduct, inactiveProduct);
        await dbContext.SaveChangesAsync();

        var repository = new ProductRepository(dbContext);

        var allMatching = await repository.GetPagedAsync($"especial {token.ToLowerInvariant()}", onlyActive: null, page: 1, pageSize: 10);
        allMatching.TotalCount.Should().Be(2);
        allMatching.Items.Should().HaveCount(2);

        var onlyActive = await repository.GetPagedAsync($"especial {token.ToLowerInvariant()}", onlyActive: true, page: 1, pageSize: 10);
        onlyActive.TotalCount.Should().Be(1);
        onlyActive.Items.Should().ContainSingle().Which.Id.Should().Be(activeProduct.Id);

        var bySku = await repository.GetPagedAsync($"ina-{token.ToLowerInvariant()}", onlyActive: null, page: 1, pageSize: 10);
        bySku.TotalCount.Should().Be(1);
        bySku.Items.Should().ContainSingle().Which.Id.Should().Be(inactiveProduct.Id);
    }
}
