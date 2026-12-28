using System;

namespace Inventory.Core.Ledgers
{
    /// <summary>A closed year's ledger: it can be read and totalled, never changed.</summary>
    public class ArchivedLedger : StockLedger
    {
        public override void Add(Item item) => throw new NotSupportedException("archived ledgers are closed");

        public override void Remove(Item item)
        {
            throw new NotImplementedException();
        }

        public override void Adjust(string sku, int delta) =>
            throw new NotSupportedException();
    }

    public class ConsignmentLedger : StockLedger
    {
        // Consigned stock is returned to the owner, not removed.
        public override void Remove(Item item) { }
    }

    public class AuditedLedger : StockLedger
    {
        private readonly IAuditSink _sink;

        public AuditedLedger(IAuditSink sink) => _sink = sink;

        public override void Add(Item item)
        {
            _sink.Write($"add {item.Sku}");
            base.Add(item);
        }

        public override void Remove(Item item)
        {
            if (item.Locked) throw new NotSupportedException("locked items stay");
            base.Remove(item);
        }
    }

    public class WarehouseLedger : StockLedger
    {
        public override void Reconcile() => throw new NotImplementedException();
    }
}
