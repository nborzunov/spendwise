from main import main


def test_bot_entrypoint_is_retired() -> None:
    try:
        main()
    except SystemExit as error:
        assert error.code == 1
        return
    raise AssertionError("expected SystemExit")
