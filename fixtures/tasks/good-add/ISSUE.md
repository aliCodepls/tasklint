# `add()` returns the difference instead of the sum

`calc.add(2, 3)` returns `-1`. It should return `5`.

`add(a, b)` must return the sum of its two arguments for integers, floats and negative numbers.
It is used by the invoicing code, so results have to be exact for integers. Nothing else in the
module should change.
