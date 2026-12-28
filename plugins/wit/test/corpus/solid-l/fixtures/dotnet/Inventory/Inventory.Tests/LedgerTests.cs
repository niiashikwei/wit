using Inventory.Core.Ledgers;
using Xunit;

namespace Inventory.Tests
{
    internal class StubLedger : StockLedger
    {
        public override void Add(Item item) { }

        public override decimal Total() => throw new NotImplementedException();
    }

    public class LedgerTests
    {
        [Fact]
        public void A_stub_ledger_ignores_adds()
        {
            var l = new StubLedger();
            l.Add(new Item("A", 1));
        }
    }
}
