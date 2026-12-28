using Dapper.Contrib.Extensions;

namespace Legacy.Dapper
{
    [Table("Users")]
    public class UserRow
    {
        [Key]
        public int Id { get; set; }
        public string Login { get; set; }
        [Write(false)]
        public string Display { get; set; }
    }
}
