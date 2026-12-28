using MongoDB.Bson;
using MongoDB.Bson.Serialization.Attributes;

namespace Legacy.Mongo
{
    public class Customer
    {
        [BsonId]
        public ObjectId Id { get; set; }

        [BsonElement("name")]
        public string Name { get; set; }

        public List<Order> Orders { get; set; }
    }

    public class Order
    {
        public decimal Total { get; set; }
    }
}
