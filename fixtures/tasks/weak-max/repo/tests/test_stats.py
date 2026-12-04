from stats import max_of


def test_single_value():
    assert max_of([4]) == 4
