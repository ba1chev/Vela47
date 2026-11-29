from app.intelligence.text import shorten


class TestShorten:
    def test_a_text_within_the_limit_is_returned_as_it_is(self):
        assert shorten("short", 5) == "short"

    def test_a_longer_text_is_cut_to_the_limit_with_an_ellipsis(self):
        result = shorten("one two three four", 10)
        assert result == "one two t…" and len(result) == 10

    def test_trailing_spaces_before_the_cut_are_dropped(self):
        assert shorten("abcd    efgh", 6) == "abcd…"
