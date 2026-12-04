from greeting import greet


def test_strips_whitespace():
    assert greet("  Ada ") == "Hello, Ada!"
