using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using RotaSync.Api.IntegrationTests.Fixtures;
using RotaSync.Application.Common.Models;
using RotaSync.Application.Features.Auth.DTOs;
using RotaSync.Application.Features.Customers.DTOs;
using RotaSync.Infrastructure.Persistence.Context;
using RotaSync.Infrastructure.Persistence.Seeders;

namespace RotaSync.Api.IntegrationTests.Customers;

public sealed class CustomersEndpointsTests : IClassFixture<PostgresContainerFixture>
{
    private static int _documentSeed = 100_000;

    private readonly PostgresContainerFixture _postgres;

    public CustomersEndpointsTests(PostgresContainerFixture postgres)
    {
        _postgres = postgres;
    }

    [Fact]
    public async Task Admin_ShouldPerformFullCrud_AndPersistSoftDeleteInDatabase()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminToken = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");

        var rawCpf = GenerateValidCpf();
        var maskedCpf = FormatCpf(rawCpf);

        var createResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Post,
            "/api/customers",
            adminToken,
            new
            {
                name = "Mercado Horizonte Ltda",
                document = maskedCpf,
                email = "contato@horizonte.test",
                phone = "(11) 99999-1111",
                city = "São Paulo",
                state = "sp"
            });

        createResponse.StatusCode.Should().Be(HttpStatusCode.Created);
        createResponse.Headers.Location.Should().NotBeNull();

        var created = (await createResponse.Content.ReadFromJsonAsync<CustomerDto>())!;
        created.Id.Should().NotBeEmpty();
        created.Name.Should().Be("Mercado Horizonte Ltda");
        created.Document.Should().Be(rawCpf);
        created.Email.Should().Be("contato@horizonte.test");
        created.Phone.Should().Be("(11) 99999-1111");
        created.City.Should().Be("São Paulo");
        created.State.Should().Be("SP");

        var getByIdResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Get,
            $"/api/customers/{created.Id}",
            adminToken);
        getByIdResponse.StatusCode.Should().Be(HttpStatusCode.OK);
        var fetched = (await getByIdResponse.Content.ReadFromJsonAsync<CustomerDto>())!;
        fetched.Id.Should().Be(created.Id);
        fetched.Document.Should().Be(rawCpf);

        var updatedCnpj = GenerateValidCnpj();
        var updateResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Put,
            $"/api/customers/{created.Id}",
            adminToken,
            new
            {
                name = "Mercado Horizonte Matriz",
                document = FormatCnpj(updatedCnpj),
                email = "matriz@horizonte.test",
                phone = "(21) 98888-2222",
                city = "Rio de Janeiro",
                state = "rj"
            });

        updateResponse.StatusCode.Should().Be(HttpStatusCode.OK);
        var updated = (await updateResponse.Content.ReadFromJsonAsync<CustomerDto>())!;
        updated.Name.Should().Be("Mercado Horizonte Matriz");
        updated.Document.Should().Be(updatedCnpj);
        updated.State.Should().Be("RJ");

        var deleteResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Delete,
            $"/api/customers/{created.Id}",
            adminToken);
        deleteResponse.StatusCode.Should().Be(HttpStatusCode.NoContent);

        var getAfterDelete = await SendAuthorizedAsync(
            client,
            HttpMethod.Get,
            $"/api/customers/{created.Id}",
            adminToken);
        getAfterDelete.StatusCode.Should().Be(HttpStatusCode.NotFound);

        using var scope = factory.Services.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var persisted = await dbContext.Customers
            .IgnoreQueryFilters()
            .AsNoTracking()
            .SingleOrDefaultAsync(c => c.Id == created.Id);

        persisted.Should().NotBeNull();
        persisted!.IsDeleted.Should().BeTrue();
    }

    [Fact]
    public async Task Seller_ShouldReadCustomers_AndReceiveForbiddenOnWrite()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminToken = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");
        var sellerToken = await LoginAsync(client, "seller@rotasync.dev", "Seller@123");

        var created = await CreateCustomerAsync(client, adminToken, "Cliente Leitura Vendedor", GenerateValidCpf());

        var listResponse = await SendAuthorizedAsync(client, HttpMethod.Get, "/api/customers?page=1&pageSize=10", sellerToken);
        listResponse.StatusCode.Should().Be(HttpStatusCode.OK);

        var getByIdResponse = await SendAuthorizedAsync(client, HttpMethod.Get, $"/api/customers/{created.Id}", sellerToken);
        getByIdResponse.StatusCode.Should().Be(HttpStatusCode.OK);

        var postResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Post,
            "/api/customers",
            sellerToken,
            new
            {
                name = "Bloqueado",
                document = GenerateValidCpf(),
                email = "bloqueado@test.local",
                phone = "11999990000",
                city = "Curitiba",
                state = "PR"
            });
        postResponse.StatusCode.Should().Be(HttpStatusCode.Forbidden);

        var putResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Put,
            $"/api/customers/{created.Id}",
            sellerToken,
            new
            {
                name = "Tentativa Alteracao",
                document = created.Document,
                email = "alteracao@test.local",
                phone = "11999990000",
                city = "Curitiba",
                state = "PR"
            });
        putResponse.StatusCode.Should().Be(HttpStatusCode.Forbidden);

        var deleteResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Delete,
            $"/api/customers/{created.Id}",
            sellerToken);
        deleteResponse.StatusCode.Should().Be(HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task Create_ShouldAcceptValidMaskedAndUnmaskedCpfAndCnpj_AndNormalizeDigits()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminToken = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");

        var cpf1 = GenerateValidCpf();
        var cpf2 = GenerateValidCpf();
        var cnpj1 = GenerateValidCnpj();
        var cnpj2 = GenerateValidCnpj();

        var createdCpfMasked = await CreateCustomerAsync(client, adminToken, "CPF Mascarado", FormatCpf(cpf1));
        var createdCpfRaw = await CreateCustomerAsync(client, adminToken, "CPF Limpo", cpf2);
        var createdCnpjMasked = await CreateCustomerAsync(client, adminToken, "CNPJ Mascarado", FormatCnpj(cnpj1));
        var createdCnpjRaw = await CreateCustomerAsync(client, adminToken, "CNPJ Limpo", cnpj2);

        createdCpfMasked.Document.Should().Be(cpf1);
        createdCpfRaw.Document.Should().Be(cpf2);
        createdCnpjMasked.Document.Should().Be(cnpj1);
        createdCnpjRaw.Document.Should().Be(cnpj2);
    }

    [Fact]
    public async Task Create_WithInvalidDocumentStateEmailOrLimits_ShouldReturnBadRequestProblemDetails()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminToken = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");

        var validCpf = GenerateValidCpf();
        var invalidCpf = validCpf[..10] + ((validCpf[10] - '0' + 1) % 10);
        var validCnpj = GenerateValidCnpj();
        var invalidCnpj = validCnpj[..13] + ((validCnpj[13] - '0' + 1) % 10);

        var invalidPayloads = new object[]
        {
            new { name = "DV CPF Invalido", document = invalidCpf, email = "a@b.com", phone = "11999", city = "SP", state = "SP" },
            new { name = "DV CNPJ Invalido", document = invalidCnpj, email = "a@b.com", phone = "11999", city = "SP", state = "SP" },
            new { name = "Repetidos", document = "111.111.111-11", email = "a@b.com", phone = "11999", city = "SP", state = "SP" },
            new { name = "UF Invalida", document = GenerateValidCpf(), email = "a@b.com", phone = "11999", city = "SP", state = "XX" },
            new { name = "Email Invalido", document = GenerateValidCpf(), email = "not-an-email", phone = "11999", city = "SP", state = "SP" },
            new { name = new string('A', 151), document = GenerateValidCpf(), email = "a@b.com", phone = "11999", city = "SP", state = "SP" },
            new { name = "Email Longo", document = GenerateValidCpf(), email = new string('e', 155) + "@b.com", phone = "11999", city = "SP", state = "SP" },
            new { name = "Telefone Longo", document = GenerateValidCpf(), email = "a@b.com", phone = new string('9', 31), city = "SP", state = "SP" },
            new { name = "Cidade Longa", document = GenerateValidCpf(), email = "a@b.com", phone = "11999", city = new string('C', 101), state = "SP" }
        };

        foreach (var payload in invalidPayloads)
        {
            var response = await SendAuthorizedAsync(client, HttpMethod.Post, "/api/customers", adminToken, payload);

            response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
            response.Content.Headers.ContentType?.MediaType.Should().Be("application/problem+json");

            var body = await response.Content.ReadAsStringAsync();
            using var json = JsonDocument.Parse(body);
            json.RootElement.GetProperty("errors").ValueKind.Should().Be(JsonValueKind.Object);
        }
    }

    [Fact]
    public async Task DuplicateAndConcurrentDocuments_ShouldReturnConflict_AndAllowRecreateAfterSoftDelete()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminToken = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");

        var duplicateDoc = GenerateValidCpf();
        var first = await CreateCustomerAsync(client, adminToken, "Primeiro Cliente", duplicateDoc);

        var duplicateResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Post,
            "/api/customers",
            adminToken,
            new
            {
                name = "Segundo Cliente Duplicado",
                document = FormatCpf(duplicateDoc),
                email = "dup@test.local",
                phone = "11999990001",
                city = "Campinas",
                state = "SP"
            });
        duplicateResponse.StatusCode.Should().Be(HttpStatusCode.Conflict);

        var deleteResponse = await SendAuthorizedAsync(client, HttpMethod.Delete, $"/api/customers/{first.Id}", adminToken);
        deleteResponse.StatusCode.Should().Be(HttpStatusCode.NoContent);

        var recreated = await CreateCustomerAsync(client, adminToken, "Cliente Recadastrado", FormatCpf(duplicateDoc));
        recreated.Id.Should().NotBe(first.Id);
        recreated.Document.Should().Be(duplicateDoc);

        using (var scope = factory.Services.CreateScope())
        {
            var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var allMatches = await dbContext.Customers
                .IgnoreQueryFilters()
                .AsNoTracking()
                .Where(c => c.Document == duplicateDoc)
                .ToListAsync();

            allMatches.Should().HaveCount(2);
            allMatches.Should().ContainSingle(c => c.IsDeleted);
            allMatches.Should().ContainSingle(c => !c.IsDeleted);
        }

        var raceDoc = GenerateValidCnpj();
        var task1 = SendAuthorizedAsync(
            client,
            HttpMethod.Post,
            "/api/customers",
            adminToken,
            new
            {
                name = "Corrida Um",
                document = raceDoc,
                email = "r1@test.local",
                phone = "11999990002",
                city = "Recife",
                state = "PE"
            });
        var task2 = SendAuthorizedAsync(
            client,
            HttpMethod.Post,
            "/api/customers",
            adminToken,
            new
            {
                name = "Corrida Dois",
                document = FormatCnpj(raceDoc),
                email = "r2@test.local",
                phone = "11999990003",
                city = "Recife",
                state = "PE"
            });

        var responses = await Task.WhenAll(task1, task2);
        responses.Select(r => r.StatusCode)
            .Should().BeEquivalentTo([HttpStatusCode.Created, HttpStatusCode.Conflict]);
    }

    [Fact]
    public async Task GetPaged_ShouldSupportCaseInsensitiveSearch_AndEnforcePaginationBounds()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminToken = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");

        // Letter-only marker: customer search also matches document digits extracted from the term.
        var marker = $"AlfaUnico{CreateLetterSuffix()}";
        var doc1 = GenerateValidCpf();
        var doc2 = GenerateValidCnpj();

        await CreateCustomerAsync(client, adminToken, $"{marker} Padaria Central", doc1);
        await CreateCustomerAsync(client, adminToken, $"{marker} Mercadinho Norte", doc2);

        var byNameResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Get,
            $"/api/customers?search={marker.ToLowerInvariant()}&page=1&pageSize=1",
            adminToken);
        byNameResponse.StatusCode.Should().Be(HttpStatusCode.OK);
        var byName = (await byNameResponse.Content.ReadFromJsonAsync<PagedResult<CustomerDto>>())!;
        byName.TotalCount.Should().Be(2);
        byName.Page.Should().Be(1);
        byName.PageSize.Should().Be(1);
        byName.Items.Should().ContainSingle()
            .Which.Name.Should().ContainEquivalentOf(marker);

        var byDocResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Get,
            $"/api/customers?search={Uri.EscapeDataString(FormatCpf(doc1))}&page=1&pageSize=100",
            adminToken);
        byDocResponse.StatusCode.Should().Be(HttpStatusCode.OK);
        var byDoc = (await byDocResponse.Content.ReadFromJsonAsync<PagedResult<CustomerDto>>())!;
        byDoc.TotalCount.Should().Be(1);
        byDoc.Items.Should().ContainSingle(c => c.Document == doc1);

        var invalidPageResponse = await SendAuthorizedAsync(client, HttpMethod.Get, "/api/customers?page=0&pageSize=20", adminToken);
        invalidPageResponse.StatusCode.Should().Be(HttpStatusCode.BadRequest);

        var invalidPageSizeZero = await SendAuthorizedAsync(client, HttpMethod.Get, "/api/customers?page=1&pageSize=0", adminToken);
        invalidPageSizeZero.StatusCode.Should().Be(HttpStatusCode.BadRequest);

        var invalidPageSizeHigh = await SendAuthorizedAsync(client, HttpMethod.Get, "/api/customers?page=1&pageSize=101", adminToken);
        invalidPageSizeHigh.StatusCode.Should().Be(HttpStatusCode.BadRequest);
    }

    private RotaSyncWebApplicationFactory CreateFactory() =>
        new(
            _postgres.ConnectionString,
            autoMigrate: true,
            autoSeed: false,
            loginPermitLimit: 1000,
            trustPrivateNetworks: false);

    private static async Task SeedAsync(RotaSyncWebApplicationFactory factory)
    {
        using var scope = factory.Services.CreateScope();
        var seeder = scope.ServiceProvider.GetRequiredService<DatabaseSeeder>();
        await seeder.SeedAsync();
    }

    private static async Task<string> LoginAsync(HttpClient client, string email, string password)
    {
        var response = await client.PostAsJsonAsync("/api/auth/login", new LoginRequest(email, password));
        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var auth = (await response.Content.ReadFromJsonAsync<AuthResponse>())!;
        return auth.AccessToken;
    }

    private static async Task<CustomerDto> CreateCustomerAsync(
        HttpClient client,
        string token,
        string name,
        string document)
    {
        var response = await SendAuthorizedAsync(
            client,
            HttpMethod.Post,
            "/api/customers",
            token,
            new
            {
                name,
                document,
                email = $"contato.{Guid.NewGuid():N}@rotasync.test",
                phone = "(11) 99999-0000",
                city = "São Paulo",
                state = "SP"
            });

        response.StatusCode.Should().Be(HttpStatusCode.Created);
        return (await response.Content.ReadFromJsonAsync<CustomerDto>())!;
    }

    private static async Task<HttpResponseMessage> SendAuthorizedAsync(
        HttpClient client,
        HttpMethod method,
        string url,
        string accessToken,
        object? body = null)
    {
        using var request = new HttpRequestMessage(method, url);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        if (body is not null)
        {
            request.Content = JsonContent.Create(body);
        }

        return await client.SendAsync(request);
    }

    private static string GenerateValidCpf()
    {
        var seed = Interlocked.Increment(ref _documentSeed);
        var digits = new int[11];
        var baseNumber = 200_000_000 + seed;
        for (var i = 8; i >= 0; i--)
        {
            digits[i] = baseNumber % 10;
            baseNumber /= 10;
        }

        digits[9] = CalculateCpfDigit(digits, 9, 10);
        digits[10] = CalculateCpfDigit(digits, 10, 11);
        return string.Concat(digits);
    }

    private static int CalculateCpfDigit(int[] digits, int length, int startWeight)
    {
        var sum = 0;
        for (var i = 0; i < length; i++)
        {
            sum += digits[i] * (startWeight - i);
        }

        var remainder = sum % 11;
        return remainder < 2 ? 0 : 11 - remainder;
    }

    private static string GenerateValidCnpj()
    {
        var seed = Interlocked.Increment(ref _documentSeed);
        var digits = new int[14];
        var basePrefix = 40_000_000 + seed;
        for (var i = 7; i >= 0; i--)
        {
            digits[i] = basePrefix % 10;
            basePrefix /= 10;
        }

        digits[8] = 0;
        digits[9] = 0;
        digits[10] = 0;
        digits[11] = 1;

        int[] weights1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
        int[] weights2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

        digits[12] = CalculateCnpjDigit(digits, weights1);
        digits[13] = CalculateCnpjDigit(digits, weights2);
        return string.Concat(digits);
    }

    private static int CalculateCnpjDigit(int[] digits, int[] weights)
    {
        var sum = 0;
        for (var i = 0; i < weights.Length; i++)
        {
            sum += digits[i] * weights[i];
        }

        var remainder = sum % 11;
        return remainder < 2 ? 0 : 11 - remainder;
    }

    private static string CreateLetterSuffix(int length = 11) =>
        string.Concat(Guid.NewGuid().ToByteArray().Select(b => (char)('a' + (b % 26))).Take(length));

    private static string FormatCpf(string digits) =>
        $"{digits[..3]}.{digits[3..6]}.{digits[6..9]}-{digits[9..]}";

    private static string FormatCnpj(string digits) =>
        $"{digits[..2]}.{digits[2..5]}.{digits[5..8]}/{digits[8..12]}-{digits[12..]}";
}
