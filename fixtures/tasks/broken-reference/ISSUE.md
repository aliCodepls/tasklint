# `greet` forgets the exclamation mark

`greet("Ada")` returns `"Hello, Ada"` but the product copy says it must be `"Hello, Ada!"`.
Names should be stripped of surrounding whitespace before formatting, so `greet("  Ada ")` gives
the same result.
