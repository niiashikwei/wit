using System;
using System.IO;
using System.Text;

namespace Reports
{
    public class ReportRenderer
    {
        public virtual string Render(Report report)
        {
            var sb = new StringBuilder();
            foreach (var row in report.Rows) sb.AppendLine(string.Join(",", row));
            OnRendered();
            return sb.ToString();
        }

        public virtual void Export(Report report, string path)
        {
            File.WriteAllText(path, Render(report));
        }

        protected virtual void OnRendered() { }
    }

    public class PlainTextRenderer : ReportRenderer
    {
        public override void Export(Report report, string path) { }

        protected override void OnRendered() => throw new NotImplementedException();
    }

    public class HtmlRenderer : ReportRenderer
    {
        public override string Render(Report report)
        {
            var body = base.Render(report);
            return $"<pre>{body}</pre>";
        }
    }

    public class LegacyRenderer : ReportRenderer
    {
        [Obsolete("use HtmlRenderer")]
        public override string Render(Report report)
        {
            throw new NotSupportedException();
        }

        public override void Export(Report report, string path) =>
            throw new NotImplementedException($"legacy export to {path}");
    }
}
