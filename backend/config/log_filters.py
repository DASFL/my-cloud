import logging
import re
from urllib.parse import unquote


SHARE_PATH = re.compile(r"(/+api/+shared/)[^/\s?#\"']+", re.IGNORECASE)
TOKEN = re.compile(r"[A-Za-z0-9_-]{43,}")


def redact_message(message):
    # Nginx и Django могут записать исходный, а не нормализованный URI.
    for _ in range(8):
        decoded = unquote(message)
        if decoded == message:
            break
        message = decoded
    message = SHARE_PATH.sub(r"\1[redacted]", message)
    message = TOKEN.sub("[redacted]", message)
    message = re.sub(r"(?:%[0-9a-fA-F]{2})+", "[encoded]", message)
    return "".join(character if character.isprintable()
                   else ascii(character)[1:-1] for character in message)


class RedactShareTokens(logging.Filter):
    def filter(self, record):
        message = record.getMessage()
        redacted = redact_message(message)
        if redacted != message:
            record.msg = redacted
            record.args = ()
        return True


class SafeConsoleFormatter(logging.Formatter):
    def format(self, record):
        # exc_info форматируется после filters; маскируем и текст исключения.
        return redact_message(super().format(record))
