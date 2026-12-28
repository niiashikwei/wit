using Microsoft.AspNetCore.Diagnostics.HealthChecks;
using Microsoft.AspNetCore.Http.Connections;
using Microsoft.AspNetCore.Rewrite;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddRazorComponents().AddInteractiveServerComponents();
builder.Services.AddReverseProxy().LoadFromConfig(builder.Configuration.GetSection("ReverseProxy"));
builder.Services.AddOpenApi();
builder.Services.AddGrpc();
builder.Services.AddGrpcReflection();

var app = builder.Build();

app.UseRewriter(new RewriteOptions().AddRedirect("^old/(.*)", "new/$1"));
app.UseStatusCodePagesWithReExecute("/error/{0}");
app.UseExceptionHandler("/error");
app.UseFileServer();
app.UseAntiforgery();

app.MapStaticAssets();
app.MapOpenApi();
app.MapScalarApiReference();
app.MapSwagger();
app.MapReverseProxy();
app.MapPrometheusScrapingEndpoint();
app.MapDefaultControllerRoute();
app.MapBlazorHub();
app.MapRazorComponents<App>().AddInteractiveServerRenderMode();
app.MapFallback(() => Results.NotFound());
app.MapFallbackToPage("/_Host");
app.MapGroup("/unused");
app.MapHealthChecks("/ready", new HealthCheckOptions { Predicate = c => c.Tags.Contains("ready") });
app.MapHub<PresenceHub>("/hubs/presence", o => o.Transports = HttpTransportType.WebSockets);
app.MapGrpcService<OrdersGrpc>();
app.MapGrpcReflectionService();

app.Run();
