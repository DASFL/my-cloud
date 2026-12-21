"""Маскирование сообщений Nginx до записи в journal; Unix socket от systemd."""

import os
from pathlib import Path
import re
import socket
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from config.log_filters import redact_message

MAX_MESSAGE_BYTES = 8192


def sanitize(message):
    # Удаляем весь request-контекст, даже с некорректными кавычками и переводами строк.
    message = re.sub(
        r'\b(request|upstream|referrer): .*',
        r'\1: "[redacted]"', message, flags=re.IGNORECASE | re.DOTALL,
    )
    return redact_message(message)


def receive(source, output):
    while True:
        message = source.recv(MAX_MESSAGE_BYTES + 1)
        if len(message) > MAX_MESSAGE_BYTES:
            safe = "nginx log message discarded: exceeds 8192 bytes"
        else:
            safe = sanitize(message.decode("utf-8", errors="replace"))[:8192]
        output.write(safe + "\n")
        output.flush()


if __name__ == "__main__":
    if os.environ.get("LISTEN_PID") != str(os.getpid()) or os.environ.get("LISTEN_FDS") != "1":
        raise SystemExit("Expected one systemd Unix datagram socket")
    with socket.socket(fileno=3) as source:
        receive(source, sys.stdout)
