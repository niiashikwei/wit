using System.Runtime.CompilerServices;
using Azure.Storage.Blobs;
using Azure.Storage.Sas;

namespace Platform.Infra.Storage;

public class AzureBlobStore : IBlobStore
{
    private readonly BlobServiceClient _service;

    public AzureBlobStore(BlobServiceClient service) => _service = service;

    public async Task UploadAsync(string container, string name, Stream data) =>
        await _service.GetBlobContainerClient(container).GetBlobClient(name).UploadAsync(data, overwrite: true);

    public async Task<Stream?> DownloadAsync(string container, string name)
    {
        var blob = _service.GetBlobContainerClient(container).GetBlobClient(name);
        return await blob.ExistsAsync() ? (await blob.DownloadStreamingAsync()).Value.Content : null;
    }

    public Task DeleteAsync(string container, string name) =>
        _service.GetBlobContainerClient(container).DeleteBlobIfExistsAsync(name);

    public async IAsyncEnumerable<string> ListAsync(string container, string prefix = "")
    {
        await foreach (var item in _service.GetBlobContainerClient(container).GetBlobsAsync(prefix: prefix)) yield return item.Name;
    }

    public Task<Uri> GetSasUriAsync(string container, string name, TimeSpan validFor) =>
        Task.FromResult(_service.GetBlobContainerClient(container).GetBlobClient(name).GenerateSasUri(BlobSasPermissions.Read, DateTimeOffset.UtcNow + validFor));
}

public class DiskBlobStore : IBlobStore
{
    private readonly string _root;

    public DiskBlobStore(string root) => _root = root;

    public async Task UploadAsync(string container, string name, Stream data)
    {
        Directory.CreateDirectory(Path.Combine(_root, container));
        await using var file = File.Create(Path.Combine(_root, container, name));
        await data.CopyToAsync(file);
    }

    public Task<Stream?> DownloadAsync(string container, string name)
    {
        var path = Path.Combine(_root, container, name);
        return Task.FromResult<Stream?>(File.Exists(path) ? File.OpenRead(path) : null);
    }

    public Task DeleteAsync(string container, string name)
    {
        File.Delete(Path.Combine(_root, container, name));
        return Task.CompletedTask;
    }

    public async IAsyncEnumerable<string> ListAsync(string container, string prefix = "")
    {
        foreach (var f in Directory.EnumerateFiles(Path.Combine(_root, container), prefix + "*")) yield return Path.GetFileName(f);
        await Task.CompletedTask;
    }

    public Task<Uri> GetSasUriAsync(string container, string name, TimeSpan validFor) => throw new NotSupportedException("local disk has no SAS");
}

public class RedisLock : IDistributedLock
{
    private readonly StackExchange.Redis.IDatabase _db;
    private readonly HashSet<string> _held = new();

    public RedisLock(StackExchange.Redis.IDatabase db) => _db = db;

    public async Task<IAsyncDisposable?> TryAcquireAsync(string name, TimeSpan timeout)
    {
        if (!await _db.LockTakeAsync(name, Environment.MachineName, timeout)) return null;
        _held.Add(name);
        return new Release(this, name);
    }

    public Task ReleaseAllAsync()
    {
        throw new NotImplementedException();
    }

    public bool IsHeld(string name) => _held.Contains(name);

    private sealed record Release(RedisLock Owner, string Name) : IAsyncDisposable
    {
        public async ValueTask DisposeAsync()
        {
            await Owner._db.LockReleaseAsync(Name, Environment.MachineName);
            Owner._held.Remove(Name);
        }
    }
}

public class EnvironmentSecretProvider : ISecretProvider
{
    public string? Get(string name) => Environment.GetEnvironmentVariable(name);

    public Task<string?> GetAsync(string name) => Task.FromResult(Get(name));

    public void Invalidate(string name)
    {
    }
}

public class KeyVaultSecretProvider : ISecretProvider
{
    private readonly Azure.Security.KeyVault.Secrets.SecretClient _client;
    private readonly Dictionary<string, string> _cache = new();

    public KeyVaultSecretProvider(Azure.Security.KeyVault.Secrets.SecretClient client) => _client = client;

    public string? Get(string name) => GetAsync(name).GetAwaiter().GetResult();

    public async Task<string?> GetAsync(string name)
    {
        if (_cache.TryGetValue(name, out var v)) return v;
        var secret = await _client.GetSecretAsync(name);
        return _cache[name] = secret.Value.Value;
    }

    public void Invalidate(string name) => _cache.Remove(name);
}
