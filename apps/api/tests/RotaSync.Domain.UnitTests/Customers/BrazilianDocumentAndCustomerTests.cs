using FluentAssertions;
using RotaSync.Domain.Common.Exceptions;
using RotaSync.Domain.Customers.Entities;
using RotaSync.Domain.Customers.Validation;

namespace RotaSync.Domain.UnitTests.Customers;

public class BrazilianDocumentAndCustomerTests
{
    [Theory]
    [InlineData("52998224725", "52998224725")]
    [InlineData("529.982.247-25", "52998224725")]
    [InlineData(" 390.533.447-05 ", "39053344705")]
    [InlineData("11.222.333/0001-81", "11222333000181")]
    [InlineData("11444777000161", "11444777000161")]
    public void BrazilianDocument_ShouldAcceptAndNormalizeValidCpfAndCnpj(string input, string expected)
    {
        BrazilianDocument.Normalize(input).Should().Be(expected);
        BrazilianDocument.IsValid(input).Should().BeTrue();
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("12345")]
    [InlineData("11111111111")]
    [InlineData("00000000000000")]
    [InlineData("52998224724")]
    [InlineData("52998224715")]
    [InlineData("11222333000182")]
    [InlineData("11222333000171")]
    [InlineData("529.982.247-2A")]
    public void BrazilianDocument_ShouldRejectInvalidValues(string? input)
    {
        BrazilianDocument.IsValid(input).Should().BeFalse();
    }

    [Theory]
    [InlineData("sp", "SP")]
    [InlineData(" rj ", "RJ")]
    [InlineData("DF", "DF")]
    [InlineData("to", "TO")]
    public void BrazilianStates_ShouldNormalizeAndValidateAllTwentySevenUfs(string input, string expected)
    {
        BrazilianStates.All.Should().HaveCount(27);
        BrazilianStates.Normalize(input).Should().Be(expected);
        BrazilianStates.IsValid(input).Should().BeTrue();
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("XX")]
    [InlineData("S")]
    [InlineData("SPP")]
    public void BrazilianStates_ShouldRejectInvalidUf(string? input)
    {
        BrazilianStates.IsValid(input).Should().BeFalse();
    }

    [Fact]
    public void Customer_Create_ShouldNormalizeFields()
    {
        var customer = Customer.Create(
            "  Padaria Central  ",
            "11.222.333/0001-81",
            "  Contato@Padaria.Com.Br ",
            " (11) 99999-0000 ",
            " São Paulo ",
            "sp");

        customer.Should().BeEquivalentTo(new
        {
            Name = "Padaria Central",
            Document = "11222333000181",
            Email = "contato@padaria.com.br",
            Phone = "(11) 99999-0000",
            City = "São Paulo",
            State = "SP",
            IsDeleted = false
        });
    }

    [Fact]
    public void Customer_Create_WithInvalidDocument_ShouldThrowDomainException()
    {
        var act = () => Customer.Create("Loja Teste", "123.456.789-00", null, null, null, "SP");

        act.Should().Throw<DomainException>().WithMessage("*CPF or CNPJ*");
    }

    [Fact]
    public void Customer_Update_WithInvalidState_ShouldThrowDomainException()
    {
        var customer = Customer.Create("Loja Teste", "52998224725", null, null, "Recife", "PE");

        var act = () => customer.Update("Loja Teste", "52998224725", null, null, "Recife", "XX");

        act.Should().Throw<DomainException>().WithMessage("*UF*");
    }

    [Fact]
    public void Customer_Update_ShouldModifyEditableFields()
    {
        var customer = Customer.Create("Loja Antiga", "52998224725", null, null, null, null);

        customer.Update("Loja Nova", "390.533.447-05", "novo@loja.com", "21988887777", "Rio de Janeiro", "rj");

        customer.Should().BeEquivalentTo(new
        {
            Name = "Loja Nova",
            Document = "39053344705",
            Email = "novo@loja.com",
            Phone = "21988887777",
            City = "Rio de Janeiro",
            State = "RJ"
        });
    }
}
