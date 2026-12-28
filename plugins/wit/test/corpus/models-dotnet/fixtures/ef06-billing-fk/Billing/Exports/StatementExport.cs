using System.ComponentModel.DataAnnotations.Schema;

namespace Billing.Exports
{
    [Table("statements", Schema = "billing")]
    public class StatementExport
    {
        public int AccountNumber { get; set; }
        public string Pdf { get; set; }
    }
}
