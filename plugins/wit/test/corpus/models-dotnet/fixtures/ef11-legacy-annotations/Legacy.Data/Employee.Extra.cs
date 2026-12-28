namespace Legacy.Data
{
    using System.ComponentModel.DataAnnotations.Schema;

    public partial class Employee
    {
        [Column("badge_no")]
        public string Badge { get; set; }
    }
}
