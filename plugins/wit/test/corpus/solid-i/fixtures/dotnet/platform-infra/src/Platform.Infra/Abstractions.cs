namespace Platform.Infra;

public interface IMessageBus
{
    Task PublishAsync<T>(string topic, T message, CancellationToken ct = default);
    IDisposable Subscribe<T>(string topic, Func<T, Task> handler);
    Task<long> LagAsync(string topic);
}

public interface IBlobStore
{
    Task UploadAsync(string container, string name, Stream data);
    Task<Stream?> DownloadAsync(string container, string name);
    Task DeleteAsync(string container, string name);
    IAsyncEnumerable<string> ListAsync(string container, string prefix = "");
    Task<Uri> GetSasUriAsync(string container, string name, TimeSpan validFor);
}

public interface IDistributedLock
{
    Task<IAsyncDisposable?> TryAcquireAsync(string name, TimeSpan timeout);
    Task ReleaseAllAsync();
    bool IsHeld(string name);
}

public interface ISecretProvider
{
    string? Get(string name);
    Task<string?> GetAsync(string name);
    void Invalidate(string name);
}

public interface IMetrics
{
    void Increment(string name, long by = 1, params (string Key, string Value)[] tags);
    void Gauge(string name, double value);
    void Histogram(string name, double value);
    IDisposable Time(string name);
}
