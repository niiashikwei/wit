using System;
using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace Billing
{
    [Table("invoices", Schema = "billing")]
    public class Invoice
    {
        [Key]
        [Column("invoice_no")]
        public long Number { get; set; }

        public int AccountRef { get; set; }

        [ForeignKey(nameof(AccountRef))]
        public Account Account { get; set; }

        public DateOnly IssuedOn { get; set; }

        [ForeignKey(nameof(Currency))]
        [StringLength(3)]
        public string CurrencyCode { get; set; }

        public Currency Currency { get; set; }

        public decimal Total { get; set; }

        [NotMapped]
        public bool IsOverdue { get; set; }
    }
}
