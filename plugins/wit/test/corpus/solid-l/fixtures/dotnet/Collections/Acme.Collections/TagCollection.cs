using System;
using System.Collections.ObjectModel;
using System.IO;

namespace Acme.Collections
{
    public class TagCollection : Collection<string>
    {
        public TagCollection(string[] tags) : base(tags) { }

        protected override void InsertItem(int index, string item) => throw new NotSupportedException("tags are fixed");

        protected override void RemoveItem(int index)
        {
            throw new NotSupportedException("tags are fixed");
        }
    }

    public sealed class ReadOnlyBufferStream : Stream
    {
        private readonly byte[] _data;
        private long _pos;

        public ReadOnlyBufferStream(byte[] data) => _data = data;

        public override bool CanRead => true;
        public override bool CanSeek => false;
        public override bool CanWrite => false;
        public override long Length => _data.Length;
        public override long Position { get => _pos; set => throw new NotSupportedException(); }

        public override int Read(byte[] buffer, int offset, int count)
        {
            var n = (int)Math.Min(count, _data.Length - _pos);
            Array.Copy(_data, _pos, buffer, offset, n);
            _pos += n;
            return n;
        }

        public override void Flush() { }

        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();

        public override void SetLength(long value) => throw new NotSupportedException();

        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
    }
}
