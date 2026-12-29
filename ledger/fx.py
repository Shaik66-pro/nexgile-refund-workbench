"""Currency conversion utilities using Decimal with explicit rounding."""

from __future__ import annotations

import csv
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path

DEFAULT_RATES: dict[str, Decimal] = {
    "USD": Decimal("1.0000"),
    "EUR": Decimal("1.0850"),
    "GBP": Decimal("1.2720"),
}


def load_fx_rates(csv_path: Path | None = None) -> dict[str, Decimal]:
    """Load FX rates from CSV, skipping comment lines starting with '#'."""
    if csv_path is None or not csv_path.exists():
        return dict(DEFAULT_RATES)

    rates: dict[str, Decimal] = {}
    with csv_path.open("r", encoding="utf-8", newline="") as handle:
        filtered = (line for line in handle if line.strip() and not line.lstrip().startswith("#"))
        reader = csv.DictReader(filtered)
        for row in reader:
            code = (row.get("currency") or "").strip().upper()
            rate_str = (row.get("usd_rate") or "").strip()
            if code and rate_str:
                rates[code] = Decimal(rate_str)
    return rates or dict(DEFAULT_RATES)


def to_cents(amount: str | float | int | Decimal) -> int:
    """Convert a decimal currency amount into exact integer cents."""
    dec = Decimal(str(amount)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    return int(dec * 100)


def cents_to_str(cents: int) -> str:
    """Format integer cents as a 2-decimal currency string."""
    return f"{Decimal(cents) / Decimal(100):.2f}"


def convert_cents_to_usd(
    amount_cents: int,
    currency: str,
    rates: dict[str, Decimal] | None = None,
) -> tuple[int, str]:
    """Convert integer cents in `currency` to USD cents and return `(usd_cents, rate_str)`."""
    rate_map = rates or DEFAULT_RATES
    code = currency.upper()
    if code not in rate_map:
        raise ValueError(f"Unsupported currency: {currency}")
    rate = rate_map[code]
    usd_decimal = (Decimal(amount_cents) / Decimal(100)) * rate
    usd_cents = int((usd_decimal.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)) * 100)
    return usd_cents, str(rate)
