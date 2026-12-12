// C# fixture: hand counts sit beside each row of the table in code-scan.test.ts.
using System;

namespace Demo
{
    public class Repo<T> : Base where T : class
    {
        public Repo(string name) : base(name) { }

        public int Count(T? item, int max = 10)
        {
            var label = $"if {item?.ToString() ?? "none"} while";
            var path = @"C:\if\for";
            foreach (var x in Items)
            {
                if (x is null || x.Hidden) continue;
                max = x.Size > max ? x.Size : max;
            }
            return item == null ? 0 : max;
        }

        public bool IsBig(int n) => n > 100 && n < 1000;

        string? Name { get { return _name ?? "x"; } }
    }
}
