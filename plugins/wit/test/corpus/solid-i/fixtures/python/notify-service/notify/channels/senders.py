import smtplib
from email.message import EmailMessage
from typing import Iterable

import requests
from twilio.rest import Client

from notify.interfaces import Notifier


class SlackNotifier(Notifier):
    def __init__(self, webhook_url: str) -> None:
        self.webhook_url = webhook_url

    def send(self, to: str, text: str) -> None:
        requests.post(self.webhook_url, json={"channel": to, "text": text}, timeout=10).raise_for_status()

    def send_many(self, to: Iterable[str], text: str) -> int:
        count = 0
        for channel in to:
            self.send(channel, text)
            count += 1
        return count

    def health(self) -> bool:
        return requests.head(self.webhook_url, timeout=5).ok


class SmsNotifier(Notifier):
    def __init__(self, sid: str, token: str, sender: str) -> None:
        self._client = Client(sid, token)
        self._sender = sender

    def send(self, to: str, text: str) -> None:
        self._client.messages.create(to=to, from_=self._sender, body=text[:1600])

    def send_many(self, to: Iterable[str], text: str) -> int:
        raise NotImplementedError("use a messaging service for bulk SMS")

    def health(self) -> bool:
        raise NotImplementedError


class EmailNotifier(Notifier):
    def __init__(self, host: str, sender: str) -> None:
        self._host = host
        self._sender = sender

    def send(self, to: str, text: str) -> None:
        msg = EmailMessage()
        msg["From"], msg["To"], msg["Subject"] = self._sender, to, text.splitlines()[0]
        msg.set_content(text)
        with smtplib.SMTP(self._host) as smtp:
            smtp.send_message(msg)

    def send_many(self, to: Iterable[str], text: str) -> int:
        recipients = list(to)
        for r in recipients:
            self.send(r, text)
        return len(recipients)

    def health(self) -> bool:
        ...


class PushNotifier:
    """Matches Notifier structurally without declaring it."""

    def __init__(self, fcm) -> None:
        self._fcm = fcm

    def send(self, to: str, text: str) -> None:
        self._fcm.send(token=to, notification={"body": text})

    def send_many(self, to, text):
        raise NotImplementedError

    def health(self) -> bool:
        return True


class LoggingNotifier(Notifier):
    def __init__(self, logger) -> None:
        self._log = logger

    def send(self, to: str, text: str) -> None:
        self._log.info("notify %s: %s", to, text)

    def send_many(self, to: Iterable[str], text: str) -> int:
        to = list(to)
        self._log.info("notify %d recipients: %s", len(to), text)
        return len(to)

    def health(self) -> bool:
        return True
