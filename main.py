from dotenv import load_dotenv

from finance_tracker.bot import FinanceTrackerBot
from finance_tracker.config import Settings


def main() -> None:
    load_dotenv()
    settings = Settings.from_env()
    bot = FinanceTrackerBot(settings)
    bot.run()


if __name__ == "__main__":
    main()
