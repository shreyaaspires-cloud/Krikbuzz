"""Generate server-only VAPID keys for Wicket Web Push.

Run:  python scripts/gen_vapid_keys.py
Copy the three lines into your private .env (never commit them). Requires pywebpush.
"""
from __future__ import annotations

import base64

from py_vapid import Vapid


def b64u(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def main() -> None:
    v = Vapid()
    v.generate_keys()
    print("VAPID_PUBLIC_KEY=" + b64u(v.public_key))
    print("VAPID_PRIVATE_KEY=" + b64u(v.private_key))
    print("VAPID_SUBJECT=mailto:admin@example.com")


if __name__ == "__main__":
    main()
