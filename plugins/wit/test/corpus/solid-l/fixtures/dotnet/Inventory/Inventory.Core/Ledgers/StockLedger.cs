using System;
using System.Collections.Generic;
using System.Linq;

namespace Inventory.Core.Ledgers
{
    public record Item(string Sku, int Quantity, bool Locked = false);

    public class StockLedger
    {
        protected readonly List<Item> Items = new();

        public virtual void Add(Item item)
        {
            Items.Add(item);
        }

        public virtual void Remove(Item item)
        {
            Items.RemoveAll(i => i.Sku == item.Sku);
        }

        public virtual void Adjust(string sku, int delta)
        {
            var i = Items.FindIndex(x => x.Sku == sku);
            Items[i] = Items[i] with { Quantity = Items[i].Quantity + delta };
        }

        public virtual decimal Total() => Items.Sum(i => i.Quantity);

        public virtual void Reconcile() => throw new NotImplementedException();
    }

    public interface IAuditSink
    {
        void Write(string line);
    }

    public sealed class NullAuditSink : IAuditSink
    {
        public void Write(string line) { }
    }
}
