using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace Billing
{
    [Table("accounts", Schema = "billing")]
    public class Account
    {
        public Account() { Invoices = new List<Invoice>(); }

        [Key]
        public int AccountNumber { get; set; }

        [Column("holder_name")]
        [Required]
        public string Holder { get; set; }

        public decimal Balance { get; set; }

        public int Version;

        public ICollection<Invoice> Invoices { get; set; }
    }
}
