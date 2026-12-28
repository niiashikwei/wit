using System;

namespace Library.Model
{
    public class Loan
    {
        public int Id { get; set; }
        public DateTime LentOn { get; set; }
        public DateTime? ReturnedOn { get; set; }

        public int MemberId { get; set; }
        public Member Member { get; set; }

        public LibraryItem Item { get; set; }

        public bool IsOverdue(DateTime today) => ReturnedOn == null && (today - LentOn).TotalDays > 21;
    }
}
