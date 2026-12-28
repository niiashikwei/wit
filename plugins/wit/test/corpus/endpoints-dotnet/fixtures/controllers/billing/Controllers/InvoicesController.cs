using Microsoft.AspNetCore.Mvc;

namespace Billing.Controllers;

public static class ApiRoutes
{
    public const string Root = "api";
    public const string Version = "v2";
    public const string Base = Root + "/" + Version;

    public static class Invoices
    {
        public const string Prefix = Base + "/invoices";
        public const string ById = "{invoiceId:int}";
        public const string Lines = ById + "/lines";
    }
}

[ApiController]
[Route(ApiRoutes.Invoices.Prefix)]
public class InvoicesController : ControllerBase
{
    private readonly IInvoiceStore _store;

    public InvoicesController(IInvoiceStore store) => _store = store;

    [HttpGet]
    public Task<IReadOnlyList<Invoice>> List() => _store.ListAsync();

    [HttpGet(ApiRoutes.Invoices.ById)]
    public async Task<ActionResult<Invoice>> Get(int invoiceId) =>
        await _store.FindAsync(invoiceId) is { } invoice ? invoice : NotFound();

    [HttpGet(ApiRoutes.Invoices.Lines)]
    public Task<IReadOnlyList<InvoiceLine>> Lines(int invoiceId) => _store.LinesAsync(invoiceId);

    [HttpPost(ApiRoutes.Invoices.ById + "/send")]
    public async Task<IActionResult> Send(int invoiceId)
    {
        await _store.MarkSentAsync(invoiceId);
        return Accepted();
    }

    [HttpPost($"{ApiRoutes.Invoices.ById}/void")]
    public async Task<IActionResult> Void(int invoiceId)
    {
        await _store.VoidAsync(invoiceId);
        return NoContent();
    }

    [HttpDelete(ApiRoutes.Invoices.ById, Name = "DeleteInvoice")]
    public async Task<IActionResult> Delete(int invoiceId)
    {
        await _store.DeleteAsync(invoiceId);
        return NoContent();
    }

    [HttpGet(nameof(Overdue))]
    public Task<IReadOnlyList<Invoice>> Overdue() => _store.OverdueAsync(DateTimeOffset.UtcNow);

    public static string Describe(Invoice invoice) => $"{invoice.Number} ({invoice.Total:C})";
}
