from calc import add


def test_add_values():
    assert add(2, 3) == 5
    assert add(-2, 3) == 1
    assert add(10, 0) == 10
    assert add(0.5, 0.25) == 0.75
    assert add(7, 7) == 14
