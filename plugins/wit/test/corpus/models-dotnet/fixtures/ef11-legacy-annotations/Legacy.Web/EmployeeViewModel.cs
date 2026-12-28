namespace Legacy.Web
{
    using System.ComponentModel.DataAnnotations;

    public class EmployeeViewModel
    {
        [Display(Name = "Employee")]
        public string Name { get; set; }

        [Display(Name = "Department")]
        public string Department { get; set; }
    }
}
