// Rust fixture: hand counts sit beside each row of the table in code-scan.test.ts.
use std::fmt;

/* outer /* nested */ still a comment if */
pub trait Shape {
    fn area(&self) -> f64;
    fn name(&self) -> &'static str { "shape" }
}

impl<'a> Parser<'a> {
    pub fn parse(&mut self, input: &'a str, strict: bool) -> Result<Vec<Token>, Error> {
        let raw = r#"if "x" && y"#;
        let mut out = Vec::new();
        for c in input.chars() {
            match c {
                '{' | '}' => out.push(Token::Brace),
                x if x.is_ascii_digit() && strict => out.push(Token::Digit),
                _ => {}
            }
        }
        let ok = self.check()?;
        let f = |a: i32| a > 0 || a < -10;
        if ok { Ok(out) } else if strict { Err(Error::Strict) } else { Ok(vec![]) }
    }
}

fn apply<F>(f: F) -> bool
where
    F: Fn(i32) -> bool,
{
    f(1)
}
