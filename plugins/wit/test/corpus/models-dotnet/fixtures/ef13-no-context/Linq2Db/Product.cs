using LinqToDB.Mapping;

namespace Legacy.Linq2Db
{
    [Table(Name = "Products")]
    public class Product
    {
        [PrimaryKey, Identity]
        public int ProductID { get; set; }

        [Column(Name = "ProductName"), NotNull]
        public string Name { get; set; }
    }
}
