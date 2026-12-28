using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.Caching.Memory;
using Orders.Core.Interfaces;
using Stripe;

namespace Orders.Infrastructure.Services;

public sealed class StripePaymentService : IPaymentService
{
    private readonly ChargeService _charges = new();
    private readonly RefundService _refunds = new();

    public async Task<string> ChargeAsync(decimal amount, string currency, string token)
    {
        var charge = await _charges.CreateAsync(new ChargeCreateOptions { Amount = (long)(amount * 100), Currency = currency, Source = token });
        return charge.Id;
    }

    public async Task RefundAsync(string chargeId, decimal? amount = null)
    {
        await _refunds.CreateAsync(new RefundCreateOptions { Charge = chargeId, Amount = amount is null ? null : (long)(amount * 100) });
    }

    public async Task<bool> VerifyAsync(string chargeId) => (await _charges.GetAsync(chargeId)).Paid;
}

public sealed class InvoicePaymentService : IPaymentService
{
    private readonly IInvoiceClient _invoices;

    public InvoicePaymentService(IInvoiceClient invoices) => _invoices = invoices;

    public Task<string> ChargeAsync(decimal amount, string currency, string token) => _invoices.IssueAsync(amount, currency, token);

    public Task RefundAsync(string chargeId, decimal? amount = null) => throw new NotSupportedException("credit notes are issued by accounting");

    public Task<bool> VerifyAsync(string chargeId) => _invoices.IsPaidAsync(chargeId);
}

public class SignalRNotificationService : INotificationService
{
    private readonly IHubContext<NotificationsHub> _hub;

    public SignalRNotificationService(IHubContext<NotificationsHub> hub) => _hub = hub;

    public Task NotifyAsync(string userId, string message) => _hub.Clients.User(userId).SendAsync("notify", message);

    public Task NotifyGroupAsync(string group, string message) => _hub.Clients.Group(group).SendAsync("notify", message);

    public Task<int> PendingCountAsync(string userId)
    {
        throw new NotImplementedException("SignalR does not queue messages");
    }
}

public class EmailNotificationService : INotificationService
{
    private readonly ISmtpSender _smtp;
    private readonly Dictionary<string, int> _pending = new();

    public EmailNotificationService(ISmtpSender smtp) => _smtp = smtp;

    public async Task NotifyAsync(string userId, string message)
    {
        _pending[userId] = _pending.GetValueOrDefault(userId) + 1;
        await _smtp.SendAsync(userId, "Notification", message);
        _pending[userId]--;
    }

    public async Task NotifyGroupAsync(string group, string message)
    {
        foreach (var member in await _smtp.MembersAsync(group)) await NotifyAsync(member, message);
    }

    public Task<int> PendingCountAsync(string userId) => Task.FromResult(_pending.GetValueOrDefault(userId));
}

public class MemoryCacheService : ICacheService
{
    private readonly IMemoryCache _cache;

    public MemoryCacheService(IMemoryCache cache) => _cache = cache;

    public T? Get<T>(string key) => _cache.TryGetValue(key, out T? value) ? value : default;

    public void Set<T>(string key, T value, TimeSpan? ttl = null) => _cache.Set(key, value, ttl ?? TimeSpan.FromMinutes(5));

    public void Remove(string key) => _cache.Remove(key);

    public void RemoveByPrefix(string prefix)
    {
        throw new NotSupportedException("IMemoryCache cannot enumerate keys");
    }
}

public class NullCacheService : ICacheService
{
    public T? Get<T>(string key) => default;
    public void Set<T>(string key, T value, TimeSpan? ttl = null) { }
    public void Remove(string key) { }
    public void RemoveByPrefix(string prefix) { }
}

public class LocalFileStorage : IFileStorage
{
    private readonly string _root;

    public LocalFileStorage(string root) => _root = root;

    public async Task<string> SaveAsync(Stream content, string fileName)
    {
        var path = Path.Combine(_root, $"{Guid.NewGuid():N}-{fileName}");
        await using var file = File.Create(path);
        await content.CopyToAsync(file);
        return path;
    }

    public Task<Stream> OpenAsync(string path) => Task.FromResult<Stream>(File.OpenRead(path));

    public Task DeleteAsync(string path)
    {
        File.Delete(path);
        return Task.CompletedTask;
    }

    public Uri GetPublicUrl(string path) => throw new NotImplementedException();
}

public class SystemDateTimeProvider : IDateTimeProvider
{
    public DateTime UtcNow => DateTime.UtcNow;
    public DateOnly Today => DateOnly.FromDateTime(DateTime.UtcNow);
}

public class FlatRateShipping : IShippingCalculator
{
    private readonly decimal _perKg;

    public FlatRateShipping(decimal perKg) => _perKg = perKg;

    public decimal Quote(string country, decimal weightKg) => Math.Round(weightKg * _perKg, 2);

    public IEnumerable<string> Carriers(string country) => new[] { "PostNL" };

    public DateOnly EstimateDelivery(string country, DateOnly shipped)
    {
        if (country != "NL")
        {
            throw new NotSupportedException($"no estimate outside NL ({country})");
        }
        return shipped.AddDays(2);
    }
}
