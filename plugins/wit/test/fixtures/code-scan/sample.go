// Go fixture: hand counts sit beside each row of the table in code-scan.test.ts.
package main

import "fmt"

type Shape interface {
	Area() float64
}

func (s *Square) Area() float64 {
	return s.side * s.side
}

func classify(n int, tags []string) (string, error) {
	if n < 0 || n > 100 {
		return "", fmt.Errorf("bad: %d", n)
	}
	for _, t := range tags {
		switch t {
		case "a", "b":
			n++
		case "c":
			n--
		default:
		}
	}
	raw := `if for case && ||`
	return raw, nil
}

func pump(in <-chan int, done chan struct{}) interface{} {
	worker := func(v int) bool {
		return v > 0 && v < 10
	}
	for {
		select {
		case v := <-in:
			if worker(v) {
				continue
			}
		case <-done:
			return nil
		}
	}
}

func Map[T any, U any](xs []T, f func(T) U) []U {
	return nil
}
