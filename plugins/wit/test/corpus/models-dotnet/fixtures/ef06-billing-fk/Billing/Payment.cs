using System.ComponentModel.DataAnnotations.Schema;

namespace Billing
{
    public enum PaymentMethod { Card, Transfer, Cash }

    [Table("payments")]
    public class Payment
    {
        public int Id { get; set; }

        [ForeignKey("Invoice")]
        public long InvoiceNumber { get; set; }
        public Invoice Invoice { get; set; }

        [Column("amount_cents")]
        public long AmountCents { get; set; }

        public PaymentMethod Method { get; set; }
    }

    public class Refund
    {
        public int Id { get; set; }

        public int PaymentId { get; set; }

        [ForeignKey("PaymentId")]
        public virtual Payment OriginalPayment { get; set; }

        public string Reason { get; set; }
    }

    public class Currency
    {
        [Key]
        [MaxLength(3)]
        public string Code { get; set; }

        public string Name { get; set; }
    }
}
