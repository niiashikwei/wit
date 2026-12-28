using Microsoft.AspNetCore.Components;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.AspNetCore.Mvc.RazorPages;
using Microsoft.AspNetCore.SignalR;

namespace Realtime;

public class ChatHub : Hub
{
    public async Task SendMessage(string user, string message) =>
        await Clients.All.SendAsync("ReceiveMessage", user, message);

    [HubMethodName("join")]
    public Task JoinGroup(string group) => Groups.AddToGroupAsync(Context.ConnectionId, group);
}

public class GreeterService : Greeter.GreeterBase
{
    public override Task<HelloReply> SayHello(HelloRequest request, ServerCallContext context) =>
        Task.FromResult(new HelloReply { Message = "Hello " + request.Name });
}

public class IndexModel : PageModel
{
    public void OnGet()
    {
    }

    public IActionResult OnPostDelete(int id) => RedirectToPage("./Index");
}

[Route("/counter")]
public partial class Counter : ComponentBase
{
    private int currentCount;

    public void IncrementCount() => currentCount++;
}

[Route("/fetchdata/{StartDate:datetime}")]
public partial class FetchData : ComponentBase
{
    [Parameter]
    public DateTime StartDate { get; set; }
}

public class RequestTimingMiddleware
{
    private readonly RequestDelegate _next;

    public RequestTimingMiddleware(RequestDelegate next) => _next = next;

    public async Task InvokeAsync(HttpContext context)
    {
        var started = DateTime.UtcNow;
        await _next(context);
        context.Response.Headers["X-Elapsed"] = (DateTime.UtcNow - started).ToString();
    }
}

public class AuditFilter : IActionFilter
{
    [HttpGet("audit")]
    public void OnActionExecuting(ActionExecutingContext context)
    {
    }

    public void OnActionExecuted(ActionExecutedContext context)
    {
    }
}

[AttributeUsage(AttributeTargets.Method)]
public sealed class HttpPurgeAttribute : HttpMethodAttribute
{
    public HttpPurgeAttribute() : base(new[] { "PURGE" })
    {
    }
}
