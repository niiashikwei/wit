using Reports;

namespace Reports.Tests
{
    public class FakeRenderer : ReportRenderer
    {
        public string? Last;

        public override string Render(Report report) => Last = "fake";

        public override void Export(Report report, string path) { }
    }
}
