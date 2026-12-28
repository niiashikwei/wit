using Microsoft.AspNetCore.Mvc;

namespace Hooks.Controllers;

[ApiController]
[Route(BaseRoute)]
public class WebhooksController : ControllerBase
{
    private const string BaseRoute = "hooks";
    private const string Provider = "{provider:regex(^(stripe|github)$)}";

    private readonly IWebhookInbox _inbox;

    public WebhooksController(IWebhookInbox inbox) => _inbox = inbox;

    [HttpPost(Provider)]
    public async Task<IActionResult> Receive(string provider)
    {
        using var reader = new StreamReader(Request.Body);
        await _inbox.EnqueueAsync(provider, await reader.ReadToEndAsync());
        return Ok();
    }

    [HttpPost(Provider + "/replay/{eventId}")]
    public async Task<IActionResult> Replay(string provider, string eventId)
    {
        await _inbox.ReplayAsync(provider, eventId);
        return Accepted();
    }

    [HttpGet(Provider + "/status")]
    public IActionResult Status(string provider) => Ok(_inbox.Status(provider));
}
