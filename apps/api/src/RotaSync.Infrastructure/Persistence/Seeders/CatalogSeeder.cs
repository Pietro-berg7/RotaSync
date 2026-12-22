using Microsoft.EntityFrameworkCore;
using RotaSync.Domain.Customers.Entities;
using RotaSync.Domain.Products.Entities;
using RotaSync.Infrastructure.Persistence.Context;

namespace RotaSync.Infrastructure.Persistence.Seeders;

public sealed class CatalogSeeder
{
    private readonly ApplicationDbContext _dbContext;

    public CatalogSeeder(ApplicationDbContext dbContext)
    {
        _dbContext = dbContext;
    }

    public async Task SeedAsync(CancellationToken cancellationToken = default)
    {
        var added = false;

        added |= await SeedCustomersAsync(cancellationToken);
        added |= await SeedProductsAsync(cancellationToken);

        if (added)
        {
            await _dbContext.SaveChangesAsync(cancellationToken);
        }
    }

    private async Task<bool> SeedCustomersAsync(CancellationToken cancellationToken)
    {
        var seedCustomers = BuildCustomers();
        var seedDocuments = seedCustomers.Select(c => c.Document).ToHashSet(StringComparer.Ordinal);

        var existingDocuments = await _dbContext.Customers
            .IgnoreQueryFilters()
            .Where(customer => seedDocuments.Contains(customer.Document))
            .Select(customer => customer.Document)
            .ToListAsync(cancellationToken);

        var existingSet = existingDocuments.ToHashSet(StringComparer.Ordinal);
        var added = false;

        foreach (var seed in seedCustomers)
        {
            if (existingSet.Contains(seed.Document))
            {
                continue;
            }

            var customer = Customer.Create(
                name: seed.Name,
                document: seed.Document,
                email: seed.Email,
                phone: seed.Phone,
                city: seed.City,
                state: seed.State);

            await _dbContext.Customers.AddAsync(customer, cancellationToken);
            added = true;
        }

        return added;
    }

    private async Task<bool> SeedProductsAsync(CancellationToken cancellationToken)
    {
        var seedProducts = BuildProducts();
        var seedSkus = seedProducts.Select(p => p.Sku).ToHashSet(StringComparer.OrdinalIgnoreCase);

        var existingSkus = await _dbContext.Products
            .IgnoreQueryFilters()
            .Where(product => seedSkus.Contains(product.Sku))
            .Select(product => product.Sku)
            .ToListAsync(cancellationToken);

        var existingSet = existingSkus.ToHashSet(StringComparer.OrdinalIgnoreCase);
        var added = false;

        foreach (var seed in seedProducts)
        {
            if (existingSet.Contains(seed.Sku))
            {
                continue;
            }

            var product = Product.Create(
                sku: seed.Sku,
                name: seed.Name,
                price: seed.Price,
                stockQty: seed.StockQty,
                isActive: seed.IsActive);

            await _dbContext.Products.AddAsync(product, cancellationToken);
            added = true;
        }

        return added;
    }

    private static IReadOnlyList<SeedCustomer> BuildCustomers() =>
    [
        new("Mercado Horizonte LTDA", GenerateValidCnpj("123456780001"), "compras@mercadohorizonte.com.br", "(11) 3456-7801", "São Paulo", "SP"),
        new("Padaria Estrela do Sul LTDA", GenerateValidCnpj("234567890001"), "financeiro@estreladosul.com.br", "(51) 3210-4402", "Porto Alegre", "RS"),
        new("Armazém Serra Azul ME", GenerateValidCnpj("345678900001"), "contato@serraazul.com.br", "(31) 3344-5503", "Belo Horizonte", "MG"),
        new("Distribuidora Guanabara LTDA", GenerateValidCnpj("456789010001"), "pedidos@distguanabara.com.br", "(21) 2567-8804", "Rio de Janeiro", "RJ"),
        new("Comercial Atlântico EPP", GenerateValidCnpj("567890120001"), "vendas@comatlantico.com.br", "(71) 3321-1905", "Salvador", "BA"),
        new("Supermercado Araucária LTDA", GenerateValidCnpj("678901230001"), "estoque@araucaria.com.br", "(41) 3012-6606", "Curitiba", "PR"),
        new("Empório Sol Nascente ME", GenerateValidCnpj("789012340001"), "emporio@solnascente.com.br", "(85) 3245-7707", "Fortaleza", "CE"),
        new("Mercearia Beira Mar LTDA", GenerateValidCnpj("890123450001"), "contato@beiramar.com.br", "(81) 3421-3308", "Recife", "PE"),
        new("Atacadão Planalto Central LTDA", GenerateValidCnpj("901234560001"), "compras@planaltocentral.com.br", "(61) 3345-9909", "Brasília", "DF"),
        new("Comércio Cerrado Verde ME", GenerateValidCnpj("112233440001"), "cerradoverde@gmail.com", "(62) 3289-1010", "Goiânia", "GO"),
        new("Casa das Bebidas Ilha Bela LTDA", GenerateValidCnpj("223344550001"), "pedidos@ilhabebidas.com.br", "(48) 3222-1111", "Florianópolis", "SC"),
        new("Mercado Vitória Régia LTDA", GenerateValidCnpj("334455660001"), "vitoriaregia@outlook.com", "(92) 3611-2212", "Manaus", "AM"),
        new("Empório Açaí do Norte ME", GenerateValidCnpj("445566770001"), "vendas@acaidonorte.com.br", "(91) 3241-3313", "Belém", "PA"),
        new("Padaria Pão Quente Capixaba LTDA", GenerateValidCnpj("556677880001"), "paoquente@capixaba.com.br", "(27) 3315-4414", "Vitória", "ES"),
        new("Armazém Dunas Douradas ME", GenerateValidCnpj("667788990001"), "contato@dunasdouradas.com.br", "(84) 3211-5515", "Natal", "RN"),
        new("Mini Mercado Campineiro LTDA", GenerateValidCnpj("778899000001"), "compras@minicampineiro.com.br", "(19) 3254-6616", "Campinas", "SP"),
        new("Comercial Pantanal LTDA", GenerateValidCnpj("889900110001"), "pedidos@compantanal.com.br", "(67) 3321-7717", "Campo Grande", "MS"),
        new("Distribuidora Chapada ME", GenerateValidCnpj("990011220001"), "vendas@chapadacom.com.br", "(65) 3622-8818", "Cuiabá", "MT"),
        new("Empório Litoral Norte LTDA", GenerateValidCnpj("135792460001"), "contato@litoralnorte.com.br", "(82) 3311-9919", "Maceió", "AL"),
        new("Supermercado Riachuelo EPP", GenerateValidCnpj("246813570001"), "compras@superriachuelo.com.br", "(79) 3214-1020", "Aracaju", "SE"),
        new("Ana Beatriz Nogueira", GenerateValidCpf("123456789"), "ana.nogueira@rotasync.exemplo", "(11) 98765-1001", "Santos", "SP"),
        new("Carlos Eduardo Mendonça", GenerateValidCpf("234567891"), "carlos.mendonca@rotasync.exemplo", "(31) 99123-2002", "Uberlândia", "MG"),
        new("Fernanda Ribeiro Alves", GenerateValidCpf("345678912"), "fernanda.alves@rotasync.exemplo", "(41) 99876-3003", "Londrina", "PR"),
        new("Gustavo Henrique Castro", GenerateValidCpf("456789123"), "gustavo.castro@rotasync.exemplo", "(51) 98456-4004", "Caxias do Sul", "RS"),
        new("Juliana Martins Rocha", GenerateValidCpf("567891234"), "juliana.rocha@rotasync.exemplo", "(21) 97654-5005", "Niterói", "RJ"),
        new("Lucas Gabriel Peixoto", GenerateValidCpf("678912345"), "lucas.peixoto@rotasync.exemplo", "(83) 98888-6006", "João Pessoa", "PB"),
        new("Mariana Costa Teixeira", GenerateValidCpf("789123456"), "mariana.teixeira@rotasync.exemplo", "(86) 99911-7007", "Teresina", "PI"),
        new("Rafael Duarte Borges", GenerateValidCpf("891234567"), "rafael.borges@rotasync.exemplo", "(98) 98122-8008", "São Luís", "MA"),
        new("Camila Ferreira Lopes", GenerateValidCpf("912345678"), "camila.lopes@rotasync.exemplo", "(47) 99654-9009", "Joinville", "SC"),
        new("Bruno Oliveira Pires", GenerateValidCpf("135792468"), "bruno.pires@rotasync.exemplo", "(16) 98233-0010", "Ribeirão Preto", "SP")
    ];

    private static IReadOnlyList<SeedProduct> BuildProducts() =>
    [
        new("ROT-001", "Café Torrado e Moído Tradicional 500g", 18.90m, 120, true),
        new("ROT-002", "Café Gourmet em Grãos 1kg", 64.50m, 45, true),
        new("ROT-003", "Açúcar Cristal Especial 1kg", 5.40m, 200, true),
        new("ROT-004", "Açúcar Mascavo Orgânico 500g", 11.80m, 85, true),
        new("ROT-005", "Arroz Branco Tipo 1 5kg", 29.90m, 150, true),
        new("ROT-006", "Arroz Integral 1kg", 9.60m, 95, true),
        new("ROT-007", "Feijão Carioca Selecionado 1kg", 8.90m, 180, true),
        new("ROT-008", "Feijão Preto Premium 1kg", 9.40m, 140, true),
        new("ROT-009", "Óleo de Soja Refinado 900ml", 6.75m, 210, true),
        new("ROT-010", "Azeite de Oliva Extra Virgem 500ml", 42.90m, 60, true),
        new("ROT-011", "Macarrão Espaguete Sêmola 500g", 4.95m, 250, true),
        new("ROT-012", "Macarrão Penne Grano Duro 500g", 9.20m, 110, true),
        new("ROT-013", "Molho de Tomate Tradicional 340g", 3.80m, 300, true),
        new("ROT-014", "Extrato de Tomate Concentrado 300g", 5.20m, 190, true),
        new("ROT-015", "Farinha de Trigo Especial 1kg", 5.90m, 160, true),
        new("ROT-016", "Farinha de Mandioca Torrada 500g", 6.30m, 100, true),
        new("ROT-017", "Fubá Mimoso Amarelo 500g", 4.40m, 130, true),
        new("ROT-018", "Aveia em Flocos Finos 200g", 5.60m, 145, true),
        new("ROT-019", "Biscoito Cream Cracker 400g", 6.85m, 175, true),
        new("ROT-020", "Biscoito Maizena Tradicional 400g", 6.50m, 165, true),
        new("ROT-021", "Achocolatado em Pó 400g", 10.90m, 115, true),
        new("ROT-022", "Leite Condensado Integral 395g", 7.45m, 220, true),
        new("ROT-023", "Creme de Leite UHT 200g", 3.95m, 240, true),
        new("ROT-024", "Leite Integral UHT 1L", 5.80m, 320, true),
        new("ROT-025", "Água Mineral Sem Gás 500ml", 2.10m, 400, true),
        new("ROT-026", "Água Mineral Com Gás 500ml", 2.40m, 350, true),
        new("ROT-027", "Suco de Laranja Integral 1L", 13.50m, 90, true),
        new("ROT-028", "Suco de Uva Tinto Integral 1,5L", 19.90m, 70, true),
        new("ROT-029", "Chá Verde em Sachês 30g", 8.70m, 80, true),
        new("ROT-030", "Sal Refinado Iodado 1kg", 2.95m, 260, true),
        new("ROT-031", "Sal Grosso para Churrasco 1kg", 4.20m, 125, true),
        new("ROT-032", "Vinagre de Álcool 750ml", 4.10m, 140, true),
        new("ROT-033", "Detergente Líquido Neutro 500ml", 2.85m, 280, true),
        new("ROT-034", "Sabão em Pó Multiação 1,6kg", 18.40m, 95, true),
        new("ROT-035", "Água Sanitária 2L", 7.90m, 110, true),
        new("ROT-036", "Desinfetante Lavanda 1L", 6.40m, 130, true),
        new("ROT-037", "Papel Toalha Folha Dupla 2 Rolos", 6.90m, 150, true),
        new("ROT-038", "Esponja de Limpeza Multiuso 4 Unidades", 5.30m, 170, true),
        new("ROT-039", "Coador de Café em Pano (Descontinuado)", 12.50m, 12, false),
        new("ROT-040", "Embalagem Promocional Sazonal 2025", 24.90m, 8, false)
    ];

    private static string GenerateValidCpf(string base9Digits)
    {
        if (base9Digits.Length != 9)
        {
            throw new ArgumentException("CPF base must have exactly 9 digits.", nameof(base9Digits));
        }

        var d1 = CalculateMod11Digit(base9Digits, [10, 9, 8, 7, 6, 5, 4, 3, 2]);
        var d2 = CalculateMod11Digit($"{base9Digits}{d1}", [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
        return $"{base9Digits}{d1}{d2}";
    }

    private static string GenerateValidCnpj(string base12Digits)
    {
        if (base12Digits.Length != 12)
        {
            throw new ArgumentException("CNPJ base must have exactly 12 digits.", nameof(base12Digits));
        }

        var d1 = CalculateMod11Digit(base12Digits, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
        var d2 = CalculateMod11Digit($"{base12Digits}{d1}", [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
        return $"{base12Digits}{d1}{d2}";
    }

    private static int CalculateMod11Digit(string digits, int[] weights)
    {
        var sum = 0;
        for (var i = 0; i < weights.Length; i++)
        {
            sum += (digits[i] - '0') * weights[i];
        }

        var remainder = sum % 11;
        return remainder < 2 ? 0 : 11 - remainder;
    }

    private sealed record SeedCustomer(
        string Name,
        string Document,
        string Email,
        string Phone,
        string City,
        string State);

    private sealed record SeedProduct(
        string Sku,
        string Name,
        decimal Price,
        int StockQty,
        bool IsActive);
}
