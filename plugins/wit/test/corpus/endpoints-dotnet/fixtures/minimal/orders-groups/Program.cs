var builder = WebApplication.CreateBuilder(args);
builder.Services.AddAuthorization();
var app = builder.Build();

var api = app.MapGroup("/api");
var v1 = api.MapGroup("/v1").WithGroupName("v1");
var v2 = api.MapGroup("v2");

v1.MapOrders();
v2.MapOrders();
MapAdmin(api.MapGroup("/admin").RequireAuthorization("admin"));

app.MapGet("/version", () => typeof(Program).Assembly.GetName().Version?.ToString());

app.Run();

static void MapAdmin(RouteGroupBuilder admin)
{
    admin.MapGet("/stats", () => Results.Ok(new { uptime = Environment.TickCount64 }));
    admin.MapPost("/cache/clear", () => Results.NoContent());
}

public static class OrderEndpoints
{
    public static RouteGroupBuilder MapOrders(this RouteGroupBuilder group)
    {
        var orders = group.MapGroup("/orders");

        orders.MapGet("/", ListOrders);
        orders.MapGet("/{id:guid}", GetOrder);
        orders.MapPost("/", PlaceOrder);
        orders.MapPost("/{id:guid}/cancel", CancelOrder);

        return group;
    }

    static IResult ListOrders() => Results.Ok(Array.Empty<object>());

    static IResult GetOrder(Guid id) => Results.Ok(new { id });

    static IResult PlaceOrder(object order) => Results.Accepted();

    static IResult CancelOrder(Guid id) => Results.NoContent();
}
