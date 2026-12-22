using System.Text.Json;
using FluentAssertions;
using FluentValidation;
using FluentValidation.Results;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using RotaSync.Api.Middleware;
using RotaSync.Domain.Common.Exceptions;

namespace RotaSync.Api.IntegrationTests.Foundation;

public class GlobalExceptionHandlerTests
{
    public static TheoryData<Exception, int, string> ExceptionCases => new()
    {
        {
            new ValidationException([new ValidationFailure("Email", "Email is invalid.")]),
            StatusCodes.Status400BadRequest,
            "Validation failed"
        },
        { new DomainException("Invalid rule"), StatusCodes.Status400BadRequest, "Domain rule violation" },
        { new UnauthorizedException("Invalid credentials"), StatusCodes.Status401Unauthorized, "Unauthorized" },
        { new ForbiddenException("Forbidden action"), StatusCodes.Status403Forbidden, "Forbidden" },
        { new NotFoundException("Entity missing"), StatusCodes.Status404NotFound, "Resource not found" },
        { new ConflictException("Version mismatch"), StatusCodes.Status409Conflict, "Conflict" },
        { new UnprocessableEntityException("Stock quantity cannot become negative."), StatusCodes.Status422UnprocessableEntity, "Unprocessable entity" },
        { new InvalidOperationException("Unexpected crash"), StatusCodes.Status500InternalServerError, "Internal server error" }
    };

    [Theory]
    [MemberData(nameof(ExceptionCases))]
    public async Task TryHandleAsync_ShouldMapExceptionToProblemDetails(
        Exception exception,
        int expectedStatus,
        string expectedTitle)
    {
        var handler = new GlobalExceptionHandler(NullLogger<GlobalExceptionHandler>.Instance);
        var context = new DefaultHttpContext();
        context.Request.Path = "/api/test";
        context.Response.Body = new MemoryStream();

        var handled = await handler.TryHandleAsync(context, exception, CancellationToken.None);

        handled.Should().BeTrue();
        context.Response.StatusCode.Should().Be(expectedStatus);
        context.Response.ContentType.Should().StartWith("application/problem+json");

        context.Response.Body.Seek(0, SeekOrigin.Begin);
        var problem = await JsonSerializer.DeserializeAsync<ProblemDetails>(
            context.Response.Body,
            new JsonSerializerOptions { PropertyNameCaseInsensitive = true });

        problem.Should().NotBeNull();
        problem!.Status.Should().Be(expectedStatus);
        problem.Title.Should().Be(expectedTitle);
        problem.Instance.Should().Be("/api/test");
    }

    [Fact]
    public async Task TryHandleAsync_ShouldIncludeValidationErrorsExtension()
    {
        var handler = new GlobalExceptionHandler(NullLogger<GlobalExceptionHandler>.Instance);
        var context = new DefaultHttpContext();
        context.Request.Path = "/api/auth/login";
        context.Response.Body = new MemoryStream();

        var exception = new ValidationException(
        [
            new ValidationFailure("Email", "Email is required."),
            new ValidationFailure("Email", "Email format is invalid."),
            new ValidationFailure("Password", "Password is required.")
        ]);

        var handled = await handler.TryHandleAsync(context, exception, CancellationToken.None);

        handled.Should().BeTrue();
        context.Response.StatusCode.Should().Be(StatusCodes.Status400BadRequest);

        context.Response.Body.Seek(0, SeekOrigin.Begin);
        using var document = await JsonDocument.ParseAsync(context.Response.Body);
        var errors = document.RootElement.GetProperty("errors");

        errors.GetProperty("Email").EnumerateArray().Select(e => e.GetString())
            .Should().BeEquivalentTo(["Email is required.", "Email format is invalid."]);
        errors.GetProperty("Password").EnumerateArray().Select(e => e.GetString())
            .Should().BeEquivalentTo(["Password is required."]);
    }

    [Theory]
    [InlineData(ConflictCodes.InsufficientStock)]
    [InlineData(ConflictCodes.InvalidOrderTransition)]
    [InlineData(ConflictCodes.VersionConflict)]
    public async Task TryHandleAsync_ShouldIncludeCodeExtension_WhenConflictExceptionHasCode(string expectedCode)
    {
        var handler = new GlobalExceptionHandler(NullLogger<GlobalExceptionHandler>.Instance);
        var context = new DefaultHttpContext();
        context.Request.Path = "/api/orders/approve";
        context.Response.Body = new MemoryStream();

        var exception = new ConflictException("Conflict with business code.", expectedCode);

        var handled = await handler.TryHandleAsync(context, exception, CancellationToken.None);

        handled.Should().BeTrue();
        context.Response.StatusCode.Should().Be(StatusCodes.Status409Conflict);
        context.Response.ContentType.Should().StartWith("application/problem+json");

        context.Response.Body.Seek(0, SeekOrigin.Begin);
        using var document = await JsonDocument.ParseAsync(context.Response.Body);
        document.RootElement.GetProperty("status").GetInt32().Should().Be(StatusCodes.Status409Conflict);
        document.RootElement.GetProperty("title").GetString().Should().Be("Conflict");
        document.RootElement.GetProperty("code").GetString().Should().Be(expectedCode);
    }

    [Fact]
    public async Task TryHandleAsync_ShouldOmitCodeExtension_WhenConflictExceptionHasNoCode()
    {
        var handler = new GlobalExceptionHandler(NullLogger<GlobalExceptionHandler>.Instance);
        var context = new DefaultHttpContext();
        context.Request.Path = "/api/products";
        context.Response.Body = new MemoryStream();

        var exception = new ConflictException("Duplicate SKU.");

        var handled = await handler.TryHandleAsync(context, exception, CancellationToken.None);

        handled.Should().BeTrue();
        context.Response.StatusCode.Should().Be(StatusCodes.Status409Conflict);

        context.Response.Body.Seek(0, SeekOrigin.Begin);
        using var document = await JsonDocument.ParseAsync(context.Response.Body);
        document.RootElement.TryGetProperty("code", out _).Should().BeFalse();
    }

    [Fact]
    public async Task TryHandleAsync_ShouldMapDbUpdateConcurrencyExceptionToVersionConflict()
    {
        var handler = new GlobalExceptionHandler(NullLogger<GlobalExceptionHandler>.Instance);
        var context = new DefaultHttpContext();
        context.Request.Path = "/api/orders/123/approve";
        context.Response.Body = new MemoryStream();

        var exception = new DbUpdateConcurrencyException("Row version mismatch.");

        var handled = await handler.TryHandleAsync(context, exception, CancellationToken.None);

        handled.Should().BeTrue();
        context.Response.StatusCode.Should().Be(StatusCodes.Status409Conflict);
        context.Response.ContentType.Should().StartWith("application/problem+json");

        context.Response.Body.Seek(0, SeekOrigin.Begin);
        using var document = await JsonDocument.ParseAsync(context.Response.Body);
        document.RootElement.GetProperty("status").GetInt32().Should().Be(StatusCodes.Status409Conflict);
        document.RootElement.GetProperty("title").GetString().Should().Be("Conflict");
        document.RootElement.GetProperty("code").GetString().Should().Be(ConflictCodes.VersionConflict);
    }
}
