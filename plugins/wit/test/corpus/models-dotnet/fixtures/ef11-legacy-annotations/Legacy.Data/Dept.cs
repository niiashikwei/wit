namespace Legacy.Data
{
    using System.Collections.Generic;
    using System.ComponentModel.DataAnnotations;
    using System.ComponentModel.DataAnnotations.Schema;

    [TableAttribute("tbl_Dept", Schema = "hr")]
    public class Dept
    {
        [Key]
        [Column("dept_id")]
        public int Code { get; set; }

        [Column("dept_nm")]
        public string Title { get; set; }

        public virtual ICollection<Employee> Employees { get; set; }
    }
}
