using System;
using System.ComponentModel.DataAnnotations.Schema;

namespace Reporting.Model
{
    public class Sale
    {
        public long Id { get; set; }
        public int RegionId { get; set; }
        public Region Region { get; set; }
        public decimal Amount { get; set; }
        public DateTime SoldAt { get; set; }
        public CachedSummary? Cache { get; set; }
        public ImportBatch? Batch { get; set; }
    }

    [NotMapped]
    public class CachedSummary
    {
        public int Id { get; set; }
        public string Json { get; set; }
    }

    public class ImportBatch
    {
        public int Id { get; set; }
        public string FileName { get; set; }
    }
}
