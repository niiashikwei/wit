using Inventory.Core.Domain.Model;
using NUnit.Framework;

namespace Inventory.Core.Tests.Domain;

public class ProductTests
{
    [Test]
    public void Discontinue_marks_the_product()
    {
        var p = new Product(new ProductId(1), new Sku("a"), "lamp");
        p.Discontinue();
        Assert.That(p.Discontinued, Is.True);
    }
}
