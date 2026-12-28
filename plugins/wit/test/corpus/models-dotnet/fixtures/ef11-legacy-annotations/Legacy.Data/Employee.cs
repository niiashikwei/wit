namespace Legacy.Data
{
    using System;
    using System.Collections.Generic;
    using System.ComponentModel.DataAnnotations;
    using System.ComponentModel.DataAnnotations.Schema;

    [Table(@"tbl_Employee")]
    public partial class Employee
    {
        [Key, Column("emp_id")]
        public int EmployeeId { get; set; }

        [Column("first_nm"), StringLength(40)]
        public string FirstName { get; set; }

        [System.ComponentModel.DataAnnotations.Schema.Column("last_nm")]
        public string LastName { get; set; }

        [ColumnAttribute("hire_dt", TypeName = "date")]
        public DateTime HireDate { get; set; }

        [Column("dept_id")]
        public int? DepartmentId { get; set; }

        [ForeignKey("DepartmentId")]
        public virtual Dept Department { get; set; }

        [Column("mgr_id")]
        public int? ManagerId { get; set; }

        [ForeignKey(nameof(ManagerId))]
        public virtual Employee Manager { get; set; }

        [InverseProperty(nameof(Manager))]
        public virtual ICollection<Employee> Reports { get; set; }

        #region computed
        [NotMapped]
        public string FullName { get { return FirstName + " " + LastName; } }
        #endregion
    }
}
