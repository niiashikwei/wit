using Microsoft.AspNetCore.Mvc;

namespace Payments.Controllers;

[ApiController]
[Route("api/payment-methods")]
[Produces("application/json")]
public class PaymentMethodsController(IPaymentMethodStore store, ILogger<PaymentMethodsController> log) : ControllerBase
{
    [HttpGet]
    public Task<IReadOnlyList<PaymentMethod>> List(CancellationToken ct) => store.ListAsync(User.Identity!.Name!, ct);

    [HttpGet("{id}", Order = 1)]
    public async Task<ActionResult<PaymentMethod>> Get(string id, CancellationToken ct) =>
        await store.FindAsync(id, ct) ?? (ActionResult<PaymentMethod>)NotFound();

    [HttpPost]
    [Consumes("application/json")]
    public async Task<IActionResult> Add(NewPaymentMethod body, CancellationToken ct)
    {
        var id = await store.AddAsync(body, ct);
        log.LogInformation("Added payment method {Id}", id);
        return CreatedAtAction(nameof(Get), new { id }, null);
    }

    [HttpPut("{id}/default")]
    public async Task<IActionResult> MakeDefault(string id, CancellationToken ct)
    {
        await store.MakeDefaultAsync(id, ct);
        return NoContent();
    }

    [HttpDelete("{id}")]
    public async Task<IActionResult> Remove(string id, CancellationToken ct)
    {
        await store.RemoveAsync(id, ct);
        return NoContent();
    }
}
