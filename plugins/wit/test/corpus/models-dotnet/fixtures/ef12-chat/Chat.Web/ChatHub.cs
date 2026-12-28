using Microsoft.AspNetCore.SignalR;

namespace Chat.Web;

public class ChatHub : Hub
{
    public Task Send(string to, string body) => Clients.User(to).SendAsync("message", body);
}

public sealed class MessageDto
{
    public long Id { get; set; }
    public string Body { get; set; } = "";
    public string From { get; set; } = "";
}
