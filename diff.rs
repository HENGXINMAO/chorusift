//! Exact minimum insert/delete line diff. The caller interns lines across a pair.
//! The Wasm interface exchanges only integers and never exposes pointers.
use std::cell::RefCell;

const MAX: usize = 4096;

#[derive(Default)]
struct Engine {
    text: [Vec<u32>; 2],
    // Half-open intervals (old start, old end, new start, new end).
    runs: Vec<[u32; 4]>,
}

impl Engine {
    fn solve(&mut self, remaining: usize) -> i32 {
        self.runs.clear();
        let [a, b] = &self.text;
        let start = a.iter().zip(b).take_while(|(x, y)| x == y).count();
        let tail = a[start..]
            .iter()
            .rev()
            .zip(b[start..].iter().rev())
            .take_while(|(x, y)| x == y)
            .count();
        let x = &a[start..a.len() - tail];
        let y = &b[start..b.len() - tail];
        let (m, n) = (x.len(), y.len());
        let stride = n + 1;
        let cells = (m + 1) * stride;
        if cells > remaining || cells > 4_500_000 {
            return -1;
        }
        // L[i,j] is the LCS length of x[i..] and y[j..].
        let mut l = vec![0u16; cells];
        for i in (0..m).rev() {
            for j in (0..n).rev() {
                let k = i * stride + j;
                l[k] = if x[i] == y[j] {
                    1 + l[k + stride + 1]
                } else {
                    l[k + stride].max(l[k + 1])
                };
            }
        }
        let (mut i, mut j) = (0, 0);
        while i < m || j < n {
            if i < m && j < n && x[i] == y[j] {
                i += 1;
                j += 1;
                continue;
            }
            let (first, second) = (i, j);
            while i < m || j < n {
                if i < m && j < n && x[i] == y[j] {
                    break;
                }
                let k = i * stride + j;
                // Prefer a deletion on equal-length paths for stable evidence.
                if j == n || (i < m && l[k + stride] >= l[k + 1]) {
                    i += 1
                } else {
                    j += 1
                }
            }
            self.runs
                .push([first, i, second, j].map(|p| (p + start) as u32));
        }
        cells as i32
    }
}

thread_local! {static STATE:RefCell<Engine>=RefCell::default();}

#[unsafe(no_mangle)]
pub extern "C" fn reset() {
    STATE.with_borrow_mut(|e| {
        for t in &mut e.text {
            t.clear()
        }
        e.runs.clear()
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn push(side: usize, id: u32) -> i32 {
    STATE.with_borrow_mut(|e| {
        if side > 1 || e.text[side].len() >= MAX {
            return -1;
        }
        e.text[side].push(id);
        0
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn solve(budget: usize) -> i32 {
    STATE.with_borrow_mut(|e| e.solve(budget))
}

#[unsafe(no_mangle)]
pub extern "C" fn count() -> usize {
    STATE.with_borrow(|e| e.runs.len())
}

#[unsafe(no_mangle)]
pub extern "C" fn at(run: usize, field: usize) -> i32 {
    STATE.with_borrow(|e| {
        e.runs
            .get(run)
            .and_then(|v| v.get(field))
            .map_or(-1, |&p| p as i32)
    })
}
