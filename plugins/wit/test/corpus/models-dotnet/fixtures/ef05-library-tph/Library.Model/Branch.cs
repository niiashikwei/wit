using System.Collections.Generic;

namespace Library.Model
{
    public class Branch
    {
        public int Id { get; set; }
        public string City { get; set; }
        public List<Staff> Staff { get; set; } = new List<Staff>();
    }

    public class Staff
    {
        public int Id { get; set; }
        public string FullName { get; set; }
    }
}
