"""Daily planning allowances in USD, before credits and taxes. No AWS calls."""

from decimal import Decimal as D

DAYS = 7
BUFFER = D(30)
DAILY_TARGET = D(10)
WEEKLY_TARGET = DAYS * DAILY_TARGET

amounts = {
    "Bedrock, 100 requests of 10k input and 550 output tokens": D("0.11") + D("0.055") * D("0.34"),
    "Lambda, 12k invocations at 1.5 GB x 2s including recovery": 12000
    * (D("1.5") * 2 * D("0.000025") + D("0.0000003")),
    "DynamoDB, 800k write and 2M read units including transactions": D("0.8") * 2 + 2 * D("0.5"),
    "HTTP API, custom events and scheduled recovery": D("0.10"),
    "Cognito Lite, two coordinators": D("0.10"),
    "CloudWatch, S3 package storage and requests": D("0.45"),
    "Amplify hosting and delivery allowance": D("0.35"),
    "API transfer allowance up to 5 GB": D("0.75"),
    "Contingency": D("0.85"),
}
DAILY = sum(amounts.values())
WEEK = DAILY * DAYS
if __name__ == "__main__":
    for label, amount in amounts.items():
        print(f"{label}: USD {amount:.4f}")
    print(
        f"Per day USD {DAILY:.2f}. Seven days USD {WEEK:.2f}. Estimated remainder from USD 100: USD {100 - WEEK:.2f}."
    )
    print("Before any credits or taxes. Actual usage can exceed these assumptions.")
    assert DAILY < DAILY_TARGET and WEEK < WEEKLY_TARGET and D(100) - WEEK >= BUFFER
