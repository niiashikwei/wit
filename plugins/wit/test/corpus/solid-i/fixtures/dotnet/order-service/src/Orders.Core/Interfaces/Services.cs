namespace Orders.Core.Interfaces
{
    public interface IPaymentService
    {
        Task<string> ChargeAsync(decimal amount, string currency, string token);
        Task RefundAsync(string chargeId, decimal? amount = null);
        Task<bool> VerifyAsync(string chargeId);
    }

    public interface INotificationService
    {
        Task NotifyAsync(string userId, string message);
        Task NotifyGroupAsync(string group, string message);
        Task<int> PendingCountAsync(string userId);
    }

    public interface ICacheService
    {
        T? Get<T>(string key);
        void Set<T>(string key, T value, TimeSpan? ttl = null);
        void Remove(string key);
        void RemoveByPrefix(string prefix);
    }

    public interface IFileStorage
    {
        Task<string> SaveAsync(Stream content, string fileName);
        Task<Stream> OpenAsync(string path);
        Task DeleteAsync(string path);
        Uri GetPublicUrl(string path);
    }

    public interface IDateTimeProvider
    {
        DateTime UtcNow { get; }
        DateOnly Today { get; }
    }

    public interface IShippingCalculator
    {
        decimal Quote(string country, decimal weightKg);
        IEnumerable<string> Carriers(string country);
        DateOnly EstimateDelivery(string country, DateOnly shipped);
    }
}
