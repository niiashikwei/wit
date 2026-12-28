var builder = WebApplication.CreateBuilder(args);
builder.Services.AddAuthorization();
var app = builder.Build();

app.MapGroup("/health-ui").MapGet("/", () => Results.Redirect("/healthchecks-ui"));

var admin = app.MapGroup("/admin").RequireAuthorization();
admin.MapGroup("/users").MapGet("/{id}", (int id) => Results.Ok(id));

var reports = admin.MapGroup("/reports")
    .WithTags("Reports")
    .AddEndpointFilter<AuditFilter>();

reports.MapGet("/daily", () => Results.Ok());
reports.MapGet("/monthly/{year:int}/{month:range(1,12)}", (int year, int month) => Results.Ok(new { year, month }));
reports.MapPatch("/{id}/archive", (int id) => Results.NoContent());

app.Run();

sealed class AuditFilter : IEndpointFilter
{
    public ValueTask<object?> InvokeAsync(EndpointFilterInvocationContext context, EndpointFilterDelegate next) => next(context);
}
