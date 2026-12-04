from pathlib import Path

from checks import is_even


def test_values():
    assert is_even(0) and is_even(-2) and not is_even(7)


def test_depends_on_previous_runs():
    marker = Path(".run-count")
    runs = int(marker.read_text()) if marker.exists() else 0
    marker.write_text(str(runs + 1))
    assert runs % 2 == 0
