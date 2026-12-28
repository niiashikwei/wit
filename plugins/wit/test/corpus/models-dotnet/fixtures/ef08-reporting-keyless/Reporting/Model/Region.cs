using System.Collections.Generic;

namespace Reporting.Model
{
    public class Region
    {
        public int RegionId { get; set; }
        public string Name { get; set; }
        public string Code { get; set; }
        public ICollection<Sale> Sales { get; set; }
    }

    public class Store
    {
        public int Id { get; set; }
        public string Name { get; set; }
        public int RegionId { get; set; }
        public Region Region { get; set; }
    }
}
