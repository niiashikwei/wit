using System.Net.Http.Json;
using Catalog.Models;
using Catalog.Services;
using Microsoft.AspNetCore.Mvc;

namespace Catalog.Controllers;

[ApiController]
[Route("api/[controller]")]
public class ProductsController : ControllerBase
{
    private readonly IProductService _products;
    private readonly HttpClient _pricing;

    public ProductsController(IProductService products, IHttpClientFactory factory)
    {
        _products = products;
        _pricing = factory.CreateClient("pricing");
    }

    // GET: api/Products
    [HttpGet]
    public async Task<ActionResult<IEnumerable<ProductDto>>> GetProducts([FromQuery] int page = 1, [FromQuery] int size = 20)
    {
        var items = await _products.ListAsync(page, size);
        return Ok(items.Select(ToDto));
    }

    // GET: api/Products/5
    [HttpGet("{id:int}")]
    public async Task<ActionResult<ProductDto>> GetProduct(int id)
    {
        var product = await _products.FindAsync(id);
        if (product is null)
        {
            return NotFound();
        }

        return ToDto(product);
    }

    [HttpGet("{id:int}/price")]
    public async Task<ActionResult<decimal>> GetPrice(int id)
    {
        var response = await _pricing.GetAsync($"prices/{id}");
        response.EnsureSuccessStatusCode();
        return await response.Content.ReadFromJsonAsync<decimal>();
    }

    [HttpPost]
    public async Task<ActionResult<ProductDto>> PostProduct(CreateProduct command)
    {
        var created = await _products.CreateAsync(command);
        return CreatedAtAction(nameof(GetProduct), new { id = created.Id }, ToDto(created));
    }

    [HttpPut("{id:int}")]
    public async Task<IActionResult> PutProduct(int id, UpdateProduct command)
    {
        if (id != command.Id)
        {
            return BadRequest();
        }

        if (!ProductExists(id))
        {
            return NotFound();
        }

        await _products.UpdateAsync(command);
        return NoContent();
    }

    [HttpDelete("{id:int}")]
    public async Task<IActionResult> DeleteProduct(int id)
    {
        await _products.DeleteAsync(id);
        return NoContent();
    }

    [HttpPatch("{id:int}/stock")]
    public async Task<IActionResult> PatchStock(int id, [FromBody] int delta)
    {
        await _products.AdjustStockAsync(id, delta);
        return NoContent();
    }

    [NonAction]
    public ProductDto ToDto(Product p) => new(p.Id, p.Name, p.Price);

    private bool ProductExists(int id) => _products.Exists(id);
}
