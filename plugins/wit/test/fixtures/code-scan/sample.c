/* C fixture: hand counts sit beside each row of the table in code-scan.test.ts. */
#include <stdio.h>
#define MAX(a, b) ((a) > (b) ? (a) : (b))
#if defined(FOO) && !defined(BAR)
#endif

static int clamp(int v, int lo, int hi)
{
    if (v < lo) return lo;
    else if (v > hi) return hi;
    return v;
}

int main(void) {
    int n = 0;
    char c = '"';
    const char *s = "if (x) { } && ||";
    while (n < 10 && s[n]) {
        switch (s[n]) {
        case 'a': n += 2; break;
        case '\'': goto done;
        default: n++;
        }
    }
done:
    return n > 5 ? 1 : 0;
}
