using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using Microsoft.Extensions.Hosting;

namespace Platform.Infra.Hosting;

public sealed class OutboxRelay : IHostedService
{
    private readonly IMessageBus _bus;
    private Timer? _timer;

    public OutboxRelay(IMessageBus bus) => _bus = bus;

    public Task StartAsync(CancellationToken cancellationToken)
    {
        _timer = new Timer(_ => _ = _bus.PublishAsync("outbox.tick", DateTime.UtcNow), null, TimeSpan.Zero, TimeSpan.FromSeconds(5));
        return Task.CompletedTask;
    }

    public Task StopAsync(CancellationToken cancellationToken)
    {
        _timer?.Dispose();
        return Task.CompletedTask;
    }
}

public sealed class WarmupService : IHostedService
{
    private readonly IServiceProvider _services;

    public WarmupService(IServiceProvider services) => _services = services;

    public async Task StartAsync(CancellationToken cancellationToken)
    {
        foreach (var t in new[] { typeof(IBlobStore), typeof(IMessageBus) }) _services.GetService(t);
        await Task.Delay(10, cancellationToken);
    }

    public Task StopAsync(CancellationToken cancellationToken) => throw new NotImplementedException();
}

public sealed class DatabaseHealthCheck : IHealthCheck
{
    private readonly Func<CancellationToken, Task<bool>> _ping;

    public DatabaseHealthCheck(Func<CancellationToken, Task<bool>> ping) => _ping = ping;

    public async Task<HealthCheckResult> CheckHealthAsync(HealthCheckContext context, CancellationToken cancellationToken = default) =>
        await _ping(cancellationToken) ? HealthCheckResult.Healthy() : HealthCheckResult.Unhealthy("database did not answer");
}

public sealed class CorrelationIdMiddleware : IMiddleware
{
    public async Task InvokeAsync(HttpContext context, RequestDelegate next)
    {
        var id = context.Request.Headers["X-Correlation-Id"].FirstOrDefault() ?? Guid.NewGuid().ToString("N");
        context.Response.Headers["X-Correlation-Id"] = id;
        await next(context);
    }
}
