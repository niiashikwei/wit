using System.Collections.Concurrent;
using Azure.Messaging.ServiceBus;

namespace Platform.Infra.Messaging
{
    public class InProcessBus : IMessageBus
    {
        private readonly ConcurrentDictionary<string, List<Func<object, Task>>> _handlers = new();

        public async Task PublishAsync<T>(string topic, T message, CancellationToken ct = default)
        {
            if (_handlers.TryGetValue(topic, out var list))
                foreach (var h in list) await h(message!);
        }

        public IDisposable Subscribe<T>(string topic, Func<T, Task> handler)
        {
            Func<object, Task> wrapped = m => handler((T)m);
            _handlers.GetOrAdd(topic, _ => new()).Add(wrapped);
            return new Unsubscriber(() => _handlers[topic].Remove(wrapped));
        }

        public Task<long> LagAsync(string topic) => Task.FromResult(0L);

        private sealed class Unsubscriber : IDisposable
        {
            private readonly Action _undo;
            public Unsubscriber(Action undo) => _undo = undo;
            public void Dispose() => _undo();
        }
    }

    public class ServiceBusMessageBus : IMessageBus, IAsyncDisposable
    {
        private readonly ServiceBusClient _client;

        public ServiceBusMessageBus(ServiceBusClient client) => _client = client;

        public async Task PublishAsync<T>(string topic, T message, CancellationToken ct = default)
        {
            await using var sender = _client.CreateSender(topic);
            await sender.SendMessageAsync(new ServiceBusMessage(BinaryData.FromObjectAsJson(message)), ct);
        }

        public IDisposable Subscribe<T>(string topic, Func<T, Task> handler)
        {
            throw new NotSupportedException("use a ServiceBusProcessor hosted service to subscribe");
        }

        public Task<long> LagAsync(string topic)
        {
            throw new NotImplementedException();
        }

        public ValueTask DisposeAsync() => _client.DisposeAsync();
    }

    public class StatsdMetrics : IMetrics
    {
        private readonly System.Net.Sockets.UdpClient _udp;

        public StatsdMetrics(string host, int port) => _udp = new System.Net.Sockets.UdpClient(host, port);

        public void Increment(string name, long by = 1, params (string Key, string Value)[] tags) => Send($"{name}:{by}|c");

        public void Gauge(string name, double value) => Send($"{name}:{value}|g");

        public void Histogram(string name, double value) => Send($"{name}:{value}|h");

        public IDisposable Time(string name) => throw new NotImplementedException();

        private void Send(string line)
        {
            var bytes = System.Text.Encoding.ASCII.GetBytes(line);
            _udp.Send(bytes, bytes.Length);
        }
    }

    public class NoopMetrics : IMetrics
    {
        public void Increment(string name, long by = 1, params (string Key, string Value)[] tags) { }
        public void Gauge(string name, double value) { }
        public void Histogram(string name, double value) { }
        public IDisposable Time(string name) => NoopTimer.Instance;

        private sealed class NoopTimer : IDisposable
        {
            public static readonly NoopTimer Instance = new();
            public void Dispose() { }
        }
    }
}
