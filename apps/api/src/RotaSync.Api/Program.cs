using Microsoft.EntityFrameworkCore;
using RotaSync.Api.Extensions;
using RotaSync.Api.Middleware;
using RotaSync.Application;
using RotaSync.Infrastructure;
using RotaSync.Infrastructure.Persistence.Context;
using Serilog;

var builder = WebApplication.CreateBuilder(args);

builder.Host.UseSerilog((context, services, loggerConfig) =>
    loggerConfig
        .ReadFrom.Configuration(context.Configuration)
        .ReadFrom.Services(services)
        .Enrich.FromLogContext());

builder.Services.AddApplication();
builder.Services.AddInfrastructure(builder.Configuration);
builder.Services.AddApiHealthChecks(builder.Configuration);
builder.Services.AddApiDocumentation();

builder.Services.AddProblemDetails();
builder.Services.AddExceptionHandler<GlobalExceptionHandler>();
builder.Services.AddControllers();

var app = builder.Build();

app.UseSerilogRequestLogging();
app.UseExceptionHandler();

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

app.Run();

public partial class Program;
