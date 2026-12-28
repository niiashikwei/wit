using System;
using Microsoft.EntityFrameworkCore;

namespace Reporting.Model
{
    public class RegionTotal
    {
        public string RegionName { get; set; }
        public decimal Total { get; set; }
    }

    public class TopProduct
    {
        public string Name { get; set; }
        public int Units { get; set; }
    }

    public class DailyStat
    {
        public DateTime Day { get; set; }
        public int Orders { get; set; }
    }

    [Keyless]
    public class MonthlyRollup
    {
        public int Month { get; set; }
        public decimal Amount { get; set; }
    }
}
