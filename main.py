import logging

from dotenv import load_dotenv

from finance_tracker.bot import FinanceTrackerBot
from finance_tracker.config import Settings


def main() -> None:
    logging.basicConfig(
        level=logging.INFO,
        format="%(levelname)s %(name)s: %(message)s",
    )
    load_dotenv()
    try:
        settings = Settings.from_env()
        bot = FinanceTrackerBot(settings)
        bot.run()
    except Exception:
        logging.exception("Bot process crashed")
        raise


if __name__ == "__main__":
    main()
