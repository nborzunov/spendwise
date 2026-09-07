import logging
import sys


def main() -> None:
    logging.basicConfig(
        level=logging.INFO,
        format="%(levelname)s %(name)s: %(message)s",
    )
    logging.error(
        "The Telegram bot is retired. The product is the PWA at http://127.0.0.1:5173/ "
        "(npm run dev --workspace=@finance-tracker/api and npm run dev --workspace=@finance-tracker/web). "
        "Dump operator books with: python -m finance_tracker.dump_books"
    )
    sys.exit(1)


if __name__ == "__main__":
    main()
