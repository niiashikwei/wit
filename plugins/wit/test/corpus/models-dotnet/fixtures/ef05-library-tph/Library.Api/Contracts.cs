namespace Library.Api
{
    public class LoanRequest
    {
        public int MemberId { get; set; }
        public int ItemId { get; set; }
    }

    public record MemberSummary(int Id, string Name, int ActiveLoans);
}
