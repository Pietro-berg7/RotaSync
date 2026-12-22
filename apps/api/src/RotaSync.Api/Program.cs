using Microsoft.EntityFrameworkCore;
using RotaSync.Api.Authentication;
using RotaSync.Api.Extensions;
using RotaSync.Api.Middleware;
using RotaSync.Application;
using RotaSync.Application.Common.Abstractions.Authentication;
using RotaSync.Infrastructure;
using RotaSync.Infrastructure.Persistence.Context;
using RotaSync.Infrastructure.Persistence.Seeders;
using Serilog;

var runSeedOnly = args.Contains("--seed", StringComparer.OrdinalIgnoreCase);
var builder = WebApplication.CreateBuilder(args);

builder.Host.UseSerilog((context, services, loggerConfig) =>
    loggerConfig
        .ReadFrom.Configuration(context.Configuration)
        .ReadFrom.Services(services)
        .Enrich.FromLogContext());

builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddHttpContextAccessor();
builder.Services.AddScoped<ICurrentUser, CurrentUser>();

builder.Services.AddApplication();
builder.Services.AddInfrastructure(builder.Configuration);
builder.Services.AddApiHealthChecks(builder.Configuration);
builder.Services.AddApiDocumentation();
builder.Services.AddApiForwardedHeaders(builder.Configuration);
builder.Services.AddApiCors(builder.Configuration);
builder.Services.AddApiRateLimiting(builder.Configuration);
builder.Services.AddApiAuthentication(builder.Configuration);
builder.Services.AddApiAuthorization();

builder.Services.AddProblemDetails();
builder.Services.AddExceptionHandler<GlobalExceptionHandler>();
builder.Services.AddControllers();

var app = builder.Build();

if (runSeedOnly)
{
    using var scope = app.Services.CreateScope();
    var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
    var seeder = scope.ServiceProvider.GetRequiredService<DatabaseSeeder>();

    app.Logger.LogInformation("Applying database migrations...");
    await dbContext.Database.MigrateAsync();
    app.Logger.LogInformation("Running database seed...");
    await seeder.SeedAsync();
    app.Logger.LogInformation("Database seed completed successfully.");
    return;
}

app.UseForwardedHeaders();
app.UseMiddleware<SecurityHeadersMiddleware>();
app.UseApiCors();
app.UseSerilogRequestLogging();
app.UseExceptionHandler();
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();

app.MapApiDocumentation();
app.MapApiHealthChecks();
app.MapControllers();

if (app.Configuration.GetValue("Database:AutoMigrate", true))
{
    using var scope = app.Services.CreateScope();
    var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
    app.Logger.LogInformation("Applying database migrations...");
    await dbContext.Database.MigrateAsync();
    app.Logger.LogInformation("Database migrations applied successfully.");
}

if (app.Configuration.GetValue("Database:AutoSeed", false))
{
    using var scope = app.Services.CreateScope();
    var seeder = scope.ServiceProvider.GetRequiredService<DatabaseSeeder>();
    app.Logger.LogInformation("Running database seed...");
    await seeder.SeedAsync();
    app.Logger.LogInformation("Database seed completed successfully.");
}

app.Run();

public partial class Program;
