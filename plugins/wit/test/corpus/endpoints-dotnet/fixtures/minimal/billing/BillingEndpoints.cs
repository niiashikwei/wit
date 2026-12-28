using System.Net.Http.Json;

namespace Billing.Api;

public static class Routes
{
    public const string Base = "/billing";
    public const string Customers = Base + "/customers";
    public const string CustomerById = Customers + "/{customerId}";
}

public static class BillingEndpoints
{
    public static void MapBilling(this WebApplication app)
    {
        app.MapGet(Routes.Customers, ListCustomers);
        app.MapPost(Routes.Customers, CreateCustomer);
        app.MapGet(Routes.CustomerById, GetCustomer);
        app.MapGet($"{Routes.CustomerById}/invoices", ListInvoices);
        app.MapPost(Routes.CustomerById + "/invoices/{invoiceId}/pay", PayInvoice);
        app.MapDelete(Routes.CustomerById, DeleteCustomer);

        var payments = app.MapGroup(Routes.Base + "/payments");
        payments.MapGet("", ListPayments);
        payments.MapGet("{paymentId}", GetPayment);
        payments.MapPost("{paymentId}/refund", Refund);
    }

    static IResult ListCustomers() => Results.Ok();
    static IResult CreateCustomer() => Results.Created();
    static IResult GetCustomer(string customerId) => Results.Ok(customerId);
    static IResult ListInvoices(string customerId) => Results.Ok();
    static IResult PayInvoice(string customerId, string invoiceId) => Results.Accepted();
    static IResult DeleteCustomer(string customerId) => Results.NoContent();
    static IResult ListPayments() => Results.Ok();
    static IResult GetPayment(string paymentId) => Results.Ok(paymentId);

    static async Task<IResult> Refund(string paymentId, IHttpClientFactory factory)
    {
        var stripe = factory.CreateClient("stripe");
        var response = await stripe.PostAsync($"v1/refunds?payment_intent={paymentId}", null);
        var status = await stripe.GetFromJsonAsync<RefundStatus>($"v1/refunds/{paymentId}");
        return response.IsSuccessStatusCode ? Results.Ok(status) : Results.StatusCode(502);
    }
}
