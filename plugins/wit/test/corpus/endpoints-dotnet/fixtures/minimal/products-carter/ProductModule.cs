using Carter;

namespace Products.Api.Features;

public class ProductModule : ICarterModule
{
    public void AddRoutes(IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("api/products").WithTags("Products");

        group.MapGet("", GetProducts).WithName(nameof(GetProducts));
        group.MapGet("{id:guid}", GetProduct).WithName(nameof(GetProduct));
        group.MapPost("", CreateProduct).Produces<ProductResponse>(StatusCodes.Status201Created);
        group.MapPut("{id:guid}", UpdateProduct);
        group.MapDelete("{id:guid}", DeleteProduct);
    }

    public static async Task<IResult> GetProducts(ISender sender) => Results.Ok(await sender.Send(new GetProductsQuery()));

    public static async Task<IResult> GetProduct(Guid id, ISender sender) => Results.Ok(await sender.Send(new GetProductQuery(id)));

    public static async Task<IResult> CreateProduct(CreateProductRequest request, ISender sender)
    {
        var id = await sender.Send(new CreateProductCommand(request.Name, request.Price));
        return Results.CreatedAtRoute(nameof(GetProduct), new { id }, id);
    }

    public static async Task<IResult> UpdateProduct(Guid id, UpdateProductRequest request, ISender sender)
    {
        await sender.Send(new UpdateProductCommand(id, request.Name, request.Price));
        return Results.NoContent();
    }

    public static async Task<IResult> DeleteProduct(Guid id, ISender sender)
    {
        await sender.Send(new DeleteProductCommand(id));
        return Results.NoContent();
    }
}
