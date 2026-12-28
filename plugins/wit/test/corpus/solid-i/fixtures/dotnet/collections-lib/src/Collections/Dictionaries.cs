using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics.CodeAnalysis;

namespace Collections
{
    public class EnvironmentDictionary : IDictionary<string, string>
    {
        public string this[string key]
        {
            get => Environment.GetEnvironmentVariable(key) ?? throw new KeyNotFoundException(key);
            set => Environment.SetEnvironmentVariable(key, value);
        }

        public ICollection<string> Keys => throw new NotImplementedException();
        public ICollection<string> Values => throw new NotImplementedException();
        public int Count => Environment.GetEnvironmentVariables().Count;
        public bool IsReadOnly => false;

        public void Add(string key, string value) => Environment.SetEnvironmentVariable(key, value);
        public void Add(KeyValuePair<string, string> item) => Add(item.Key, item.Value);
        public void Clear() => throw new NotSupportedException("refusing to clear the environment");
        public bool Contains(KeyValuePair<string, string> item) => TryGetValue(item.Key, out var v) && v == item.Value;
        public bool ContainsKey(string key) => Environment.GetEnvironmentVariable(key) is not null;
        public void CopyTo(KeyValuePair<string, string>[] array, int arrayIndex) => throw new NotImplementedException();

        public IEnumerator<KeyValuePair<string, string>> GetEnumerator()
        {
            foreach (DictionaryEntry e in Environment.GetEnvironmentVariables())
                yield return new KeyValuePair<string, string>((string)e.Key, (string?)e.Value ?? "");
        }

        public bool Remove(string key)
        {
            var had = ContainsKey(key);
            Environment.SetEnvironmentVariable(key, null);
            return had;
        }

        public bool Remove(KeyValuePair<string, string> item) => Contains(item) && Remove(item.Key);

        public bool TryGetValue(string key, [MaybeNullWhen(false)] out string value)
        {
            value = Environment.GetEnvironmentVariable(key);
            return value is not null;
        }

        IEnumerator IEnumerable.GetEnumerator() => GetEnumerator();
    }

    public sealed class Lease : IDisposable, IAsyncDisposable
    {
        private readonly Action _release;
        private bool _disposed;

        public Lease(Action release) => _release = release;

        public void Dispose()
        {
            if (_disposed) return;
            _disposed = true;
            _release();
        }

        public ValueTask DisposeAsync()
        {
            Dispose();
            return ValueTask.CompletedTask;
        }
    }

    public class ThrottledStream : System.IO.Stream
    {
        private readonly System.IO.Stream _inner;

        public ThrottledStream(System.IO.Stream inner) => _inner = inner;

        public override bool CanRead => _inner.CanRead;
        public override bool CanSeek => false;
        public override bool CanWrite => false;
        public override long Length => _inner.Length;
        public override long Position { get => _inner.Position; set => throw new NotSupportedException(); }
        public override void Flush() { }
        public override int Read(byte[] buffer, int offset, int count) => _inner.Read(buffer, offset, Math.Min(count, 4096));
        public override long Seek(long offset, System.IO.SeekOrigin origin) => throw new NotSupportedException();
        public override void SetLength(long value) => throw new NotSupportedException();
        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
    }
}
